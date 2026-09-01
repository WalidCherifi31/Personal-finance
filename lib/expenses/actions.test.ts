import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/auth";
import { createExpenseCategoryAction, createExpenseAction } from "./actions";

async function createTestUser(email = "expenses-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createExpenseCategoryAction", () => {
  afterEach(resetDb);

  it("creates a category owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(result).toBeUndefined();
    const category = await prisma.expenseCategory.findFirstOrThrow({ where: { userId: user.id } });
    expect(category.name).toBe("Food");
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createExpenseCategoryAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.expenseCategory.findFirst({ where: { userId: user.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a duplicate category name for the same user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    const result = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(result?.error).toBeTruthy();
    const count = await prisma.expenseCategory.count({ where: { userId: user.id, name: "Food" } });
    expect(count).toBe(1);
  });

  it("allows two different users to each have a category with the same name", async () => {
    const userA = await createTestUser("expenses-a@example.com");
    const userB = await createTestUser("expenses-b@example.com");

    vi.mocked(auth).mockResolvedValue({ user: { id: userA.id } } as never);
    const resultA = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));
    vi.mocked(auth).mockResolvedValue({ user: { id: userB.id } } as never);
    const resultB = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(resultA).toBeUndefined();
    expect(resultB).toBeUndefined();
    const total = await prisma.expenseCategory.count({ where: { name: "Food" } });
    expect(total).toBe(2);
  });
});

function expenseFormData(fields: {
  financialBoxId: string;
  categoryId: string;
  amount: string;
  date: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("categoryId", fields.categoryId);
  fd.set("amount", fields.amount);
  fd.set("date", fields.date);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createExpenseAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Daily Expenses", currentBalance: "100.000" },
    });
    const category = await prisma.expenseCategory.create({ data: { userId: user.id, name: "Food" } });
    return { user, box, category };
  }

  it("creates an expense, debits the box, and records a ledger transaction", async () => {
    const { box, category } = await setup();

    const result = await createExpenseAction(
      undefined,
      expenseFormData({
        financialBoxId: box.id,
        categoryId: category.id,
        amount: "25.000",
        date: "2026-08-30",
        description: "Groceries",
      }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("75");
    expect(updatedBox.totalExpenses.toString()).toBe("25");
    const expense = await prisma.expense.findFirstOrThrow({ where: { financialBoxId: box.id } });
    expect(expense.amount.toString()).toBe("25");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "EXPENSE" },
    });
    expect(transaction).toMatchObject({ direction: "OUT" });
    expect(transaction.referenceId).toBe(expense.id);
  });

  it("rejects an expense that would exceed the box's balance", async () => {
    const { box, category } = await setup();

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "150.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100");
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box, category } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("refuses to create an expense against a box owned by a different user", async () => {
    const { box, category } = await setup();
    const attacker = await createTestUser("attacker-expenses@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100");
  });

  it("refuses to use a category owned by a different user", async () => {
    const { box } = await setup();
    const otherUser = await createTestUser("other-expenses@example.com");
    const otherCategory = await prisma.expenseCategory.create({ data: { userId: otherUser.id, name: "Not mine" } });

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: otherCategory.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("only allows one of two concurrent expenses to succeed when the box can cover only one", async () => {
    const { box, category } = await setup();

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      createExpenseAction(
        undefined,
        expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "60.000", date: "2026-08-30" }),
      ),
      createExpenseAction(
        undefined,
        expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "60.000", date: "2026-08-30" }),
      ),
    ]);

    const results = [resultA, resultB];
    const succeeded = results.filter((r) => r === undefined);
    const failed = results.filter((r) => r?.error);
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const finalBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(finalBox.currentBalance.toString()).toBe("40");
    expect(finalBox.currentBalance.isNegative()).toBe(false);
    const expenseCount = await prisma.expense.count({ where: { financialBoxId: box.id } });
    expect(expenseCount).toBe(1);
  });
});
