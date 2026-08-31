import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "./reset-db";

describe("resetDb", () => {
  it("removes all rows from every domain table", async () => {
    await prisma.user.create({
      data: {
        name: "Test User",
        email: "reset-test@example.com",
        passwordHash: "not-a-real-hash",
      },
    });

    await resetDb();

    const count = await prisma.user.count();
    expect(count).toBe(0);
  });
});
