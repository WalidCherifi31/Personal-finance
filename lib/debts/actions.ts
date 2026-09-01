"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const debtSchema = z
  .object({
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
  })
  .refine((data) => !data.dueDate || new Date(data.startDate) <= new Date(data.dueDate), {
    message: "Due date must be on or after the start date",
    path: ["dueDate"],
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

  try {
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
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews([]);
}

const debtPaymentSchema = z.object({
  financialBoxId: z.string().min(1, "Select a financial box"),
  amount: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  paymentDate: z.string().min(1, "Payment date is required"),
  description: z.string().trim().optional(),
});

export async function recordDebtPaymentAction(
  debtId: string,
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = debtPaymentSchema.safeParse({
    financialBoxId: formData.get("financialBoxId"),
    amount: formData.get("amount"),
    paymentDate: formData.get("paymentDate"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const debt = await tx.debt.findFirst({ where: { id: debtId, userId } });
      if (!debt) throw new Error("Debt not found");
      if (debt.remainingAmount.isZero()) throw new Error("This debt is already fully paid");
      if (amount.greaterThan(debt.remainingAmount)) {
        throw new Error("This payment exceeds the remaining balance of this debt");
      }

      const debtUpdateResult = await tx.debt.updateMany({
        where: { id: debtId, userId, remainingAmount: { gte: amount } },
        data: { remainingAmount: { decrement: amount } },
      });
      if (debtUpdateResult.count === 0) {
        throw new Error("This payment exceeds the remaining balance of this debt");
      }

      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const isCredit = debt.direction === "OWED_TO_ME";
      const boxUpdateResult = await tx.financialBox.updateMany({
        where: {
          id: box.id,
          userId,
          status: "ACTIVE",
          ...(isCredit ? {} : { currentBalance: { gte: amount } }),
        },
        data: isCredit
          ? { currentBalance: { increment: amount }, totalIncome: { increment: amount } }
          : { currentBalance: { decrement: amount }, totalExpenses: { increment: amount } },
      });
      if (boxUpdateResult.count === 0) {
        throw new Error("This box doesn't have enough balance for this payment");
      }

      const payment = await tx.debtPayment.create({
        data: {
          debtId: debt.id,
          financialBoxId: box.id,
          amount,
          paymentDate: new Date(parsed.data.paymentDate),
          description: parsed.data.description,
        },
      });

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: box.id,
          transactionType: "DEBT_PAYMENT",
          amount,
          direction: isCredit ? "IN" : "OUT",
          referenceType: "DebtPayment",
          referenceId: payment.id,
          description: parsed.data.description ?? `${debt.name} payment`,
          transactionDate: new Date(parsed.data.paymentDate),
        },
      });

      affectedBoxId = box.id;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : [], [debtId]);
}
