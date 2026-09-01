"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useToast } from "@/components/ui/toast";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { payCommitmentAction } from "@/lib/commitments/actions";
import { CreateCommitmentDrawer } from "./create-commitment-drawer";

export interface CommitmentListItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
}

export interface CommitmentPaymentListItem {
  id: string;
  commitmentName: string;
  dueDay: number;
  financialBoxId: string;
  boxName: string;
  dueDate: string;
  amount: string;
  status: "PENDING" | "PAID";
  paymentDate: string | null;
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
}

function PayButton({ paymentId }: { paymentId: string }) {
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  const { show } = useToast();

  function handlePay() {
    startTransition(async () => {
      const result = await payCommitmentAction(paymentId, undefined, new FormData());
      if (result?.error) {
        setError(result.error);
      } else {
        setError(undefined);
        show("Payment recorded");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={handlePay}>
        {pending ? "Paying…" : "Pay"}
      </Button>
      {error ? <ErrorBanner message={error} /> : null}
    </div>
  );
}

export function CommitmentsClient({
  commitments,
  payments,
  activeBoxes,
}: {
  commitments: CommitmentListItem[];
  payments: CommitmentPaymentListItem[];
  activeBoxes: { id: string; name: string }[];
}) {
  const [tab, setTab] = useState("upcoming");
  const [createOpen, setCreateOpen] = useState(false);
  const today = useMemo(() => new Date(), []);

  const stats = useMemo(() => {
    const activeCommitments = commitments.filter(
      (c) => new Date(c.startDate) <= today && today <= new Date(c.endDate),
    ).length;

    const thisMonthKey = monthKey(today);
    const dueThisMonth = payments.filter((p) => monthKey(new Date(p.dueDate)) === thisMonthKey);
    const dueThisMonthTotal = dueThisMonth.reduce((sum, p) => sum + Number(p.amount), 0);
    const paidThisMonthTotal = dueThisMonth
      .filter((p) => p.status === "PAID")
      .reduce((sum, p) => sum + Number(p.amount), 0);

    const overduePayments = payments.filter((p) => p.status === "PENDING" && new Date(p.dueDate) < today);
    const overdueTotal = overduePayments.reduce((sum, p) => sum + Number(p.amount), 0);

    return {
      activeCommitments,
      dueThisMonthTotal,
      paidThisMonthTotal,
      overdueCount: overduePayments.length,
      overdueTotal,
    };
  }, [commitments, payments, today]);

  const rows = useMemo(() => {
    if (tab === "upcoming") {
      return payments
        .filter((p) => p.status === "PENDING")
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    }
    return payments
      .filter((p) => p.status === "PAID")
      .sort(
        (a, b) =>
          new Date(b.paymentDate ?? b.dueDate).getTime() - new Date(a.paymentDate ?? a.dueDate).getTime(),
      );
  }, [payments, tab]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Commitments</h1>
          <p className="mt-1 text-text-secondary">Recurring monthly obligations, tracked to payment.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>Create commitment</Button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Active commitments</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{stats.activeCommitments}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Due this month</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.dueThisMonthTotal)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Paid this month</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.paidThisMonthTotal)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Overdue</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.overdueTotal)}</div>
          <div className="mt-1 text-sm text-text-secondary">{stats.overdueCount} payment(s)</div>
        </div>
      </div>

      <SegmentedTabs
        tabs={[
          { value: "upcoming", label: "This month & upcoming" },
          { value: "history", label: "Payment history" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {payments.length === 0 ? (
        <EmptyState
          icon="calendar"
          message="No commitments yet"
          action={<Button onClick={() => setCreateOpen(true)}>Create commitment</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="calendar"
          message={tab === "upcoming" ? "Nothing due right now" : "No payments recorded yet"}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[1.4fr_1fr_120px_130px_120px_110px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Commitment</span>
            <span>Financial box</span>
            <span>Due</span>
            <span className="text-right">Amount</span>
            <span>Status</span>
            <span></span>
          </div>
          {rows.map((payment) => {
            const isOverdue = payment.status === "PENDING" && new Date(payment.dueDate) < today;
            return (
              <div
                key={payment.id}
                className="grid grid-cols-[1.4fr_1fr_120px_130px_120px_110px] items-center gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
              >
                <div>
                  <div className="font-semibold text-text-strong">{payment.commitmentName}</div>
                  <div className="text-xs text-text-secondary">Due day {payment.dueDay}</div>
                </div>
                <span className="text-text-body">{payment.boxName}</span>
                <span className="text-text-secondary">{formatDate(payment.dueDate, "short")}</span>
                <span className="text-right tabular-nums font-semibold text-text-strong">
                  {formatAmount(payment.amount)}
                </span>
                <div>
                  {payment.status === "PAID" ? (
                    <span className="text-xs font-semibold uppercase tracking-label text-text-muted">
                      Paid {payment.paymentDate ? formatDate(payment.paymentDate, "short") : ""}
                    </span>
                  ) : isOverdue ? (
                    <span className="text-xs font-bold uppercase tracking-label text-red-600">Overdue</span>
                  ) : (
                    <span className="text-xs font-semibold uppercase tracking-label text-text-body">Pending</span>
                  )}
                </div>
                <div className="flex justify-end">
                  {payment.status === "PENDING" ? <PayButton paymentId={payment.id} /> : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <CreateCommitmentDrawer open={createOpen} onClose={() => setCreateOpen(false)} activeBoxes={activeBoxes} />
    </div>
  );
}
