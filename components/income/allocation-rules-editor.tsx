"use client";

import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/error-banner";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { formatAmount } from "@/lib/money";
import { saveAllocationRulesAction } from "@/lib/income/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

const SAMPLE_BASE = 1000;

export interface EditableRule {
  financialBoxId: string;
  percentage: string;
}

export function AllocationRulesEditor({
  incomeTypeId,
  incomeTypeName,
  initialRules,
  activeBoxes,
  allBoxes,
}: {
  incomeTypeId: string;
  incomeTypeName: string;
  initialRules: EditableRule[];
  activeBoxes: { id: string; name: string }[];
  allBoxes: { id: string; name: string }[];
}) {
  const [rules, setRules] = useState<EditableRule[]>(initialRules);
  const [boxToAdd, setBoxToAdd] = useState("");
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    saveAllocationRulesAction.bind(null, incomeTypeId),
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Allocation rules saved");
  });

  // Name lookup must cover archived boxes too (a rule can still reference one),
  // separately from the picker below which only ever offers active boxes.
  const boxNameById = useMemo(
    () => new Map(allBoxes.map((box) => [box.id, box.name])),
    [allBoxes],
  );
  const availableBoxes = activeBoxes.filter(
    (box) => !rules.some((rule) => rule.financialBoxId === box.id),
  );

  const total = rules.reduce((sum, rule) => sum + (Number(rule.percentage) || 0), 0);
  const isValidTotal = Math.abs(total - 100) < 0.001;

  function updatePercentage(financialBoxId: string, percentage: string) {
    setRules((prev) =>
      prev.map((rule) => (rule.financialBoxId === financialBoxId ? { ...rule, percentage } : rule)),
    );
  }

  function removeRule(financialBoxId: string) {
    setRules((prev) => prev.filter((rule) => rule.financialBoxId !== financialBoxId));
  }

  function addBox() {
    if (!boxToAdd) return;
    setRules((prev) => [...prev, { financialBoxId: boxToAdd, percentage: "0" }]);
    setBoxToAdd("");
  }

  return (
    <div className="rounded-2xl border border-border-subtle p-4">
      <h3 className="text-title font-semibold text-text-strong">{incomeTypeName} — allocation rules</h3>

      <div className="mt-4 flex flex-col gap-2">
        {rules.map((rule) => (
          <div
            key={rule.financialBoxId}
            className="grid grid-cols-[1fr_130px_160px_40px] items-center gap-3 rounded-xl bg-surface-sunken px-4 py-3"
          >
            <span>{boxNameById.get(rule.financialBoxId) ?? "Unknown box"}</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={rule.percentage}
                onChange={(e) => updatePercentage(rule.financialBoxId, e.target.value)}
                className="w-20 rounded-lg border border-border-default px-2 py-1.5 text-right text-[15px]"
              />
              <span className="text-text-muted">%</span>
            </div>
            <span className="tabular-nums text-sm text-text-muted">
              On {formatAmount(SAMPLE_BASE)}: {formatAmount((SAMPLE_BASE * (Number(rule.percentage) || 0)) / 100)}
            </span>
            <IconButton
              icon="trash-2"
              aria-label={`Remove ${boxNameById.get(rule.financialBoxId) ?? "box"}`}
              onClick={() => removeRule(rule.financialBoxId)}
            />
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Select
            size="sm"
            placeholder="Choose a box"
            value={boxToAdd}
            onChange={(e) => setBoxToAdd(e.target.value)}
            options={availableBoxes.map((box) => ({ value: box.id, label: box.name }))}
          />
          <Button type="button" variant="secondary" size="sm" onClick={addBox} disabled={!boxToAdd}>
            Add box to rules
          </Button>
        </div>
        <div className="text-right">
          <p className={isValidTotal ? "text-sm text-green-600" : "text-sm font-semibold text-red-600"}>
            {isValidTotal
              ? "100% — complete"
              : `${(100 - total).toFixed(2)}% unallocated — this type cannot be used`}
          </p>
          <p className="text-heading font-bold tabular-nums">{total.toFixed(2)}%</p>
        </div>
      </div>

      <form
        action={(formData) => {
          formData.set("rules", JSON.stringify(rules));
          return formAction(formData);
        }}
        className="mt-4"
      >
        {state?.error ? (
          <div className="mb-3">
            <ErrorBanner message={state.error} />
          </div>
        ) : null}
        <Button type="submit" disabled={pending || !isValidTotal || rules.length === 0}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </form>
    </div>
  );
}
