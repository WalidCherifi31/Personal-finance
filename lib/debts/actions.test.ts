import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createDebtAction } from "./actions";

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
});
