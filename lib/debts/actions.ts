"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const debtSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  direction: z.enum(["I_OWE", "OWED_TO_ME"], { message: "Choose a direction" }),
  personName: z.string().trim().min(1, "Person or organization is required"),
  originalAmount: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  startDate: z.string().min(1, "Start date is required"),
  dueDate: z.string().optional(),
  installmentAmount: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => v === undefined || v === "" || (!Number.isNaN(Number(v)) && Number(v) > 0),
      "Enter a valid installment amount",
    ),
  description: z.string().trim().optional(),
});

export async function createDebtAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = debtSchema.safeParse({
    name: formData.get("name"),
    direction: formData.get("direction"),
    personName: formData.get("personName"),
    originalAmount: formData.get("originalAmount"),
    startDate: formData.get("startDate"),
    dueDate: formData.get("dueDate") || undefined,
    installmentAmount: formData.get("installmentAmount") || undefined,
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const originalAmount = new Prisma.Decimal(parsed.data.originalAmount);
  const installmentAmount =
    parsed.data.installmentAmount && parsed.data.installmentAmount !== ""
      ? new Prisma.Decimal(parsed.data.installmentAmount)
      : undefined;

  await prisma.debt.create({
    data: {
      userId,
      name: parsed.data.name,
      direction: parsed.data.direction,
      personName: parsed.data.personName,
      originalAmount,
      remainingAmount: originalAmount,
      installmentAmount,
      startDate: new Date(parsed.data.startDate),
      dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
      description: parsed.data.description,
    },
  });

  revalidateFinancialViews([]);
}
