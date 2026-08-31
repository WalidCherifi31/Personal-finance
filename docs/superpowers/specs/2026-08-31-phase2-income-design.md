# Phase 2: Income — Design Spec

Status: approved by user 2026-08-31, ready for implementation planning.

## Relationship to prior documents

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (the master spec, authoritative for the Income screen's layout) and builds on `docs/superpowers/specs/2026-08-31-phase1-boxes-dashboard-design.md` (Phase 1, whose `Drawer`, `Toast`, `Card`, `Button`, `IconButton` primitives and Server Action conventions this phase reuses directly). Only what's new for Phase 2 is covered here.

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phases 0-1.
2. **Allocation-rule sample preview base**: a fixed 1,000 KWD (not a real transaction amount) — simple, predictable, comparable across income types.
3. **Add-income live distribution preview**: built now, not deferred — reuses the same percentage × amount arithmetic as the rule editor's sample preview.
4. **Allocation-rule editor persistence model**: bulk save. Percentage edits, row additions, and row removals are all local React state with instant client-side Total% feedback; one "Save changes" button commits the whole rule set atomically via `saveAllocationRulesAction`, which is the only place server-side 100%-validation happens for rule edits.

## A. Opening tasks

### A.1 Extract `useActionSuccess()`

Phase 1's `BoxFormDrawer` and `ManualAdjustmentDrawer` each independently implement the same pattern: a `useRef<boolean>` tracking the previous `pending` value, and a `useEffect` that fires a success callback when `pending` transitions from `true` to `false` with no `state?.error`. Phase 2 adds two more consumers (the "New income type" Drawer and the "Add income" Drawer), which is the threshold where this should become a shared hook.

`lib/hooks/use-action-success.ts`:

```typescript
"use client";

import { useEffect, useRef } from "react";

export function useActionSuccess(
  pending: boolean,
  hasError: boolean,
  onSuccess: () => void,
) {
  const wasPending = useRef(false);

  useEffect(() => {
    if (wasPending.current && !pending && !hasError) {
      onSuccess();
    }
    wasPending.current = pending;
  }, [pending, hasError, onSuccess]);
}
```

Migrate `BoxFormDrawer` and `ManualAdjustmentDrawer` (Phase 1) to use this hook instead of their inlined copies, in addition to using it in this phase's two new Drawers. This is a refactor of existing, already-tested files — the migration must not change either component's externally-observable behavior (their existing manual-verification behavior from Phase 1 stays correct).

### A.2 `lib/revalidate.ts` — a written revalidation contract

Phase 1's actions each hand-picked which paths to revalidate, and the final review caught three that were missing `/dashboard`. Phase 2's income transactions affect N boxes in one mutation (every box with an allocation rule for that income type), which makes ad-hoc per-action revalidation lists actively error-prone. Centralize it:

```typescript
import { revalidatePath } from "next/cache";

export function revalidateFinancialViews(boxIds: string[]) {
  revalidatePath("/boxes");
  for (const boxId of boxIds) {
    revalidatePath(`/boxes/${boxId}`);
  }
  revalidatePath("/dashboard");
  revalidatePath("/income");
}
```

Every action in this phase calls this instead of hand-listing paths. Retrofitting Phase 1's five box actions to also use this helper is in scope for this phase's opening tasks (small, mechanical, and removes the exact class of bug the final review found).

### A.3 Select primitive

First real consumer. Per the master spec's component inventory: a controlled `<select>`-based dropdown.

```tsx
"use client";

import { type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  options: SelectOption[];
  placeholder?: string;
  size?: "sm" | "md";
}

export function Select({ options, placeholder, size = "md", className, ...props }: SelectProps) {
  const classes = cn(
    "rounded-lg border border-border-default bg-surface-card text-[15px] text-text-body",
    size === "sm" ? "px-3 py-2" : "px-3.5 py-3",
    className,
  );

  return (
    <select className={classes} {...props}>
      {placeholder ? (
        <option value="" disabled>
          {placeholder}
        </option>
      ) : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
```

**Every consumer of `Select` for a box picker in this phase (the rule editor's "Add box to rules" and, indirectly, any box-scoped display) must filter its `options` to `status === "ACTIVE"` boxes only** — this is the master spec's own requirement (archived boxes excluded from pickers in new forms) and was never exercised in Phase 1, which had no box picker.

## B. Data layer

`lib/income/actions.ts`, following Phase 1's established conventions exactly: every action re-derives `userId` from `auth()`, scopes every read/write by it, uses `Prisma.Decimal` for all percentage/amount arithmetic, and calls `revalidateFinancialViews`.

- `createIncomeTypeAction(prevState, formData)` — creates an `IncomeType` with `name`/`description`. No rules yet (added via the editor afterward) — a freshly created type is correctly shown as "Rules incomplete" until its rules are saved summing to 100%.
- `saveAllocationRulesAction(incomeTypeId, prevState, formData)` — `formData` carries the full proposed rule set (box id + percentage pairs, serialized as repeated fields or a JSON blob — implementer's choice, document whichever is used). Validates: every `financialBoxId` belongs to this user and is `ACTIVE`; percentages are each `>= 0` and `<= 100`; the sum equals *exactly* 100.00 (using `Prisma.Decimal` summation, not float addition, to avoid the classic 0.1+0.2 problem — PRD Rule 1 is exact, not "close enough"). On success, inside one `prisma.$transaction`: delete all existing `IncomeAllocationRule` rows for this income type and recreate the full set from the validated input (simplest way to handle adds/removals/edits uniformly — this table has no historical data to preserve, unlike `IncomeAllocation`, which snapshots percentages at transaction time and is never touched by rule edits, per PRD Rule 9).
- `recordIncomeTransactionAction(incomeTypeId, prevState, formData)` — `amount`, `date`, optional `description`. Inside one `prisma.$transaction`: re-fetch this income type's current `IncomeAllocationRule` rows, re-validate they sum to exactly 100% (reject if not — an income type can exist with incomplete rules, but can never be *used* until they're fixed, per PRD §10.1), create the `IncomeTransaction`, then for each rule: compute `amount × percentage / 100` via `Prisma.Decimal`, create an `IncomeAllocation` row snapshotting that rule's percentage and the computed amount, credit the box's `currentBalance`/`totalIncome`, and create one `FinancialTransaction` (`INCOME_ALLOCATION`, `IN`) per box.

## C. Screens

Layout and exact composition are specified in the master spec's Income section — not re-derived here. Notes specific to this phase's implementation:

- **Income type status badge** ("Active · N boxes" vs. red "Rules incomplete") is derived at read time from whether the type's current rules sum to exactly 100% — never a stored flag, matching this project's established pattern of deriving status rather than storing it (Commitment/Debt status in Phase 1's design, `Overdue` derivation).
- **Allocation-rules editor**: a Client Component seeded with the server-fetched current rules as its initial local state. Percentage inputs, the "Add box to rules" `Select` (active boxes not already in the rule set), and per-row trash buttons all mutate local state only. A live-computed Total% (plain JS sum of the local percentage values, not a server round-trip) drives the validation message ("100% — complete" in a success color, or "N% unallocated — this type cannot be used" per the master spec's exact copy). The per-row sample amount is `(percentage / 100) × 1000`, formatted via `formatAmount`. "Save changes" submits the whole local rule set to `saveAllocationRulesAction`; a client-side guard disables the button when the local total isn't exactly 100 (server-side validation is still authoritative — the client check is UX, not the enforcement boundary).
- **Add-income Drawer**: income-type `Select` (only types whose rules currently sum to 100% are selectable — an incomplete type shown disabled/grayed matches PRD §10.1's "must not be able to activate or use an Income Type unless 100%"), amount, date, optional description, and a live per-box distribution preview computed client-side the same way as the rule editor's sample column, but driven by the actual amount being typed instead of the fixed 1,000 base.

## Out of scope for Phase 2

Expenses, Commitments, Debts, Transaction History, Settings (Phases 3-6). The `lib/dates.ts` extraction, the manual-adjustment/`totalIncome`-`totalExpenses` invariant question, and Drawer accessibility hardening remain backlog items from Phase 1's final review — Phase 2 doesn't make any of them worse and doesn't need to resolve them to be correct.
