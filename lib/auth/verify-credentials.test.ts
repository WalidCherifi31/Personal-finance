import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "./password";
import { verifyCredentials } from "./verify-credentials";

describe("verifyCredentials", () => {
  afterEach(resetDb);

  it("returns the user when email and password match", async () => {
    const passwordHash = await hashPassword("s3cret-password");
    await prisma.user.create({
      data: { name: "Noura Al-Sabah", email: "noura@example.com", passwordHash },
    });

    const result = await verifyCredentials("noura@example.com", "s3cret-password");

    expect(result).toMatchObject({ email: "noura@example.com", name: "Noura Al-Sabah" });
  });

  it("returns null for an unknown email", async () => {
    const result = await verifyCredentials("nobody@example.com", "anything");
    expect(result).toBeNull();
  });

  it("returns null for a wrong password", async () => {
    const passwordHash = await hashPassword("s3cret-password");
    await prisma.user.create({
      data: { name: "Noura Al-Sabah", email: "noura@example.com", passwordHash },
    });

    const result = await verifyCredentials("noura@example.com", "wrong-password");

    expect(result).toBeNull();
  });
});
