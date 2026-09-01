import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createCommitmentAction, payCommitmentAction } from "./actions";

async function createTestUser(email = "commitments-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function commitmentFormData(fields: {
  name: string;
  financialBoxId: string;
  monthlyAmount: string;
  startDate: string;
  endDate: string;
  dueDay: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("name", fields.name);
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("monthlyAmount", fields.monthlyAmount);
  fd.set("startDate", fields.startDate);
  fd.set("endDate", fields.endDate);
  fd.set("dueDay", fields.dueDay);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createCommitmentAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "0" },
    });
    return { user, box };
  }

  it("creates a commitment and generates one payment per month in range", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "15",
      }),
    );

    expect(result).toBeUndefined();
    const commitment = await prisma.commitment.findFirstOrThrow({ where: { financialBoxId: box.id } });
    const payments = await prisma.commitmentPayment.findMany({
      where: { commitmentId: commitment.id },
      orderBy: { dueDate: "asc" },
    });
    expect(payments).toHaveLength(3);
    expect(payments.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual([
      "2026-01-15",
      "2026-02-15",
      "2026-03-15",
    ]);
    expect(payments.every((p) => p.status === "PENDING")).toBe(true);
    expect(payments.every((p) => p.amount.toString() === "250")).toBe(true);
  });

  it("excludes a due date that falls before the commitment's start date", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Internet",
        financialBoxId: box.id,
        monthlyAmount: "25.000",
        startDate: "2026-01-15",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result).toBeUndefined();
    const commitment = await prisma.commitment.findFirstOrThrow({ where: { financialBoxId: box.id } });
    const payments = await prisma.commitmentPayment.findMany({
      where: { commitmentId: commitment.id },
      orderBy: { dueDate: "asc" },
    });
    // Jan-01 falls before the Jan-15 start date, so it's excluded — first row is Feb-01.
    expect(payments.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual(["2026-02-01", "2026-03-01"]);
  });

  it("rejects a date range too short to generate any payment", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Short",
        financialBoxId: box.id,
        monthlyAmount: "10.000",
        startDate: "2026-01-01",
        endDate: "2026-01-20",
        dueDay: "25",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects a date range spanning more than 30 years", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Too long",
        financialBoxId: box.id,
        monthlyAmount: "10.000",
        startDate: "2026-01-01",
        endDate: "2060-01-01",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects a start date after the end date", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Bad range",
        financialBoxId: box.id,
        monthlyAmount: "10.000",
        startDate: "2026-03-01",
        endDate: "2026-01-01",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("refuses to create a commitment against a box owned by a different user", async () => {
    const { box } = await setup();
    const attacker = await createTestUser("attacker-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("does not change the box's balance at creation time", async () => {
    const { box } = await setup();

    await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("0");
    expect(unchanged.totalExpenses.toString()).toBe("0");
  });
});

function payFormData() {
  return new FormData();
}

describe("payCommitmentAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser("pay-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "100.000" },
    });
    const commitment = await prisma.commitment.create({
      data: {
        userId: user.id,
        financialBoxId: box.id,
        name: "Internet",
        monthlyAmount: "25.000",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-12-31"),
        dueDay: 5,
      },
    });
    const payment = await prisma.commitmentPayment.create({
      data: {
        commitmentId: commitment.id,
        financialBoxId: box.id,
        amount: "25.000",
        dueDate: new Date("2026-08-05"),
        status: "PENDING",
      },
    });
    return { user, box, commitment, payment };
  }

  it("pays a pending commitment, debits the box, and records a ledger transaction", async () => {
    const { box, payment } = await setup();

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("75");
    expect(updatedBox.totalExpenses.toString()).toBe("25");
    const updatedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(updatedPayment.status).toBe("PAID");
    expect(updatedPayment.paymentDate).not.toBeNull();
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "COMMITMENT_PAYMENT" },
    });
    expect(transaction).toMatchObject({ direction: "OUT" });
    expect(transaction.referenceId).toBe(payment.id);
  });

  it("rejects a payment that would exceed the box's balance, leaving the payment PENDING", async () => {
    const { box, payment } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { currentBalance: "10.000" } });

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("10");
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("rejects paying an already-paid commitment payment", async () => {
    const { payment } = await setup();
    await payCommitmentAction(payment.id, undefined, payFormData());

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
  });

  it("rejects paying against an archived box, leaving the payment PENDING", async () => {
    const { box, payment } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("refuses to pay a commitment payment owned by a different user", async () => {
    const { payment } = await setup();
    const attacker = await createTestUser("attacker-pay-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("only allows one of two concurrent pay attempts on the same payment to succeed", async () => {
    const { box, payment } = await setup();

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      payCommitmentAction(payment.id, undefined, payFormData()),
      payCommitmentAction(payment.id, undefined, payFormData()),
    ]);

    const results = [resultA, resultB];
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(results.filter((r) => r?.error)).toHaveLength(1);

    const finalBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(finalBox.currentBalance.toString()).toBe("75");
    const transactionCount = await prisma.financialTransaction.count({
      where: { financialBoxId: box.id, transactionType: "COMMITMENT_PAYMENT" },
    });
    expect(transactionCount).toBe(1);
  });
});
