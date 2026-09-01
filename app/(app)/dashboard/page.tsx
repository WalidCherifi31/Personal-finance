import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { formatAmount } from "@/lib/money";
import { StatTile } from "@/components/dashboard/stat-tile";
import { AllocationChart } from "@/components/dashboard/allocation-chart";
import { BoxBalanceBreakdown } from "@/components/dashboard/box-balance-breakdown";
import { formatDate } from "@/lib/dates";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [
    boxes,
    totalBalanceAgg,
    totalIncomeAgg,
    totalExpensesAgg,
    activeBoxCount,
    recentIncome,
    recentExpenses,
    upcomingCommitmentPayments,
    debtsIOwe,
    debtsOwedToMe,
  ] = await Promise.all([
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { createdAt: "asc" } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { currentBalance: true } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { totalIncome: true } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { totalExpenses: true } }),
    prisma.financialBox.count({ where: { userId, status: "ACTIVE" } }),
    prisma.incomeTransaction.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 5,
      include: { incomeType: true },
    }),
    prisma.expense.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 5,
      include: { category: true, financialBox: true },
    }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId }, status: "PENDING" },
      orderBy: { dueDate: "asc" },
      take: 5,
      include: { commitment: true },
    }),
    prisma.debt.aggregate({ where: { userId, direction: "I_OWE" }, _sum: { remainingAmount: true } }),
    prisma.debt.aggregate({ where: { userId, direction: "OWED_TO_ME" }, _sum: { remainingAmount: true } }),
  ]);

  const today = new Date();

  const sixMonthsAgo = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  const monthlyTransactions = await prisma.financialTransaction.findMany({
    where: { userId, transactionDate: { gte: sixMonthsAgo } },
    select: { transactionDate: true, amount: true, direction: true },
  });

  const monthBuckets = new Map<string, { in: number; out: number }>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    monthBuckets.set(`${d.getFullYear()}-${d.getMonth()}`, { in: 0, out: 0 });
  }
  for (const tx of monthlyTransactions) {
    const key = `${tx.transactionDate.getFullYear()}-${tx.transactionDate.getMonth()}`;
    const bucket = monthBuckets.get(key);
    if (!bucket) continue;
    if (tx.direction === "IN") bucket.in += Number(tx.amount);
    else bucket.out += Number(tx.amount);
  }
  const monthLabels = Array.from(monthBuckets.keys()).map((key) => {
    const month = Number(key.split("-")[1]);
    return {
      label: MONTH_NAMES[month],
      ...monthBuckets.get(key)!,
    };
  });

  const totalBalanceNumber = Number(totalBalanceAgg._sum.currentBalance ?? 0);
  const boxBalanceItems = boxes.map((box) => ({ name: box.name, balance: Number(box.currentBalance) }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-label uppercase tracking-label text-text-muted">Total financial balance</div>
          <div className="text-[44px] font-extrabold tabular-nums text-text-strong">
            {formatAmount(totalBalanceAgg._sum.currentBalance?.toString() ?? "0")}
          </div>
        </div>
        <div className="flex gap-3">
          <Link href="/expenses">
            <Button variant="secondary">Add expense</Button>
          </Link>
          <Link href="/income">
            <Button>Add income</Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
        <StatTile label="Active boxes" value={String(activeBoxCount)} />
        <StatTile
          label="Total allocated"
          value={formatAmount(totalIncomeAgg._sum.totalIncome?.toString() ?? "0")}
        />
        <StatTile
          label="Total spent"
          value={formatAmount(totalExpensesAgg._sum.totalExpenses?.toString() ?? "0")}
        />
        <StatTile
          label="Debt owed to me"
          value={formatAmount(debtsOwedToMe._sum.remainingAmount?.toString() ?? "0")}
        />
      </div>

      <div className="grid grid-cols-[1.35fr_1fr] gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <AllocationChart months={monthLabels} />
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <BoxBalanceBreakdown boxes={boxBalanceItems} total={totalBalanceNumber} />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h2 className="text-title font-semibold text-text-strong">Financial boxes</h2>
          <Link href="/boxes" className="text-sm text-text-link">
            View all
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3.5">
          {boxes.map((box) => (
            <Link
              key={box.id}
              href={`/boxes/${box.id}`}
              className="rounded-2xl border border-border-subtle p-4 hover:bg-gray-50"
            >
              <div className="flex items-center justify-between font-semibold text-text-strong">
                {box.name}
              </div>
              <div className="mt-2 text-heading font-bold tabular-nums">
                {formatAmount(String(box.currentBalance))}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <h2 className="text-title font-semibold text-text-strong">Recent income</h2>
          <div className="mt-3 flex flex-col gap-2">
            {recentIncome.map((tx) => (
              <div key={tx.id} className="flex justify-between rounded-xl bg-surface-sunken px-4 py-3">
                <div>
                  <div className="font-medium text-text-strong">{tx.incomeType.name}</div>
                  <div className="text-sm text-text-muted">
                    {formatDate(tx.date, "short")}
                  </div>
                </div>
                <div className="tabular-nums font-semibold">{formatAmount(String(tx.amount))}</div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="text-title font-semibold text-text-strong">Recent expenses</h2>
          <div className="mt-3 flex flex-col gap-2">
            {recentExpenses.map((exp) => (
              <div key={exp.id} className="flex justify-between rounded-xl bg-surface-sunken px-4 py-3">
                <div>
                  <div className="font-medium text-text-strong">{exp.category.name}</div>
                  <div className="text-sm text-text-muted">{exp.financialBox.name}</div>
                </div>
                <div className="tabular-nums font-semibold">{formatAmount(String(exp.amount))}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[1.5fr_1fr] gap-4">
        <div>
          <h2 className="text-title font-semibold text-text-strong">Upcoming commitments</h2>
          <div className="mt-3 flex flex-col gap-2">
            {upcomingCommitmentPayments.map((payment) => {
              const isOverdue = payment.dueDate < today;
              return (
                <div key={payment.id} className="flex items-center justify-between rounded-xl bg-surface-sunken px-4 py-3">
                  <div>
                    <div className="font-medium text-text-strong">{payment.commitment.name}</div>
                    <div className="text-sm text-text-muted">
                      Due {formatDate(payment.dueDate, "short")}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={isOverdue ? "font-bold text-red-600" : "text-text-body"}>
                      {isOverdue ? "Overdue" : "Pending"}
                    </span>
                    <span className="tabular-nums font-semibold">{formatAmount(String(payment.amount))}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <h2 className="text-title font-semibold text-text-strong">Debt overview</h2>
          <div className="mt-3 flex flex-col divide-y divide-border-subtle">
            <div className="flex justify-between py-2">
              <span className="text-text-secondary">Total I owe</span>
              <span className="tabular-nums font-semibold">
                {formatAmount(debtsIOwe._sum.remainingAmount?.toString() ?? "0")}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-text-secondary">Total owed to me</span>
              <span className="tabular-nums font-semibold">
                {formatAmount(debtsOwedToMe._sum.remainingAmount?.toString() ?? "0")}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
