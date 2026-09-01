import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { HistoryClient, type HistoryTransactionItem } from "@/components/history/history-client";

export default async function HistoryPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [transactions, incomeTransactions, expenses, boxes, incomeTypes, categories, totalCount] = await Promise.all([
    prisma.financialTransaction.findMany({
      where: { userId },
      orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: { financialBox: true },
    }),
    prisma.incomeTransaction.findMany({
      where: { userId },
      select: { id: true, incomeTypeId: true, incomeType: { select: { name: true } } },
    }),
    prisma.expense.findMany({
      where: { userId },
      select: { id: true, categoryId: true, category: { select: { name: true } } },
    }),
    prisma.financialBox.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.incomeType.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.expenseCategory.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.financialTransaction.count({ where: { userId } }),
  ]);

  const incomeTransactionMap = new Map(
    incomeTransactions.map((it) => [it.id, { incomeTypeId: it.incomeTypeId, incomeTypeName: it.incomeType.name }]),
  );
  const expenseMap = new Map(
    expenses.map((exp) => [exp.id, { categoryId: exp.categoryId, categoryName: exp.category.name }]),
  );

  const items: HistoryTransactionItem[] = transactions.map((tx) => {
    const incomeInfo =
      tx.transactionType === "INCOME_ALLOCATION" ? incomeTransactionMap.get(tx.referenceId) : undefined;
    const expenseInfo = tx.transactionType === "EXPENSE" ? expenseMap.get(tx.referenceId) : undefined;
    return {
      id: tx.id,
      date: tx.transactionDate.toISOString(),
      transactionType: tx.transactionType,
      financialBoxId: tx.financialBoxId,
      boxName: tx.financialBox.name,
      description: tx.description,
      amount: String(tx.amount),
      direction: tx.direction,
      incomeTypeId: incomeInfo?.incomeTypeId ?? null,
      incomeTypeName: incomeInfo?.incomeTypeName ?? null,
      categoryId: expenseInfo?.categoryId ?? null,
      categoryName: expenseInfo?.categoryName ?? null,
    };
  });

  return (
    <HistoryClient
      transactions={items}
      boxes={boxes.map((box) => ({ id: box.id, name: box.name }))}
      incomeTypes={incomeTypes.map((it) => ({ id: it.id, name: it.name }))}
      categories={categories.map((cat) => ({ id: cat.id, name: cat.name }))}
      totalCount={totalCount}
    />
  );
}
