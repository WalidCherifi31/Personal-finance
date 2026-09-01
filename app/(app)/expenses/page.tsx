import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { ExpensesClient, type ExpenseListItem, type CategoryListItem } from "@/components/expenses/expenses-client";

export default async function ExpensesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [expenses, categories, activeBoxes] = await Promise.all([
    prisma.expense.findMany({
      where: { userId },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      include: { category: true, financialBox: true },
    }),
    prisma.expenseCategory.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { name: "asc" } }),
  ]);

  const expenseItems: ExpenseListItem[] = expenses.map((exp) => ({
    id: exp.id,
    date: exp.date.toISOString(),
    categoryId: exp.categoryId,
    categoryName: exp.category.name,
    financialBoxId: exp.financialBoxId,
    boxName: exp.financialBox.name,
    description: exp.description,
    amount: String(exp.amount),
  }));

  const categoryItems: CategoryListItem[] = categories.map((cat) => ({ id: cat.id, name: cat.name }));

  return (
    <ExpensesClient
      expenses={expenseItems}
      categories={categoryItems}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
}
