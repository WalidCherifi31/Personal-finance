import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import {
  IncomeClient,
  type IncomeTypeListItem,
  type TransactionItem,
} from "@/components/income/income-client";

export default async function IncomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const [incomeTypes, activeBoxes, allBoxes, transactionsByType] = await Promise.all([
    prisma.incomeType.findMany({
      where: { userId: session.user.id },
      include: { allocationRules: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.financialBox.findMany({
      where: { userId: session.user.id, status: "ACTIVE" },
      orderBy: { name: "asc" },
    }),
    prisma.financialBox.findMany({
      where: { userId: session.user.id },
      orderBy: { name: "asc" },
    }),
    prisma.incomeTransaction.findMany({
      where: { userId: session.user.id },
      orderBy: { date: "desc" },
      take: 200,
      include: { allocations: { include: { financialBox: true } } },
    }),
  ]);

  const transactionsByIncomeTypeId: Record<string, TransactionItem[]> = {};
  for (const tx of transactionsByType) {
    const item: TransactionItem = {
      id: tx.id,
      date: tx.date.toISOString(),
      amount: tx.amount.toString(),
      description: tx.description,
      distribution: tx.allocations
        .map((a) => `${a.financialBox.name} ${a.percentage.toString()}%`)
        .join(", "),
    };
    (transactionsByIncomeTypeId[tx.incomeTypeId] ??= []).push(item);
  }

  // Name lookup covers ALL boxes (active + archived) so that rule rows and the
  // Add-income distribution preview never render "Unknown box" / a blank name
  // when a rule references a box that has since been archived. The picker
  // options below (activeBoxes) remain ACTIVE-only on purpose.
  const boxNameById = new Map(allBoxes.map((box) => [box.id, box.name]));

  const items: IncomeTypeListItem[] = incomeTypes.map((type) => {
    const total = type.allocationRules.reduce(
      (sum, rule) => sum.add(rule.percentage),
      new Prisma.Decimal(0),
    );
    return {
      id: type.id,
      name: type.name,
      description: type.description,
      totalPercentage: total.toString(),
      boxCount: type.allocationRules.length,
      isComplete: total.equals(new Prisma.Decimal(100)),
      rules: type.allocationRules.map((rule) => ({
        financialBoxId: rule.financialBoxId,
        boxName: boxNameById.get(rule.financialBoxId) ?? "",
        percentage: rule.percentage.toString(),
      })),
    };
  });

  return (
    <IncomeClient
      incomeTypes={items}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
      allBoxes={allBoxes.map((box) => ({ id: box.id, name: box.name }))}
      transactionsByIncomeTypeId={transactionsByIncomeTypeId}
    />
  );
}
