"use client";

import { useState } from "react";
import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { restoreBoxAction } from "@/lib/boxes/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { BoxFormDrawer } from "./box-form-drawer";

export interface BoxListItem {
  id: string;
  name: string;
  currentBalance: string;
  totalIncome: string;
  totalExpenses: string;
  createdAt: string;
}

function RestoreButton({ boxId }: { boxId: string }) {
  const [, formAction, pending] = useActionState<ActionFormState, FormData>(
    restoreBoxAction.bind(null, boxId),
    undefined,
  );
  return (
    <form action={formAction}>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Restoring…" : "Restore"}
      </Button>
    </form>
  );
}

export function BoxesListClient({
  activeBoxes,
  archivedBoxes,
}: {
  activeBoxes: BoxListItem[];
  archivedBoxes: BoxListItem[];
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  useToast(); // ensures this tree is rendered inside a ToastProvider; throws early if not

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">
            Financial boxes
          </h1>
          <p className="mt-1 text-text-secondary">Organize your money by purpose.</p>
        </div>
        <Button onClick={() => setDrawerOpen(true)}>
          <Icon name="plus" size={16} />
          Create box
        </Button>
      </div>

      {activeBoxes.length === 0 ? (
        <EmptyState
          icon="package"
          message="No boxes yet — create your first one"
          action={<Button onClick={() => setDrawerOpen(true)}>Create box</Button>}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr_120px_40px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Box</span>
            <span>Balance</span>
            <span>Allocated in</span>
            <span>Spent out</span>
            <span>Created</span>
            <span />
          </div>
          {activeBoxes.map((box) => (
            <Link
              key={box.id}
              href={`/boxes/${box.id}`}
              className="grid grid-cols-[1.6fr_1fr_1fr_1fr_120px_40px] items-center gap-4 border-b border-border-subtle px-5 py-4 last:border-b-0 hover:bg-gray-50"
            >
              <span className="font-semibold text-text-strong">{box.name}</span>
              <span className="tabular-nums">{formatAmount(box.currentBalance)}</span>
              <span className="tabular-nums text-text-secondary">{formatAmount(box.totalIncome)}</span>
              <span className="tabular-nums text-text-secondary">{formatAmount(box.totalExpenses)}</span>
              <span className="text-text-muted">{formatDate(box.createdAt, "full")}</span>
              <Icon name="chevron-right" size={16} className="text-text-muted" />
            </Link>
          ))}
        </div>
      )}

      {archivedBoxes.length > 0 ? (
        <div>
          <h2 className="text-title font-semibold text-text-secondary">Archived</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-border-subtle bg-surface-sunken">
            {archivedBoxes.map((box) => (
              <div
                key={box.id}
                className="flex items-center justify-between border-b border-border-subtle px-5 py-4 last:border-b-0"
              >
                <div>
                  <span className="font-medium text-text-secondary">{box.name}</span>
                  <span className="ml-3 tabular-nums text-text-muted">{formatAmount(box.currentBalance)}</span>
                </div>
                <RestoreButton boxId={box.id} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <BoxFormDrawer mode="create" open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
