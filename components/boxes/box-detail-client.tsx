"use client";

import { useState } from "react";
import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { archiveBoxAction } from "@/lib/boxes/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { BoxFormDrawer } from "./box-form-drawer";
import { ManualAdjustmentDrawer } from "./manual-adjustment-drawer";

export interface BoxDetailData {
  id: string;
  name: string;
  description: string | null;
  status: "ACTIVE" | "ARCHIVED";
  currentBalance: string;
  totalIncome: string;
  totalExpenses: string;
  transactions: {
    id: string;
    date: string;
    type: string;
    description: string | null;
    amount: string;
    direction: "IN" | "OUT";
  }[];
  feedingIncomeTypes: { name: string; percentage: string }[];
  linkedCommitments: { name: string; monthlyAmount: string }[];
}

function ArchiveButton({ boxId }: { boxId: string }) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    archiveBoxAction.bind(null, boxId),
    undefined,
  );
  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Archiving…" : "Archive"}
      </Button>
      {state?.error ? (
        <p className="max-w-xs rounded-lg bg-red-50 px-3.5 py-2.5 text-right text-sm text-red-600">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export function BoxDetailClient({ box }: { box: BoxDetailData }) {
  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/boxes" className="text-sm text-text-link">
        ← All boxes
      </Link>

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">{box.name}</h1>
          {box.description ? <p className="mt-1 text-text-secondary">{box.description}</p> : null}
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            Edit box
          </Button>
          <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
            Manual adjustment
          </Button>
          {box.status === "ACTIVE" ? <ArchiveButton boxId={box.id} /> : null}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Balance</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.currentBalance)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total income</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.totalIncome)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total expenses</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.totalExpenses)}</div>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_320px] gap-4">
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[110px_1.1fr_1.6fr_130px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Type</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {box.transactions.map((tx) => (
            <div
              key={tx.id}
              className="grid grid-cols-[110px_1.1fr_1.6fr_130px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-muted">
                {formatDate(tx.date, "short")}
              </span>
              <span>{tx.type}</span>
              <span className="text-text-secondary">{tx.description ?? "—"}</span>
              <span className="text-right tabular-nums">
                {formatAmount(tx.direction === "OUT" ? `-${tx.amount}` : tx.amount, { signed: true })}
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-5 rounded-2xl border border-border-subtle p-4">
          <div>
            <h3 className="text-sm font-semibold text-text-strong">Fed by income types</h3>
            <div className="mt-2 flex flex-col gap-2">
              {box.feedingIncomeTypes.length === 0 ? (
                <p className="text-sm text-text-muted">No income types allocate to this box yet.</p>
              ) : (
                box.feedingIncomeTypes.map((it) => (
                  <div key={it.name} className="flex justify-between text-sm">
                    <span>{it.name}</span>
                    <span className="tabular-nums text-text-secondary">{it.percentage}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="border-t border-border-subtle pt-4">
            <h3 className="text-sm font-semibold text-text-strong">Commitments on this box</h3>
            <div className="mt-2 flex flex-col gap-2">
              {box.linkedCommitments.length === 0 ? (
                <p className="text-sm text-text-muted">No commitments linked to this box.</p>
              ) : (
                box.linkedCommitments.map((c) => (
                  <div key={c.name} className="flex justify-between text-sm">
                    <span>{c.name}</span>
                    <span className="tabular-nums text-text-secondary">{formatAmount(c.monthlyAmount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <BoxFormDrawer
        mode="edit"
        box={{ id: box.id, name: box.name, description: box.description }}
        open={editOpen}
        onClose={() => setEditOpen(false)}
      />
      <ManualAdjustmentDrawer boxId={box.id} open={adjustOpen} onClose={() => setAdjustOpen(false)} />
    </div>
  );
}
