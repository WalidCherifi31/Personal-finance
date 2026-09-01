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
import { createExpenseCategoryAction } from "./actions";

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
