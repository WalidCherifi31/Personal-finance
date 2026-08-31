import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { IncomeClient, type IncomeTypeListItem } from "@/components/income/income-client";

export default async function IncomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const incomeTypes = await prisma.incomeType.findMany({
    where: { userId: session.user.id },
    include: { allocationRules: true },
    orderBy: { createdAt: "asc" },
  });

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
    };
  });

  return <IncomeClient incomeTypes={items} />;
}
