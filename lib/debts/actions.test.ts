import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createDebtAction, recordDebtPaymentAction } from "./actions";

async function createTestUser(email = "debts-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function debtFormData(fields: {
  name: string;
  direction: string;
  personName: string;
  originalAmount: string;
  startDate: string;
  dueDate?: string;
  installmentAmount?: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("name", fields.name);
  fd.set("direction", fields.direction);
  fd.set("personName", fields.personName);
  fd.set("originalAmount", fields.originalAmount);
  fd.set("startDate", fields.startDate);
  if (fields.dueDate) fd.set("dueDate", fields.dueDate);
  if (fields.installmentAmount) fd.set("installmentAmount", fields.installmentAmount);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createDebtAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    return { user };
  }

  it("creates an I_OWE debt with remainingAmount equal to originalAmount", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Personal loan",
        direction: "I_OWE",
        personName: "Ahmed",
        originalAmount: "2000.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Personal loan" } });
    expect(debt.direction).toBe("I_OWE");
    expect(debt.originalAmount.toString()).toBe("2000");
    expect(debt.remainingAmount.toString()).toBe("2000");
  });

  it("creates an OWED_TO_ME debt", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Money lent to Sara",
        direction: "OWED_TO_ME",
        personName: "Sara",
        originalAmount: "500.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Money lent to Sara" } });
    expect(debt.direction).toBe("OWED_TO_ME");
    expect(debt.remainingAmount.toString()).toBe("500");
  });

  it("creates a debt with optional fields omitted", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "No frills debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "100.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "No frills debt" } });
    expect(debt.dueDate).toBeNull();
    expect(debt.installmentAmount).toBeNull();
    expect(debt.description).toBeNull();
  });

  it("stores dueDate and installmentAmount when provided", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Car loan",
        direction: "I_OWE",
        personName: "Gulf Bank",
        originalAmount: "5000.000",
        startDate: "2026-01-01",
        dueDate: "2028-01-01",
        installmentAmount: "150.000",
        description: "Monthly car payment",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Car loan" } });
    expect(debt.dueDate?.toISOString().slice(0, 10)).toBe("2028-01-01");
    expect(debt.installmentAmount?.toString()).toBe("150");
    expect(debt.description).toBe("Monthly car payment");
  });

  it("rejects an invalid direction", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Bad debt",
        direction: "SIDEWAYS",
        personName: "Someone",
        originalAmount: "100.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Bad debt" } })).resolves.toBeNull();
  });

  it("rejects a non-positive original amount", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Zero debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "0",
        startDate: "2026-01-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Zero debt" } })).resolves.toBeNull();
  });

  it("returns a friendly error instead of throwing when originalAmount overflows Decimal(14,3)", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Overflow debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "99999999999999.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Overflow debt" } })).resolves.toBeNull();
  });

  it("rejects a dueDate earlier than the startDate", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Backwards debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "100.000",
        startDate: "2026-01-01",
        dueDate: "2025-12-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Backwards debt" } })).resolves.toBeNull();
  });
});

function paymentFormData(fields: {
  financialBoxId: string;
  amount: string;
  paymentDate: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("amount", fields.amount);
  fd.set("paymentDate", fields.paymentDate);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("recordDebtPaymentAction", () => {
  afterEach(resetDb);

  async function setupIOwe() {
    const user = await createTestUser("iowe-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "100.000" },
    });
    const debt = await prisma.debt.create({
      data: {
        userId: user.id,
        name: "Personal loan",
        direction: "I_OWE",
        personName: "Ahmed",
        originalAmount: "2000.000",
        remainingAmount: "2000.000",
        startDate: new Date("2026-01-01"),
      },
    });
    return { user, box, debt };
  }

  async function setupOwedToMe() {
    const user = await createTestUser("owedtome-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Daily Expenses", currentBalance: "100.000" },
    });
    const debt = await prisma.debt.create({
      data: {
        userId: user.id,
        name: "Money lent to Sara",
        direction: "OWED_TO_ME",
        personName: "Sara",
        originalAmount: "500.000",
        remainingAmount: "500.000",
        startDate: new Date("2026-01-01"),
      },
    });
    return { user, box, debt };
  }

  it("records an I_OWE payment: debits the box, decrements remainingAmount, records the ledger", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("40");
    expect(updatedBox.totalExpenses.toString()).toBe("60");
    const updatedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(updatedDebt.remainingAmount.toString()).toBe("1940");
    const payment = await prisma.debtPayment.findFirstOrThrow({ where: { debtId: debt.id } });
    expect(payment.amount.toString()).toBe("60");
    expect(payment.financialBoxId).toBe(box.id);
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "DEBT_PAYMENT" },
    });
    expect(transaction.direction).toBe("OUT");
    expect(transaction.referenceId).toBe(payment.id);
  });

  it("records an OWED_TO_ME payment: credits the box, decrements remainingAmount", async () => {
    const { box, debt } = await setupOwedToMe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "100.000", paymentDate: "2026-08-18" }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("200");
    expect(updatedBox.totalIncome.toString()).toBe("100");
    const updatedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(updatedDebt.remainingAmount.toString()).toBe("400");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "DEBT_PAYMENT" },
    });
    expect(transaction.direction).toBe("IN");
  });

  it("rejects a payment exceeding the remaining balance of the debt", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "2500.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects a payment against a fully paid debt", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.debt.update({ where: { id: debt.id }, data: { remainingAmount: "0" } });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects an I_OWE payment that would exceed the box's balance", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "150.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchangedBox.currentBalance.toString()).toBe("100");
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("refuses to pay a debt owned by a different user", async () => {
    const { box, debt } = await setupIOwe();
    const attacker = await createTestUser("attacker-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("refuses to use a box owned by a different user", async () => {
    const { debt } = await setupIOwe();
    const otherUser = await createTestUser("other-debts@example.com");
    const otherBox = await prisma.financialBox.create({
      data: { userId: otherUser.id, name: "Not mine", currentBalance: "500.000" },
    });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: otherBox.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("only allows one of two concurrent payments to succeed when only one fits the debt's remaining balance", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.financialBox.update({ where: { id: box.id }, data: { currentBalance: "1000.000" } });
    await prisma.debt.update({ where: { id: debt.id }, data: { remainingAmount: "100.000" } });

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      recordDebtPaymentAction(
        debt.id,
        undefined,
        paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
      ),
      recordDebtPaymentAction(
        debt.id,
        undefined,
        paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
      ),
    ]);

    const results = [resultA, resultB];
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(results.filter((r) => r?.error)).toHaveLength(1);

    const finalDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(finalDebt.remainingAmount.toString()).toBe("40");
    const paymentCount = await prisma.debtPayment.count({ where: { debtId: debt.id } });
    expect(paymentCount).toBe(1);
  });

  it("zeroes remainingAmount exactly when a payment equals the full remaining balance, then rejects a further payment", async () => {
    const { box, debt } = await setupOwedToMe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "500.000", paymentDate: "2026-08-18" }),
    );

    expect(result).toBeUndefined();
    const finalDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(finalDebt.remainingAmount.toString()).toBe("0");
    expect(finalDebt.remainingAmount.isZero()).toBe(true);

    const secondAttempt = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-19" }),
    );
    expect(secondAttempt?.error).toBeTruthy();
  });
});
