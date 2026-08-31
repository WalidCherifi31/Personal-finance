"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";

export type BoxFormState = { error?: string } | undefined;

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user.id;
}

const boxSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
});

export async function createBoxAction(
  _prevState: BoxFormState,
  formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const parsed = boxSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  await prisma.financialBox.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidatePath("/boxes");
  revalidatePath("/dashboard");
}

export async function updateBoxAction(
  boxId: string,
  _prevState: BoxFormState,
  formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const parsed = boxSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { name: parsed.data.name, description: parsed.data.description },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }

  revalidatePath("/boxes");
  revalidatePath(`/boxes/${boxId}`);
}
