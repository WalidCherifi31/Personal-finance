"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { AddDebtDrawer } from "./add-debt-drawer";

export interface DebtListItem {
  id: string;
  name: string;
  direction: "I_OWE" | "OWED_TO_ME";
  personName: string;
  originalAmount: string;
  remainingAmount: string;
  dueDate: string | null;
}

type DebtStatus = "Fully Paid" | "Overdue" | "Partially Paid" | "Active";

function debtStatus(debt: DebtListItem, today: Date): DebtStatus {
  if (Number(debt.remainingAmount) === 0) return "Fully Paid";
  if (debt.dueDate && new Date(debt.dueDate) < today) return "Overdue";
  if (Number(debt.remainingAmount) < Number(debt.originalAmount)) return "Partially Paid";
  return "Active";
}

export function DebtsClient({ debts }: { debts: DebtListItem[] }) {
  const [tab, setTab] = useState("i-owe");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const today = useMemo(() => new Date(), []);

  const stats = useMemo(() => {
    const totalIOwe = debts
      .filter((d) => d.direction === "I_OWE")
      .reduce((sum, d) => sum + Number(d.remainingAmount), 0);
    const totalOwedToMe = debts
      .filter((d) => d.direction === "OWED_TO_ME")
      .reduce((sum, d) => sum + Number(d.remainingAmount), 0);
    const overdueCount = debts.filter((d) => debtStatus(d, today) === "Overdue").length;
    return { totalIOwe, totalOwedToMe, overdueCount };
  }, [debts, today]);

  const rows = useMemo(
    () => debts.filter((d) => (tab === "i-owe" ? d.direction === "I_OWE" : d.direction === "OWED_TO_ME")),
    [debts, tab],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Debts</h1>
          <p className="mt-1 text-text-secondary">Track what you owe and what&apos;s owed to you.</p>
        </div>
        <Button onClick={() => setDrawerOpen(true)}>Add debt</Button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total I owe</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.totalIOwe)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total owed to me</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.totalOwedToMe)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Overdue</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{stats.overdueCount}</div>
        </div>
      </div>

      <SegmentedTabs
        tabs={[
          { value: "i-owe", label: "I owe" },
          { value: "owed-to-me", label: "Owed to me" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {debts.length === 0 ? (
        <EmptyState
          icon="credit-card"
          message="No debts yet"
          action={<Button onClick={() => setDrawerOpen(true)}>Add debt</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="credit-card"
          message={tab === "i-owe" ? "No debts you owe" : "No debts owed to you"}
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-4">
          {rows.map((debt) => {
            const status = debtStatus(debt, today);
            const paid = Number(debt.originalAmount) - Number(debt.remainingAmount);
            const pct = Number(debt.originalAmount) > 0 ? (paid / Number(debt.originalAmount)) * 100 : 0;
            return (
              <Link
                key={debt.id}
                href={`/debts/${debt.id}`}
                className="rounded-2xl border border-border-subtle p-5 hover:bg-gray-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-text-strong">{debt.name}</div>
                    <div className="mt-0.5 text-sm text-text-secondary">{debt.personName}</div>
                  </div>
                  <span
                    className={
                      status === "Overdue"
                        ? "text-xs font-bold uppercase tracking-label text-red-600"
                        : "text-xs font-semibold uppercase tracking-label text-text-muted"
                    }
                  >
                    {status}
                  </span>
                </div>
                <div className="mt-4 text-[26px] font-extrabold tabular-nums text-text-strong">
                  {formatAmount(debt.remainingAmount)}
                </div>
                <div className="mt-1 text-sm text-text-secondary">
                  remaining of {formatAmount(debt.originalAmount)}
                </div>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-gray-150">
                  <div
                    className="h-1.5 rounded-full bg-black"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-sm text-text-secondary">
                  <span>{formatAmount(paid)} paid</span>
                  <span>{debt.dueDate ? formatDate(debt.dueDate, "short") : "No due date"}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <AddDebtDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
