"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { createBoxAction, updateBoxAction, type BoxFormState } from "@/lib/boxes/actions";

interface BoxFormDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  box?: { id: string; name: string; description: string | null };
}

export function BoxFormDrawer({ open, onClose, mode, box }: BoxFormDrawerProps) {
  const action = mode === "edit" && box ? updateBoxAction.bind(null, box.id) : createBoxAction;
  const [state, formAction, pending] = useActionState<BoxFormState, FormData>(action, undefined);
  const { show } = useToast();
  const wasPending = useRef(false);

  // useActionState's dispatch function is not awaitable for its result — it's designed to be
  // passed straight to <form action>. To react to a successful submission (close the drawer,
  // show a toast), watch the pending -> !pending transition: if the action just finished and
  // left no error in `state`, treat that as success. This is the standard React 19 pattern for
  // side effects following a Server Action, and is reused by ManualAdjustmentDrawer in Task 11.
  useEffect(() => {
    if (wasPending.current && !pending && !state?.error) {
      show(mode === "create" ? "Box created" : "Box updated");
      onClose();
    }
    wasPending.current = pending;
  }, [pending, state, mode, show, onClose]);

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
