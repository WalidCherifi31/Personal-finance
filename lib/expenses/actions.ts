"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const categorySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

export async function createExpenseCategoryAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = categorySchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    await prisma.expenseCategory.create({
      data: { userId, name: parsed.data.name },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "A category with that name already exists" };
    }
    throw error;
  }

  revalidateFinancialViews([]);
}

const expenseSchema = z.object({
  financialBoxId: z.string().min(1, "Select a financial box"),
  categoryId: z.string().min(1, "Select a category"),
  amount: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  date: z.string().min(1, "Date is required"),
  description: z.string().trim().optional(),
});

export async function createExpenseAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = expenseSchema.safeParse({
    financialBoxId: formData.get("financialBoxId"),
    categoryId: formData.get("categoryId"),
    amount: formData.get("amount"),
    date: formData.get("date"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const category = await tx.expenseCategory.findFirst({
        where: { id: parsed.data.categoryId, userId },
      });
      if (!category) throw new Error("Category not found");

      const updateResult = await tx.financialBox.updateMany({
        where: {
          id: box.id,
          userId,
          status: "ACTIVE",
          currentBalance: { gte: amount },
        },
        data: {
          currentBalance: { decrement: amount },
          totalExpenses: { increment: amount },
        },
      });

      if (updateResult.count === 0) {
        throw new Error("This box doesn't have enough balance for this expense");
      }

      const expense = await tx.expense.create({
        data: {
          userId,
          financialBoxId: box.id,
          categoryId: category.id,
          amount,
          date: new Date(parsed.data.date),
          description: parsed.data.description,
        },
      });

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: box.id,
          transactionType: "EXPENSE",
          amount,
          direction: "OUT",
          referenceType: "Expense",
          referenceId: expense.id,
          description: parsed.data.description,
          transactionDate: new Date(parsed.data.date),
        },
      });

      affectedBoxId = box.id;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : []);
}
