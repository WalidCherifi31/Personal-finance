"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { createBoxAction, updateBoxAction } from "@/lib/boxes/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { useActionSuccess } from "@/lib/hooks/use-action-success";

interface BoxFormDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  box?: { id: string; name: string; description: string | null };
}

export function BoxFormDrawer({ open, onClose, mode, box }: BoxFormDrawerProps) {
  const action = mode === "edit" && box ? updateBoxAction.bind(null, box.id) : createBoxAction;
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(action, undefined);
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show(mode === "create" ? "Box created" : "Box updated");
    onClose();
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Create box" : "Edit box"}
      subtitle={mode === "create" ? "Add a new financial box" : "Update the box's name or description"}
    >
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Box name
          </span>
          <input
            name="name"
            type="text"
            required
            defaultValue={box?.name}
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
            defaultValue={box?.description ?? ""}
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
            {pending ? "Saving…" : mode === "create" ? "Create box" : "Save changes"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
