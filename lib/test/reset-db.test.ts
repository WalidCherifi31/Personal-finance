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

  it("refuses to run against a DATABASE_URL that doesn't look like a test database", async () => {
    // resetDb() reads process.env.DATABASE_URL fresh on every call (it does
    // NOT read from the already-constructed `prisma` client, which captured
    // its connection string once at module load) — so the guard can be
    // exercised in isolation by temporarily swapping the env var. The bad
    // value is never actually used to connect: the guard throws before
    // `prisma.$transaction` runs, so this can't touch a real database.
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/personal_finance";

    try {
      await expect(resetDb()).rejects.toThrow(/does not look like a test database/);
    } finally {
      process.env.DATABASE_URL = original;
    }
  });

  it("refuses to run when DATABASE_URL is unset", async () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;

    try {
      await expect(resetDb()).rejects.toThrow(/DATABASE_URL is not set/);
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
});
