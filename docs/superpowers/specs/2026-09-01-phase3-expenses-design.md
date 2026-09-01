# Phase 3: Expenses — Design Spec

Status: approved by user 2026-09-01, ready for implementation planning.

## Relationship to prior documents

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (the master spec, authoritative for the Expenses screen's layout) and builds on Phases 0-2's shipped primitives (`Drawer`, `Toast`, `EmptyState`, `Select`, `useActionSuccess`) and conventions (Server Actions re-deriving `userId`, `Prisma.Decimal` for all money arithmetic, `revalidateFinancialViews` for cache invalidation). Only what's new for Phase 3 is covered here.

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phases 0-2.
2. **Backlog closure**: fold in all three of Phase 2's final-review recommendations as opening tasks — `lib/dates.ts`, the shared action/form scaffolding extraction, and (contrary to the reviewer's suggestion) the rounding/remainder policy is explicitly OUT of scope for this phase since Expenses never splits an amount across boxes.
3. **Category creation**: a small Drawer (name only), consistent with every other "create X" flow in the app, rather than a bare inline input.

## A. Opening tasks — closing Phase 2's backlog

### A.1 `lib/dates.ts`

A pinned-timezone date formatting helper, replacing every ad-hoc `new Date(x).toLocaleDateString(...)` call site across the app:

```typescript
const TIME_ZONE = "Asia/Kuwait";

export function formatDate(date: Date | string, style: "full" | "short" = "full"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    ...(style === "full" ? { year: "numeric" } : {}),
  });
}
```

This closes a real display bug, not just a latent one: dates are stored as UTC midnight, and every existing call site formats in the *viewer's local* timezone with no `timeZone` option — in any timezone west of UTC, a date recorded as "Aug 30" renders as "Aug 29". Every existing call site (`components/income/income-client.tsx`'s transaction table, `components/boxes/box-detail-client.tsx`, `components/boxes/boxes-list-client.tsx`, `app/(app)/dashboard/page.tsx`'s three date displays) is migrated to `formatDate` as part of this task — this is a pure display-layer fix, no data model or business-logic change.

### A.2 Shared action/form scaffolding

Three copy-pasted patterns are extracted, now that a third actions module (`lib/expenses/actions.ts`) would otherwise duplicate them a third time:

- `lib/auth/require-user-id.ts` — the `requireUserId()` helper, currently byte-identical in `lib/boxes/actions.ts` and `lib/income/actions.ts`, becomes the single source; both existing files import it instead of declaring their own copy.
- `lib/auth/action-form-state.ts` — `export type ActionFormState = { error?: string } | undefined;` replaces `BoxFormState` and `IncomeFormState` (both already structurally identical) everywhere they're used. Renaming existing exports is acceptable here since this is Phase 3 touching Phase 1/2 files directly, not a later phase guessing at a rename.
- `components/ui/error-banner.tsx` — `<ErrorBanner message={string} />` renders the `bg-red-50 px-3.5 py-2.5 text-sm text-red-600` block currently copy-pasted across `BoxFormDrawer`, `ManualAdjustmentDrawer`, `IncomeTypeFormDrawer`, `AllocationRulesEditor`, and `AddIncomeDrawer` — all five migrated to use it.

### A.3 Rounding/remainder policy — explicitly out of scope

Not addressed this phase. `createExpenseAction` debits exactly one box by exactly the amount entered — there is no percentage split to reconcile. Revisit only if a future phase (e.g. splitting one expense across multiple boxes) introduces the same class of arithmetic Income already has.

## B. Data layer

`lib/expenses/actions.ts`, following the established conventions exactly: every action re-derives `userId` via the now-shared `requireUserId()`, scopes every read/write by it, uses `Prisma.Decimal` for all amount arithmetic, and calls `revalidateFinancialViews`.

- `createExpenseCategoryAction(prevState, formData)` — creates an `ExpenseCategory` with just a `name` (the schema's `@@unique([userId, name])` constraint means a duplicate name for this user is a real DB-level conflict, not just a UX nicety — the action must catch this and return a friendly error rather than letting a raw Prisma unique-constraint error surface).
- `createExpenseAction(prevState, formData)` — `financialBoxId`, `categoryId`, `amount`, `date`, optional `description`. Inside one `prisma.$transaction`: re-fetches the box scoped to `{id, userId, status: "ACTIVE"}` (an archived or cross-user box must be rejected, same pattern as every other box-scoped action), re-fetches the category scoped to `{id, userId}`, checks `box.currentBalance.sub(amount).isNegative()` and rejects with a clear "insufficient balance" message if so (PRD Rule 5 — this is a debit, the mirror image of Phase 1's manual-adjustment credit/debit check), then creates the `Expense` row, decrements `currentBalance`/increments `totalExpenses` via Prisma's atomic operators, and creates one `FinancialTransaction` (`EXPENSE`, `OUT`).

## C. Screens

Layout and exact composition are specified in the master spec's Expenses section — not re-derived here. Notes specific to this phase's implementation:

- **Filter + fetch model**: matching Income's established pattern, the page fetches the full expense list (with category and box names) once server-side; `SearchInput` (its first real consumer), the box `Select`, and the category `Select` all filter that already-fetched list client-side — no server round-trip per keystroke or filter change. `SearchInput` matches against the expense's `description` field (case-insensitive substring).
- **Categories sidebar**: a running total per category (sum of that category's expenses), each row's total computed client-side from the same already-fetched expense list — no separate query.
- **"Add expense" Drawer**: box picker excludes archived boxes (established pattern); on a rejected submission (insufficient balance), the error surfaces via the new shared `<ErrorBanner>`.
- **"Add category" Drawer**: name field only, following the small-Drawer decision above.

## Out of scope for Phase 3

Commitments, Debts, Transaction History, Settings (Phases 4-6). Splitting a single expense across multiple boxes (not in the PRD). Editing or deleting an existing expense (not in the PRD's MVP scope — expenses, like all financial transactions, are append-only per PRD Rule 8).
