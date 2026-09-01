import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { DebtDetailClient, type DebtDetailData } from "@/components/debts/debt-detail-client";

export default async function DebtDetailPage({
  params,
}: {
  params: Promise<{ debtId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const { debtId } = await params;

  const debt = await prisma.debt.findFirst({ where: { id: debtId, userId: session.user.id } });
  if (!debt) notFound();

  const payments = await prisma.debtPayment.findMany({
    where: { debtId: debt.id },
    orderBy: { paymentDate: "desc" },
    include: { financialBox: true },
  });

  const data: DebtDetailData = {
    id: debt.id,
    name: debt.name,
    direction: debt.direction,
    personName: debt.personName,
    originalAmount: String(debt.originalAmount),
    remainingAmount: String(debt.remainingAmount),
    dueDate: debt.dueDate ? debt.dueDate.toISOString() : null,
    payments: payments.map((p) => ({
      id: p.id,
      date: p.paymentDate.toISOString(),
      boxName: p.financialBox.name,
      description: p.description,
      amount: String(p.amount),
    })),
  };

  return <DebtDetailClient debt={data} />;
}
