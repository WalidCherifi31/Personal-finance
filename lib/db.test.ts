import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "./db";

describe("prisma client", () => {
  afterEach(async () => {
    await prisma.user.deleteMany();
  });

  it("round-trips a Decimal(14,3) value without precision loss", async () => {
    const user = await prisma.user.create({
      data: {
        name: "Test User",
        email: "decimal-test@example.com",
        passwordHash: "not-a-real-hash",
      },
    });
    const box = await prisma.financialBox.create({
      data: {
        userId: user.id,
        name: "Daily Expenses",
        currentBalance: "1234.567",
      },
    });
    expect(box.currentBalance.toString()).toBe("1234.567");
  });
});
