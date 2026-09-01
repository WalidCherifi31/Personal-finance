import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { SignOutButton } from "@/components/shell/sign-out-button";

const BUSINESS_RULES = [
  "Every income type's allocation rules must total exactly 100%.",
  "Every income transaction automatically distributes its entire amount — no unallocated income is possible.",
  "Every expense must belong to exactly one financial box.",
  "A financial box's balance can never go negative.",
  "An expense can never exceed the available balance of its financial box.",
  "Commitment payments are always deducted from the financial box assigned to that commitment.",
  "Every debt payment must specify which financial box was used.",
  "Historical financial transactions are never deleted.",
  "Editing an income type's allocation rules never changes how past income transactions were already distributed.",
  "All financial calculations use precise decimal arithmetic, never floating-point.",
];

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;
  const name = session.user.name ?? session.user.email ?? "Account";

  const [boxCount, incomeTypeCount, categoryCount, transactionCount] = await Promise.all([
    prisma.financialBox.count({ where: { userId } }),
    prisma.incomeType.count({ where: { userId } }),
    prisma.expenseCategory.count({ where: { userId } }),
    prisma.financialTransaction.count({ where: { userId } }),
  ]);

  return (
    <div className="flex max-w-[820px] flex-col gap-4">
      <Card className="flex items-center justify-between p-5 shadow-card">
        <div className="flex items-center gap-3.5">
          <Avatar name={name} size={52} />
          <div>
            <div className="font-semibold text-text-strong">{name}</div>
            <div className="text-sm text-text-muted">{session.user.email}</div>
          </div>
        </div>
        <SignOutButton />
      </Card>

      <div className="grid grid-cols-2 gap-4">
        <Card className="p-5 shadow-card">
          <div className="text-label font-semibold uppercase tracking-label text-text-muted">Currency</div>
          <div className="mt-3.5 text-title font-bold text-text-strong">Kuwaiti Dinar (KWD)</div>
          <div className="mt-1.5 text-sm text-text-secondary">
            Single-currency system. Amounts carry 3 decimal places.
          </div>
        </Card>

        <Card className="p-5 shadow-card">
          <div className="text-label font-semibold uppercase tracking-label text-text-muted">Reference data</div>
          <div className="mt-3.5 flex flex-col gap-2.5">
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Financial boxes</span>
              <span className="text-[15px] font-semibold text-text-strong">{boxCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Income types</span>
              <span className="text-[15px] font-semibold text-text-strong">{incomeTypeCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Expense categories</span>
              <span className="text-[15px] font-semibold text-text-strong">{categoryCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Recorded transactions</span>
              <span className="text-[15px] font-semibold text-text-strong">{transactionCount}</span>
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-5 shadow-card">
        <div className="text-label font-semibold uppercase tracking-label text-text-muted">
          Business rules in force
        </div>
        <div className="mt-3.5 flex flex-col gap-2.5">
          {BUSINESS_RULES.map((rule) => (
            <div key={rule} className="flex items-start gap-2.5">
              <Icon name="check" size={18} className="mt-0.5 shrink-0 text-text-muted" />
              <span className="text-[15px] text-text-body">{rule}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
