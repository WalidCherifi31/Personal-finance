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

import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { createIncomeTypeAction, saveAllocationRulesAction } from "./actions";
import { recordIncomeTransactionAction } from "./actions";

async function createTestUser(email = "income-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createIncomeTypeAction", () => {
  afterEach(resetDb);

  it("creates an income type owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createIncomeTypeAction(
      undefined,
      formData({ name: "Salary", description: "Monthly pay" }),
    );

    expect(result).toBeUndefined();
    const incomeType = await prisma.incomeType.findFirstOrThrow({ where: { userId: user.id } });
    expect(incomeType).toMatchObject({ name: "Salary", description: "Monthly pay" });
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createIncomeTypeAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeType.findFirst({ where: { userId: user.id } }),
    ).resolves.toBeNull();
  });
});

function rulesFormData(rules: { financialBoxId: string; percentage: string }[]) {
  const fd = new FormData();
  fd.set("rules", JSON.stringify(rules));
  return fd;
}

describe("saveAllocationRulesAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Salary" } });
    const boxA = await prisma.financialBox.create({ data: { userId: user.id, name: "Box A" } });
    const boxB = await prisma.financialBox.create({ data: { userId: user.id, name: "Box B" } });
    return { user, incomeType, boxA, boxB };
  }

  it("saves a rule set that sums to exactly 100%", async () => {
    const { incomeType, boxA, boxB } = await setup();

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "60.00" },
        { financialBoxId: boxB.id, percentage: "40.00" },
      ]),
    );

    expect(result).toBeUndefined();
    const rules = await prisma.incomeAllocationRule.findMany({ where: { incomeTypeId: incomeType.id } });
    expect(rules).toHaveLength(2);
    const total = rules.reduce((sum, r) => sum.add(r.percentage), new Prisma.Decimal(0));
    expect(total.toString()).toBe("100");
  });

  it("rejects a rule set that doesn't sum to exactly 100%", async () => {
    const { incomeType, boxA } = await setup();

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "70.00" }]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a rule set with more than 2 decimal places even if it sums to exactly 100", async () => {
    const { incomeType, boxA, boxB } = await setup();

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "33.335" },
        { financialBoxId: boxB.id, percentage: "66.665" },
      ]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a rule referencing an archived box", async () => {
    const { incomeType, boxA, boxB } = await setup();
    await prisma.financialBox.update({ where: { id: boxB.id }, data: { status: "ARCHIVED" } });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: boxB.id, percentage: "50.00" },
      ]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a rule referencing a box owned by a different user", async () => {
    const { incomeType, boxA } = await setup();
    const otherUser = await createTestUser("other-user@example.com");
    const otherBox = await prisma.financialBox.create({ data: { userId: otherUser.id, name: "Not mine" } });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: otherBox.id, percentage: "50.00" },
      ]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("replaces an existing rule set cleanly without touching past allocation snapshots", async () => {
    const { user, incomeType, boxA, boxB } = await setup();
    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );
    const incomeTransaction = await prisma.incomeTransaction.create({
      data: { userId: user.id, incomeTypeId: incomeType.id, amount: "100.000", date: new Date() },
    });
    await prisma.incomeAllocation.create({
      data: {
        incomeTransactionId: incomeTransaction.id,
        financialBoxId: boxA.id,
        percentage: "100.00",
        amount: "100.000",
      },
    });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: boxB.id, percentage: "50.00" },
      ]),
    );

    expect(result).toBeUndefined();
    const rules = await prisma.incomeAllocationRule.findMany({ where: { incomeTypeId: incomeType.id } });
    expect(rules).toHaveLength(2);
    const pastAllocation = await prisma.incomeAllocation.findFirstOrThrow({
      where: { incomeTransactionId: incomeTransaction.id },
    });
    expect(pastAllocation.percentage.toString()).toBe("100");
  });

  it("refuses to save rules for an income type owned by a different user", async () => {
    const { incomeType, boxA } = await setup();
    const attacker = await createTestUser("attacker@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });
});

function incomeTxFormData(fields: { incomeTypeId: string; amount: string; date: string; description?: string }) {
  const fd = new FormData();
  fd.set("incomeTypeId", fields.incomeTypeId);
  fd.set("amount", fields.amount);
  fd.set("date", fields.date);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("recordIncomeTransactionAction", () => {
  afterEach(resetDb);

  async function setupWithCompleteRules() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Salary" } });
    const boxA = await prisma.financialBox.create({ data: { userId: user.id, name: "Box A" } });
    const boxB = await prisma.financialBox.create({ data: { userId: user.id, name: "Box B" } });
    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "60.00" },
        { financialBoxId: boxB.id, percentage: "40.00" },
      ]),
    );
    return { user, incomeType, boxA, boxB };
  }

  it("distributes an income transaction across boxes per the allocation rules", async () => {
    const { incomeType, boxA, boxB } = await setupWithCompleteRules();

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "1000.000", date: "2026-08-30", description: "Pay" }),
    );

    expect(result).toBeUndefined();

    const updatedA = await prisma.financialBox.findUniqueOrThrow({ where: { id: boxA.id } });
    const updatedB = await prisma.financialBox.findUniqueOrThrow({ where: { id: boxB.id } });
    expect(updatedA.currentBalance.toString()).toBe("600");
    expect(updatedB.currentBalance.toString()).toBe("400");

    const allocations = await prisma.incomeAllocation.findMany({
      where: { incomeTransaction: { incomeTypeId: incomeType.id } },
    });
    expect(allocations).toHaveLength(2);

    const transactions = await prisma.financialTransaction.findMany({
      where: { transactionType: "INCOME_ALLOCATION" },
    });
    expect(transactions).toHaveLength(2);
    expect(transactions.every((t) => t.direction === "IN")).toBe(true);
  });

  it("rejects recording income for a type whose rules don't total 100%", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Incomplete" } });

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "500.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.incomeTransaction.findFirst({ where: { incomeTypeId: incomeType.id } })).resolves.toBeNull();
  });

  it("refuses to record income against an income type owned by a different user", async () => {
    const { incomeType } = await setupWithCompleteRules();
    const attacker = await createTestUser("attacker2@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "500.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.incomeTransaction.findFirst({ where: { incomeTypeId: incomeType.id } })).resolves.toBeNull();
  });

  it("does not let a later rule edit change a past transaction's allocation percentages", async () => {
    const { incomeType, boxA, boxB } = await setupWithCompleteRules();
    await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "1000.000", date: "2026-08-30" }),
    );

    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );

    const allocations = await prisma.incomeAllocation.findMany({
      where: { incomeTransaction: { incomeTypeId: incomeType.id } },
      orderBy: { financialBoxId: "asc" },
    });
    const percentages = allocations.map((a) => a.percentage.toString()).sort();
    expect(percentages).toEqual(["40", "60"]);
  });
});
