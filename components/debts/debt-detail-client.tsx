"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { RecordDebtPaymentDrawer } from "./record-debt-payment-drawer";

export interface DebtDetailData {
  id: string;
  name: string;
  direction: "I_OWE" | "OWED_TO_ME";
  personName: string;
  originalAmount: string;
  remainingAmount: string;
  dueDate: string | null;
  payments: {
    id: string;
    date: string;
    boxName: string;
    description: string | null;
    amount: string;
  }[];
}

export function DebtDetailClient({
  debt,
  activeBoxes,
}: {
  debt: DebtDetailData;
  activeBoxes: { id: string; name: string }[];
}) {
  const totalPaid = Number(debt.originalAmount) - Number(debt.remainingAmount);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/debts" className="text-sm text-text-link">
        ← All debts
      </Link>

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">{debt.name}</h1>
          <p className="mt-1 text-text-secondary">
            {debt.personName} · {debt.direction === "I_OWE" ? "You owe" : "Owed to you"}
          </p>
        </div>
        <Button onClick={() => setDrawerOpen(true)}>Record payment</Button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Original amount</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(debt.originalAmount)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Remaining amount</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(debt.remainingAmount)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total paid</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(totalPaid)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Due date</div>
          <div className="mt-1 text-heading font-bold tabular-nums">
            {debt.dueDate ? formatDate(debt.dueDate, "full") : "No due date"}
          </div>
        </div>
      </div>

      {debt.payments.length === 0 ? (
        <EmptyState icon="credit-card" message="No payments recorded yet" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[130px_1fr_1.4fr_140px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Financial box</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {debt.payments.map((p) => (
            <div
              key={p.id}
              className="grid grid-cols-[130px_1fr_1.4fr_140px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-muted">{formatDate(p.date, "short")}</span>
              <span className="text-text-body">{p.boxName}</span>
              <span className="text-text-secondary">{p.description ?? "—"}</span>
              <span className="text-right tabular-nums font-semibold text-text-strong">
                {formatAmount(debt.direction === "OWED_TO_ME" ? p.amount : `-${p.amount}`, { signed: true })}
              </span>
            </div>
          ))}
        </div>
      )}

      <RecordDebtPaymentDrawer
        debtId={debt.id}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeBoxes={activeBoxes}
      />
    </div>
  );
}
