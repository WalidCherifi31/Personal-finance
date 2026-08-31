import { prisma } from "@/lib/db";
import { normalizeEmail } from "./normalize-email";
import { hashPassword } from "./password";

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super("Email already registered");
    this.name = "EmailAlreadyRegisteredError";
  }
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
}) {
  const email = normalizeEmail(input.email);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new EmailAlreadyRegisteredError();

  const passwordHash = await hashPassword(input.password);
  return prisma.user.create({
    data: { name: input.name, email, passwordHash },
    select: { id: true, name: true, email: true },
  });
}
