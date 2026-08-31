import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { createUser, EmailAlreadyRegisteredError } from "./sign-up";

describe("createUser", () => {
  afterEach(resetDb);

  it("creates a user with a hashed password", async () => {
    const user = await createUser({
      name: "Noura Al-Sabah",
      email: "noura@example.com",
      password: "s3cret-password",
    });

    expect(user).toMatchObject({ name: "Noura Al-Sabah", email: "noura@example.com" });

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toBe("s3cret-password");
  });

  it("rejects a duplicate email", async () => {
    await createUser({
      name: "Noura Al-Sabah",
      email: "noura@example.com",
      password: "s3cret-password",
    });

    await expect(
      createUser({
        name: "Someone Else",
        email: "noura@example.com",
        password: "another-password",
      }),
    ).rejects.toThrow(EmailAlreadyRegisteredError);
  });

  it("normalizes email casing and whitespace before storing it", async () => {
    const user = await createUser({
      name: "Noura Al-Sabah",
      email: "  Noura@Example.com  ",
      password: "s3cret-password",
    });

    expect(user.email).toBe("noura@example.com");

    const stored = await prisma.user.findUnique({ where: { email: "noura@example.com" } });
    expect(stored).not.toBeNull();
  });

  it("rejects a duplicate email that only differs by case", async () => {
    await createUser({
      name: "Noura Al-Sabah",
      email: "noura@example.com",
      password: "s3cret-password",
    });

    await expect(
      createUser({
        name: "Someone Else",
        email: "Noura@Example.com",
        password: "another-password",
      }),
    ).rejects.toThrow(EmailAlreadyRegisteredError);
  });
});
