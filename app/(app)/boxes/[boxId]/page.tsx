import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { BoxDetailClient, type BoxDetailData } from "@/components/boxes/box-detail-client";

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  INCOME_ALLOCATION: "Income allocation",
  EXPENSE: "Expense",
  COMMITMENT_PAYMENT: "Commitment payment",
  DEBT_PAYMENT: "Debt payment",
  MANUAL_ADJUSTMENT: "Manual adjustment",
};

export default async function BoxDetailPage({
  params,
}: {
  params: Promise<{ boxId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const { boxId } = await params;

  const box = await prisma.financialBox.findFirst({
    where: { id: boxId, userId: session.user.id },
  });
  if (!box) notFound();

  const [transactions, allocationRules, commitments] = await Promise.all([
    prisma.financialTransaction.findMany({
      where: { financialBoxId: box.id },
      orderBy: { transactionDate: "desc" },
      take: 50,
    }),
    prisma.incomeAllocationRule.findMany({
      where: { financialBoxId: box.id },
      include: { incomeType: true },
    }),
    prisma.commitment.findMany({ where: { financialBoxId: box.id } }),
  ]);

  const data: BoxDetailData = {
    id: box.id,
    name: box.name,
    description: box.description,
    status: box.status,
    currentBalance: String(box.currentBalance),
    totalIncome: String(box.totalIncome),
    totalExpenses: String(box.totalExpenses),
    transactions: transactions.map((tx) => ({
      id: tx.id,
      date: tx.transactionDate.toISOString(),
      type: TRANSACTION_TYPE_LABELS[tx.transactionType] ?? tx.transactionType,
      description: tx.description,
      amount: String(tx.amount),
      direction: tx.direction,
    })),
    feedingIncomeTypes: allocationRules.map((rule) => ({
      name: rule.incomeType.name,
      percentage: String(rule.percentage),
    })),
    linkedCommitments: commitments.map((c) => ({
      name: c.name,
      monthlyAmount: String(c.monthlyAmount),
    })),
  };

  return <BoxDetailClient box={data} />;
}
