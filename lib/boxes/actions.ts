"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { revalidateFinancialViews } from "@/lib/revalidate";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";

const boxSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
});

export async function createBoxAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = boxSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const box = await prisma.financialBox.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidateFinancialViews([box.id]);
}

export async function updateBoxAction(
  boxId: string,
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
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

  revalidateFinancialViews([boxId]);
}

export async function archiveBoxAction(
  boxId: string,
  _prevState: ActionFormState,
  _formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();

  const referencingTypes = await prisma.incomeType.findMany({
    where: { userId, allocationRules: { some: { financialBoxId: boxId } } },
    select: { name: true },
  });
  if (referencingTypes.length > 0) {
    return {
      error: `Cannot archive: this box is used by the allocation rules for ${referencingTypes
        .map((t) => t.name)
        .join(", ")}. Update those rules first.`,
    };
  }

  const pendingCommitments = await prisma.commitment.findMany({
    where: { userId, financialBoxId: boxId, payments: { some: { status: "PENDING" } } },
    select: { name: true },
  });
  if (pendingCommitments.length > 0) {
    return {
      error: `Cannot archive: this box has pending commitment payments for ${pendingCommitments
        .map((c) => c.name)
        .join(", ")}. Pay off or wait for those commitments first.`,
    };
  }

  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { status: "ARCHIVED" },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }
  revalidateFinancialViews([boxId]);
}

export async function restoreBoxAction(
  boxId: string,
  _prevState: ActionFormState,
  _formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { status: "ACTIVE" },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }
  revalidateFinancialViews([boxId]);
}

const adjustmentSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Number(value)) && value !== "", "Enter a valid amount"),
  description: z.string().trim().optional(),
});

export async function recordManualAdjustmentAction(
  boxId: string,
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = adjustmentSchema.safeParse({
    amount: formData.get("amount"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({ where: { id: boxId, userId } });
      if (!box) throw new Error("Box not found");

      const updateResult = await tx.financialBox.updateMany({
        where: {
          id: boxId,
          userId,
          ...(amount.isNegative() ? { currentBalance: { gte: amount.abs() } } : {}),
        },
        data: { currentBalance: { increment: amount } },
      });
      if (updateResult.count === 0) {
        throw new Error("This adjustment would make the box balance negative");
      }

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: boxId,
          transactionType: "MANUAL_ADJUSTMENT",
          amount: amount.abs(),
          direction: amount.isNegative() ? "OUT" : "IN",
          referenceType: "ManualAdjustment",
          referenceId: boxId,
          description: parsed.data.description,
          transactionDate: new Date(),
        },
      });
    });
  } catch (error) {
    if (error instanceof Error) {
      return { error: error.message };
    }
    throw error;
  }

  revalidateFinancialViews([boxId]);
}
