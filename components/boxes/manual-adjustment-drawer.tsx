"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { recordManualAdjustmentAction, type BoxFormState } from "@/lib/boxes/actions";

export function ManualAdjustmentDrawer({
  boxId,
  open,
  onClose,
}: {
  boxId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [state, formAction, pending] = useActionState<BoxFormState, FormData>(
    recordManualAdjustmentAction.bind(null, boxId),
    undefined,
  );
  const { show } = useToast();
  const wasPending = useRef(false);

  // Same pending -> !pending success-detection pattern as BoxFormDrawer (Task 10) — see the
  // comment there for why useActionState's dispatch can't just be awaited directly.
  useEffect(() => {
    if (wasPending.current && !pending && !state?.error) {
      show("Adjustment recorded");
      onClose();
    }
    wasPending.current = pending;
  }, [pending, state, show, onClose]);

  return (
    <Drawer open={open} onClose={onClose} title="Manual adjustment" subtitle="Positive to add, negative to subtract">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Amount (KWD)
          </span>
          <input
            name="amount"
            type="number"
            step="0.001"
            required
            placeholder="e.g. 25 or -10.500"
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

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
        ) : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Saving…" : "Record adjustment"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
