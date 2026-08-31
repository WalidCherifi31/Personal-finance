import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { TabNav, type Tab } from "@/components/ui/tab-nav";
import { formatAmount } from "@/lib/money";

const NAV_TABS: Tab[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Boxes", href: "/boxes" },
  { label: "Income", href: "/income" },
  { label: "Expenses", href: "/expenses" },
  { label: "Commitments", href: "/commitments" },
  { label: "Debts", href: "/debts" },
  { label: "History", href: "/history" },
  { label: "Settings", href: "/settings" },
];

export function AppHeader({
  userName,
  totalBalance,
}: {
  userName: string;
  totalBalance: number | string;
}) {
  return (
    <header className="flex items-center gap-6 border-b border-border-subtle bg-surface-card px-7 pt-4 pb-4">
      <div className="flex items-center gap-2.5">
        <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-black">
          <Icon name="package" className="text-white" />
        </div>
        <span className="text-[19px] font-extrabold tracking-tight">boxes</span>
      </div>

      <TabNav tabs={NAV_TABS} className="flex-1" />

      <div className="flex items-center gap-4">
        <div className="text-right">
          <div className="text-xs uppercase tracking-label text-text-muted">
            Total balance
          </div>
          <div className="tabular-nums text-[15px] font-semibold">
            {formatAmount(totalBalance)}
          </div>
        </div>
        <div className="h-6 w-px bg-border-subtle" />
        <IconButton icon="bell" aria-label="Notifications" disabled />
        <Avatar name={userName} />
      </div>
    </header>
  );
}
