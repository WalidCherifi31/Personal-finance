"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { revalidateFinancialViews } from "@/lib/revalidate";

export type IncomeFormState = { error?: string } | undefined;

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user.id;
}

const incomeTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
});

export async function createIncomeTypeAction(
  _prevState: IncomeFormState,
  formData: FormData,
): Promise<IncomeFormState> {
  const userId = await requireUserId();
  const parsed = incomeTypeSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  await prisma.incomeType.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidateFinancialViews([]);
}

const ruleInputSchema = z.object({
  financialBoxId: z.string().min(1),
  percentage: z
    .string()
    .refine(
      (v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) >= 0 && Number(v) <= 100,
      "Each percentage must be between 0 and 100, with at most 2 decimal places",
    ),
});
const rulesSchema = z.array(ruleInputSchema).min(1, "Add at least one box before saving");

export async function saveAllocationRulesAction(
  incomeTypeId: string,
  _prevState: IncomeFormState,
  formData: FormData,
): Promise<IncomeFormState> {
  const userId = await requireUserId();

  const incomeType = await prisma.incomeType.findFirst({ where: { id: incomeTypeId, userId } });
  if (!incomeType) return { error: "Income type not found" };

  let rawRules: unknown;
  try {
    rawRules = JSON.parse(String(formData.get("rules") ?? "[]"));
  } catch {
    return { error: "Invalid rules data" };
  }
  const parsed = rulesSchema.safeParse(rawRules);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid rules" };
  }

  const boxIds = parsed.data.map((r) => r.financialBoxId);
  if (new Set(boxIds).size !== boxIds.length) {
    return { error: "Each box can only appear once in the rules" };
  }

  const activeBoxCount = await prisma.financialBox.count({
    where: { id: { in: boxIds }, userId, status: "ACTIVE" },
  });
  if (activeBoxCount !== boxIds.length) {
    return { error: "One or more selected boxes are invalid or archived" };
  }

  const total = parsed.data.reduce(
    (sum, rule) => sum.add(new Prisma.Decimal(rule.percentage)),
    new Prisma.Decimal(0),
  );
  if (!total.equals(new Prisma.Decimal(100))) {
    return { error: `Rules must total exactly 100% (currently ${total.toString()}%)` };
  }

  await prisma.$transaction([
    prisma.incomeAllocationRule.deleteMany({ where: { incomeTypeId } }),
    prisma.incomeAllocationRule.createMany({
      data: parsed.data.map((rule) => ({
        incomeTypeId,
        financialBoxId: rule.financialBoxId,
        percentage: new Prisma.Decimal(rule.percentage),
      })),
    }),
  ]);

  revalidateFinancialViews(boxIds);
}
