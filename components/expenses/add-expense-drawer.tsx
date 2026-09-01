"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createExpenseAction } from "@/lib/expenses/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function AddExpenseDrawer({
  open,
  onClose,
  activeBoxes,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  activeBoxes: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createExpenseAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Expense recorded");
    onClose();
  });

  return (
    <Drawer open={open} onClose={onClose} title="Add expense" subtitle="Record a new expense">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Financial box
          </span>
          <Select
            name="financialBoxId"
            required
            placeholder="Choose a box"
            options={activeBoxes.map((box) => ({ value: box.id, label: box.name }))}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Category
          </span>
          <Select
            name="categoryId"
            required
            placeholder="Choose a category"
            options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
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

        {state?.error ? <ErrorBanner message={state.error} /> : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Recording…" : "Record expense"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
