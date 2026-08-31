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
import { createIncomeTypeAction } from "./actions";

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
