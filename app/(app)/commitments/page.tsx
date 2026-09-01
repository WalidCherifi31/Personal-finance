import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import {
  CommitmentsClient,
  type CommitmentListItem,
  type CommitmentPaymentListItem,
} from "@/components/commitments/commitments-client";

export default async function CommitmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [commitments, pendingPayments, paidPayments, activeBoxes] = await Promise.all([
    prisma.commitment.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId }, status: "PENDING" },
      orderBy: { dueDate: "asc" },
      take: 500,
      include: { commitment: true, financialBox: true },
    }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId }, status: "PAID" },
      orderBy: [{ paymentDate: "desc" }, { dueDate: "desc" }],
      take: 500,
      include: { commitment: true, financialBox: true },
    }),
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { name: "asc" } }),
  ]);
  const payments = [...pendingPayments, ...paidPayments];

  const commitmentItems: CommitmentListItem[] = commitments.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate.toISOString(),
    endDate: c.endDate.toISOString(),
  }));

  const paymentItems: CommitmentPaymentListItem[] = payments.map((p) => ({
    id: p.id,
    commitmentName: p.commitment.name,
    dueDay: p.commitment.dueDay,
    financialBoxId: p.financialBoxId,
    boxName: p.financialBox.name,
    dueDate: p.dueDate.toISOString(),
    amount: String(p.amount),
    status: p.status,
    paymentDate: p.paymentDate ? p.paymentDate.toISOString() : null,
  }));

  return (
    <CommitmentsClient
      commitments={commitmentItems}
      payments={paymentItems}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
}
