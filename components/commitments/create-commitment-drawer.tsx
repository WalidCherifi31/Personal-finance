"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createCommitmentAction } from "@/lib/commitments/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function CreateCommitmentDrawer({
  open,
  onClose,
  activeBoxes,
}: {
  open: boolean;
  onClose: () => void;
  activeBoxes: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createCommitmentAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Commitment created");
    onClose();
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create commitment"
      subtitle="Schedule a recurring monthly obligation"
    >
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">Name</span>
          <input
            name="name"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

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
            Monthly amount (KWD)
          </span>
          <input
            name="monthlyAmount"
            type="number"
            step="0.001"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Start date
          </span>
          <input
            name="startDate"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            End date
          </span>
          <input
            name="endDate"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Due day of month
          </span>
          <input
            name="dueDay"
            type="number"
            min={1}
            max={28}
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
            {pending ? "Creating…" : "Create commitment"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
