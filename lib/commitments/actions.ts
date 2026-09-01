"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const commitmentSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    financialBoxId: z.string().min(1, "Select a financial box"),
    monthlyAmount: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
    startDate: z.string().min(1, "Start date is required"),
    endDate: z.string().min(1, "End date is required"),
    dueDay: z.coerce
      .number()
      .int()
      .min(1, "Due day must be between 1 and 28")
      .max(28, "Due day must be between 1 and 28"),
    description: z.string().trim().optional(),
  })
  .refine((data) => new Date(data.startDate) <= new Date(data.endDate), {
    message: "Start date must be before end date",
    path: ["endDate"],
  });

function monthlyDueDates(startDate: Date, endDate: Date, dueDay: number): Date[] {
  const dates: Date[] = [];
  let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
  const last = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1));

  while (cursor.getTime() <= last.getTime()) {
    const due = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), dueDay));
    if (due.getTime() >= startDate.getTime() && due.getTime() <= endDate.getTime()) {
      dates.push(due);
    }
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }

  return dates;
}

export async function createCommitmentAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = commitmentSchema.safeParse({
    name: formData.get("name"),
    financialBoxId: formData.get("financialBoxId"),
    monthlyAmount: formData.get("monthlyAmount"),
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
    dueDay: formData.get("dueDay"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const monthlyAmount = new Prisma.Decimal(parsed.data.monthlyAmount);
  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);
  const dueDates = monthlyDueDates(startDate, endDate, parsed.data.dueDay);
  if (dueDates.length === 0) {
    return {
      error: "This date range and due day would generate no payments — adjust the due day or extend the end date",
    };
  }
  if (dueDates.length > 360) {
    return { error: "This commitment's date range is too long — the maximum is 30 years (360 monthly payments)" };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const commitment = await tx.commitment.create({
        data: {
          userId,
          financialBoxId: box.id,
          name: parsed.data.name,
          monthlyAmount,
          startDate,
          endDate,
          dueDay: parsed.data.dueDay,
          description: parsed.data.description,
        },
      });

      await tx.commitmentPayment.createMany({
        data: dueDates.map((dueDate) => ({
          commitmentId: commitment.id,
          financialBoxId: box.id,
          amount: monthlyAmount,
          dueDate,
          status: "PENDING" as const,
        })),
      });
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews([parsed.data.financialBoxId]);
}

export async function payCommitmentAction(
  commitmentPaymentId: string,
  _prevState: ActionFormState,
  _formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.commitmentPayment.findFirst({
        where: { id: commitmentPaymentId, commitment: { userId } },
        include: { commitment: true },
      });
      if (!payment) throw new Error("Commitment payment not found");

      const paymentDate = new Date();
      const claimResult = await tx.commitmentPayment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "PAID", paymentDate },
      });
      if (claimResult.count === 0) {
        throw new Error("This payment has already been paid");
      }

      const updateResult = await tx.financialBox.updateMany({
        where: {
          id: payment.financialBoxId,
          userId,
          status: "ACTIVE",
          currentBalance: { gte: payment.amount },
        },
        data: {
          currentBalance: { decrement: payment.amount },
          totalExpenses: { increment: payment.amount },
        },
      });
      if (updateResult.count === 0) {
        throw new Error("This box doesn't have enough balance for this commitment payment");
      }

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: payment.financialBoxId,
          transactionType: "COMMITMENT_PAYMENT",
          amount: payment.amount,
          direction: "OUT",
          referenceType: "CommitmentPayment",
          referenceId: payment.id,
          description: `${payment.commitment.name} payment`,
          transactionDate: paymentDate,
        },
      });

      affectedBoxId = payment.financialBoxId;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : []);
}
