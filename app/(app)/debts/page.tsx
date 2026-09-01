import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { DebtsClient, type DebtListItem } from "@/components/debts/debts-client";

export default async function DebtsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const debts = await prisma.debt.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });

  const debtItems: DebtListItem[] = debts.map((d) => ({
    id: d.id,
    name: d.name,
    direction: d.direction,
    personName: d.personName,
    originalAmount: String(d.originalAmount),
    remainingAmount: String(d.remainingAmount),
    dueDate: d.dueDate ? d.dueDate.toISOString() : null,
  }));

  return <DebtsClient debts={debtItems} />;
}
