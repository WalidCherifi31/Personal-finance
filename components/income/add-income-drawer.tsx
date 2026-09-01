"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { formatAmount } from "@/lib/money";
import { recordIncomeTransactionAction } from "@/lib/income/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export interface CompleteIncomeTypeOption {
  id: string;
  name: string;
  rules: { financialBoxId: string; boxName: string; percentage: string }[];
}

export function AddIncomeDrawer({
  open,
  onClose,
  completeIncomeTypes,
}: {
  open: boolean;
  onClose: () => void;
  completeIncomeTypes: CompleteIncomeTypeOption[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    recordIncomeTransactionAction,
    undefined,
  );
  const { show } = useToast();
  const [selectedTypeId, setSelectedTypeId] = useState("");
  const [amount, setAmount] = useState("");

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Income recorded");
    onClose();
    setSelectedTypeId("");
    setAmount("");
  });

  const selectedType = completeIncomeTypes.find((t) => t.id === selectedTypeId);
  const numericAmount = Number(amount) || 0;

  return (
    <Drawer open={open} onClose={onClose} title="Add income" subtitle="Distributes automatically across your boxes">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Income type
          </span>
          <Select
            name="incomeTypeId"
            required
            placeholder="Choose an income type"
            value={selectedTypeId}
            onChange={(e) => setSelectedTypeId(e.target.value)}
            options={completeIncomeTypes.map((t) => ({ value: t.id, label: t.name }))}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Amount (KWD)
          </span>
          <input
            name="amount"
            type="number"
            step="0.001"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">Date</span>
          <input
            name="date"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Description (optional)
          </span>
          <input
            name="description"
            type="text"
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {selectedType && numericAmount > 0 ? (
          <div className="rounded-xl bg-surface-sunken p-4">
            <p className="text-xs font-semibold uppercase tracking-label text-text-muted">
              Automatic distribution
            </p>
            <div className="mt-2 flex flex-col gap-1.5">
              {selectedType.rules.map((rule) => (
                <div key={rule.financialBoxId} className="flex justify-between text-sm">
                  <span>
                    {rule.boxName} ({rule.percentage}%)
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatAmount((numericAmount * Number(rule.percentage)) / 100)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
        ) : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Recording…" : "Record income"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
