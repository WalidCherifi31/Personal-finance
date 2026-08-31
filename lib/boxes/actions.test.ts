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
import { createBoxAction, updateBoxAction } from "./actions";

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
