import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

// Server Actions call `revalidatePath`, which throws outside of a real Next.js
// request (it reads a request-scoped "work store" that only exists inside
// Next's own server runtime). Vitest runs these actions as plain async
// functions with no such context, so `next/cache` must be mocked here — this
// is standard practice for unit-testing Server Actions and does not change
// what actions.ts calls in production.
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/auth";
import {
  createBoxAction,
  updateBoxAction,
  archiveBoxAction,
  restoreBoxAction,
  recordManualAdjustmentAction,
} from "./actions";

async function createTestUser() {
  return prisma.user.create({
    data: {
      name: "Test User",
      email: "boxes-test@example.com",
      passwordHash: await hashPassword("irrelevant"),
    },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createBoxAction", () => {
  afterEach(resetDb);

  it("creates a box owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createBoxAction(undefined, formData({ name: "Travel", description: "Trip fund" }));

    expect(result).toBeUndefined();
    const box = await prisma.financialBox.findFirstOrThrow({ where: { userId: user.id } });
    expect(box).toMatchObject({ name: "Travel", description: "Trip fund" });
    expect(box.currentBalance.toString()).toBe("0");
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createBoxAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(prisma.financialBox.findFirst({ where: { userId: user.id } })).resolves.toBeNull();
  });
});

describe("updateBoxAction", () => {
  afterEach(resetDb);

  it("updates name and description for a box the user owns", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({ data: { userId: user.id, name: "Old name" } });

    const result = await updateBoxAction(
      box.id,
      undefined,
      formData({ name: "New name", description: "New description" }),
    );

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated).toMatchObject({ name: "New name", description: "New description" });
  });

  it("refuses to update a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({ data: { userId: owner.id, name: "Owner's box" } });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await updateBoxAction(box.id, undefined, formData({ name: "Hijacked" }));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.name).toBe("Owner's box");
  });
});

describe("archiveBoxAction and restoreBoxAction", () => {
  afterEach(resetDb);

  it("archives a box without touching its balance", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Travel", currentBalance: "150.000" },
    });

    const result = await archiveBoxAction(box.id, undefined, new FormData());

    expect(result).toBeUndefined();
    const archived = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.currentBalance.toString()).toBe("150");
  });

  it("restores an archived box back to active", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Travel", status: "ARCHIVED" },
    });

    const result = await restoreBoxAction(box.id, undefined, new FormData());

    expect(result).toBeUndefined();
    const restored = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(restored.status).toBe("ACTIVE");
  });

  it("refuses to archive a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({
      data: { userId: owner.id, name: "Owner's box" },
    });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await archiveBoxAction(box.id, undefined, new FormData());

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.status).toBe("ACTIVE");
  });

  it("refuses to archive a box referenced by an income allocation rule", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Rent" },
    });
    const incomeType = await prisma.incomeType.create({
      data: { userId: user.id, name: "Salary" },
    });
    await prisma.incomeAllocationRule.create({
      data: { incomeTypeId: incomeType.id, financialBoxId: box.id, percentage: "100" },
    });

    const result = await archiveBoxAction(box.id, undefined, new FormData());

    expect(result?.error).toBeTruthy();
    expect(result?.error).toContain("Salary");
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.status).toBe("ACTIVE");
  });

  it("refuses to archive a box with pending commitment payments", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Rent" },
    });
    const commitment = await prisma.commitment.create({
      data: {
        userId: user.id,
        financialBoxId: box.id,
        name: "Rent",
        monthlyAmount: "250.000",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-12-31"),
        dueDay: 1,
      },
    });
    await prisma.commitmentPayment.create({
      data: {
        commitmentId: commitment.id,
        financialBoxId: box.id,
        amount: "250.000",
        dueDate: new Date("2026-09-01"),
        status: "PENDING",
      },
    });

    const result = await archiveBoxAction(box.id, undefined, new FormData());

    expect(result?.error).toBeTruthy();
    expect(result?.error).toContain("Rent");
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.status).toBe("ACTIVE");
  });

  it("refuses to restore a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({
      data: { userId: owner.id, name: "Owner's box", status: "ARCHIVED" },
    });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await restoreBoxAction(box.id, undefined, new FormData());

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.status).toBe("ARCHIVED");
  });
});

describe("recordManualAdjustmentAction", () => {
  afterEach(resetDb);

  function adjustmentFormData(amount: string, description?: string) {
    const fd = new FormData();
    fd.set("amount", amount);
    if (description) fd.set("description", description);
    return fd;
  }

  it("credits the box and records a MANUAL_ADJUSTMENT transaction for a positive amount", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "100.000" },
    });

    const result = await recordManualAdjustmentAction(
      box.id,
      undefined,
      adjustmentFormData("50.000", "Found cash"),
    );

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated.currentBalance.toString()).toBe("150");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id },
    });
    expect(transaction).toMatchObject({ transactionType: "MANUAL_ADJUSTMENT", direction: "IN" });
    expect(transaction.amount.toString()).toBe("50");
  });

  it("debits the box for a negative amount", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "100.000" },
    });

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-30.000"));

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated.currentBalance.toString()).toBe("70");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id },
    });
    expect(transaction).toMatchObject({ transactionType: "MANUAL_ADJUSTMENT", direction: "OUT" });
    expect(transaction.amount.toString()).toBe("30");
  });

  it("rejects an adjustment that would push the balance negative", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "20.000" },
    });

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-50.000"));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("20");
    await expect(
      prisma.financialTransaction.findFirst({ where: { financialBoxId: box.id } }),
    ).resolves.toBeNull();
  });

  it("refuses to adjust a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({
      data: { userId: owner.id, name: "Owner's box", currentBalance: "100.000" },
    });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("500.000"));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100");
    await expect(
      prisma.financialTransaction.findFirst({ where: { financialBoxId: box.id } }),
    ).resolves.toBeNull();
  });

  it("only allows one of two concurrent debit adjustments to succeed when the box can cover only one", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "100.000" },
    });

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-60.000")),
      recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-60.000")),
    ]);

    const results = [resultA, resultB];
    const succeeded = results.filter((r) => r === undefined);
    const failed = results.filter((r) => r?.error);
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const finalBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(finalBox.currentBalance.toString()).toBe("40");
    expect(finalBox.currentBalance.isNegative()).toBe(false);
    const transactionCount = await prisma.financialTransaction.count({
      where: { financialBoxId: box.id },
    });
    expect(transactionCount).toBe(1);
  });
});
