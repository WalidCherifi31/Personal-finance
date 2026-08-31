"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";
import { formatAmount } from "@/lib/money";
import { AllocationRulesEditor } from "./allocation-rules-editor";
import { IncomeTypeFormDrawer } from "./income-type-form-drawer";
import { AddIncomeDrawer } from "./add-income-drawer";

export interface IncomeTypeListItem {
  id: string;
  name: string;
  description: string | null;
  totalPercentage: string;
  boxCount: number;
  isComplete: boolean;
  rules: { financialBoxId: string; boxName: string; percentage: string }[];
}

export interface TransactionItem {
  id: string;
  date: string;
  amount: string;
  description: string | null;
  distribution: string;
}

export function IncomeClient({
  incomeTypes,
  activeBoxes,
  allBoxes,
  transactionsByIncomeTypeId,
}: {
  incomeTypes: IncomeTypeListItem[];
  activeBoxes: { id: string; name: string }[];
  allBoxes: { id: string; name: string }[];
  transactionsByIncomeTypeId: Record<string, TransactionItem[]>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(incomeTypes[0]?.id ?? null);
  const [newTypeDrawerOpen, setNewTypeDrawerOpen] = useState(false);
  const [addIncomeDrawerOpen, setAddIncomeDrawerOpen] = useState(false);

  const completeIncomeTypes = incomeTypes
    .filter((type) => type.isComplete)
    .map((type) => ({
      id: type.id,
      name: type.name,
      rules: type.rules.map((rule) => ({
        financialBoxId: rule.financialBoxId,
        boxName: rule.boxName,
        percentage: rule.percentage,
      })),
    }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Income</h1>
          <p className="mt-1 text-text-secondary">Manage income types and their allocation rules.</p>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => setNewTypeDrawerOpen(true)}>
            New income type
          </Button>
          <Button onClick={() => setAddIncomeDrawerOpen(true)}>Add income</Button>
        </div>
      </div>

      {incomeTypes.length === 0 ? (
        <EmptyState
          icon="circle-dollar-sign"
          message="No income types yet — create your first one"
          action={<Button onClick={() => setNewTypeDrawerOpen(true)}>New income type</Button>}
        />
      ) : (
        <div className="grid grid-cols-[340px_1fr] gap-4">
          <div className="flex flex-col gap-2">
            {incomeTypes.map((type) => (
              <button
                key={type.id}
                onClick={() => setSelectedId(type.id)}
                className={cn(
                  "rounded-2xl border p-4 text-left transition-colors",
                  selectedId === type.id
                    ? "border-black bg-surface-card"
                    : "border-border-subtle hover:bg-gray-50",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-text-strong">{type.name}</span>
                  <span className="tabular-nums text-sm text-text-muted">{type.totalPercentage}%</span>
                </div>
                {type.description ? (
                  <p className="mt-1 text-sm text-text-secondary">{type.description}</p>
                ) : null}
                <p
                  className={cn(
                    "mt-2 text-xs font-semibold",
                    type.isComplete ? "text-text-muted" : "text-red-600",
                  )}
                >
                  {type.isComplete ? `Active · ${type.boxCount} boxes` : "Rules incomplete"}
                </p>
              </button>
            ))}
          </div>

          {selectedId ? (
            (() => {
              const selected = incomeTypes.find((t) => t.id === selectedId)!;
              const transactions = transactionsByIncomeTypeId[selectedId] ?? [];
              return (
                <div>
                  <AllocationRulesEditor
                    key={selected.id}
                    incomeTypeId={selected.id}
                    incomeTypeName={selected.name}
                    initialRules={selected.rules}
                    activeBoxes={activeBoxes}
                    allBoxes={allBoxes}
                  />
                  {transactions.length > 0 ? (
                    <div className="mt-4 overflow-hidden rounded-2xl border border-border-subtle">
                      <div className="grid grid-cols-[110px_130px_1.5fr_1.6fr] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
                        <span>Date</span>
                        <span>Amount</span>
                        <span>Description</span>
                        <span>Distribution</span>
                      </div>
                      {transactions.map((tx) => (
                        <div
                          key={tx.id}
                          className="grid grid-cols-[110px_130px_1.5fr_1.6fr] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
                        >
                          <span className="text-text-muted">
                            {new Date(tx.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                          </span>
                          <span className="tabular-nums font-semibold">{formatAmount(tx.amount)}</span>
                          <span className="text-text-secondary">{tx.description ?? "—"}</span>
                          <span className="text-text-secondary">{tx.distribution}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })()
          ) : (
            <div className="rounded-2xl border border-border-subtle p-4">
              <p className="text-text-secondary">Select an income type to view its rules.</p>
            </div>
          )}
        </div>
      )}

      <IncomeTypeFormDrawer open={newTypeDrawerOpen} onClose={() => setNewTypeDrawerOpen(false)} />
      <AddIncomeDrawer
        open={addIncomeDrawerOpen}
        onClose={() => setAddIncomeDrawerOpen(false)}
        completeIncomeTypes={completeIncomeTypes}
      />
    </div>
  );
}
