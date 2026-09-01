import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createCommitmentAction } from "./actions";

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
