"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

export interface IncomeTypeListItem {
  id: string;
  name: string;
  description: string | null;
  totalPercentage: string;
  boxCount: number;
  isComplete: boolean;
}

export function IncomeClient({ incomeTypes }: { incomeTypes: IncomeTypeListItem[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(incomeTypes[0]?.id ?? null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Income</h1>
          <p className="mt-1 text-text-secondary">Manage income types and their allocation rules.</p>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary">New income type</Button>
          <Button>Add income</Button>
        </div>
      </div>

      {incomeTypes.length === 0 ? (
        <EmptyState
          icon="circle-dollar-sign"
          message="No income types yet — create your first one"
          action={<Button>New income type</Button>}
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

          <div className="rounded-2xl border border-border-subtle p-4">
            {selectedId ? (
              <p className="text-text-secondary">
                Allocation rules editor arrives in Task 8.
              </p>
            ) : (
              <p className="text-text-secondary">Select an income type to view its rules.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
