# Phase 5: Debts — Design Spec

Status: approved by user 2026-09-01, ready for implementation planning.

## Relationship to prior documents

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (the master spec, authoritative for the Debts list/detail screens' layout) and the PRD's §18-21 (Debt Management, Create Debt, Debt Tracking, Debt Payments), Rule 7, and the "Debt Fully Paid" edge case. It builds on Phases 0-4's shipped primitives (`Drawer`, `Toast`, `EmptyState`, `Select`, `ErrorBanner`, `SegmentedTabs`, `useActionSuccess`, `formatDate`, `formatAmount`) and conventions (Server Actions re-deriving `userId` via the shared `requireUserId()`, the shared `ActionFormState`, `Prisma.Decimal` for all money arithmetic, `revalidateFinancialViews` for cache invalidation, the atomic-conditional-`updateMany` balance-guard pattern established in Phase 3 and reused in Phase 4).

The `Debt` and `DebtPayment` models already exist in `prisma/schema.prisma` (created in Phase 0) and are already seeded (`prisma/seed.ts` — 4 debts, 2 `I_OWE`/2 `OWED_TO_ME`, each with one payment) and already read by the Dashboard's "Debt overview" (aggregate `remainingAmount` sums by direction). This phase adds the write path (create, record payment) and the two dedicated screens; it does not change the schema.

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phases 0-4.
2. **Overdue-derivation nuance**: Phase 4's final review found that "Overdue" fires the instant a UTC-midnight due-date timestamp passes, rather than waiting out the full Kuwait calendar day. Debts' own status derivation has the identical nuance. Decision: keep deferring — Debts reproduces the same literal instant-comparison already used by Commitments and the Dashboard, for consistency. The shared "Kuwait calendar date" comparison utility remains a dedicated future task, not bolted onto this phase.
3. **Overpayment**: a debt payment exceeding the debt's `remainingAmount` is rejected outright (clear error, no payment recorded) — mirrors every other balance guard already in the app (Rule 4's box-never-negative, Rule 5's expense-can't-exceed-balance).

## A. Data layer — `lib/debts/actions.ts`

Follows the established conventions exactly: every action re-derives `userId` via the shared `requireUserId()`, returns the shared `ActionFormState`, uses `Prisma.Decimal` for all amount arithmetic, and calls `revalidateFinancialViews` after a successful mutation.

### A.1 `createDebtAction(prevState, formData)`

Fields, per PRD §19:
- `name` (string, required)
- `direction` (`"I_OWE" | "OWED_TO_ME"`, required)
- `personName` (string, required)
- `originalAmount` (decimal string, required, > 0)
- `startDate` (date, required)
- `dueDate` (date, optional)
- `installmentAmount` (decimal string, optional, > 0 if present)
- `description` (optional)

Creates one `Debt` row with `remainingAmount` set equal to `originalAmount` (no payments yet). No box is involved and no balance changes — a debt only records an obligation; money only moves when a payment is recorded. Calls `revalidateFinancialViews([])` on success (no box is affected by creation; `/debts` is unconditionally included in that helper per section D below).

### A.2 `recordDebtPaymentAction(debtId, prevState, formData)`

Bound to a specific `Debt` id (`recordDebtPaymentAction.bind(null, debtId)`), matching `payCommitmentAction`'s bound-id pattern. Fields, per PRD §21 (Rule 7 — the user chooses the box for every debt payment, unlike Commitments where the box is fixed at creation):
- `financialBoxId` (required; any box scoped `{id, userId, status: "ACTIVE"}` — archived boxes excluded from the picker, same as every other box-picker)
- `amount` (decimal string, required, > 0)
- `paymentDate` (date, required)
- `description` (optional)

Validation, then inside one `prisma.$transaction`:

1. Re-fetch the debt scoped `{id, userId}` — reject if not found/cross-user.
2. Reject if `debt.remainingAmount.isZero()` ("This debt is already fully paid").
3. Reject if `amount` (as `Prisma.Decimal`) is greater than `debt.remainingAmount` ("This payment exceeds the remaining balance of this debt").
4. **Atomically decrement `Debt.remainingAmount`**: `tx.debt.updateMany({ where: { id: debtId, userId, remainingAmount: { gte: amount } }, data: { remainingAmount: { decrement: amount } } })` — `count === 0` throws a generic "This payment exceeds the remaining balance of this debt" (the same message as step 3's pre-check; the pre-check is a fast, friendly path, the atomic guard is the actual enforcement against a concurrent payment on the same debt). This closes the exact class of race Phase 3 and Phase 4 both had to fix reactively — built in here from the start, not discovered after the fact.
5. **Direction-dependent box effect** — confirmed directly from the Phase 0 seed script's own `isCredit = direction === "OWED_TO_ME"` logic, which is the authoritative precedent for this semantics, not a new decision:
   - **`I_OWE`**: a payment debits the box (money leaving to pay down what you owe). Re-fetch the box scoped `{id, userId, status: "ACTIVE"}` first for a friendly "box not found/archived" error, then atomically decrement with a balance guard: `tx.financialBox.updateMany({ where: { id, userId, status: "ACTIVE", currentBalance: { gte: amount } }, data: { currentBalance: { decrement: amount }, totalExpenses: { increment: amount } } })` — `count === 0` throws "This box doesn't have enough balance for this payment" (Rule 4). `totalExpenses` increments, matching the established precedent (Phase 0's seed `debit()` helper, and Commitments' `payCommitmentAction`) that this field means "money spent," not literally "rows in the `Expense` table."
   - **`OWED_TO_ME`**: a payment credits the box (someone paying the user back). Re-fetch the box the same way for the friendly error, then a plain atomic increment (no balance guard needed — a credit can never make a box go negative, matching `recordIncomeTransactionAction`'s precedent): `tx.financialBox.updateMany({ where: { id, userId, status: "ACTIVE" }, data: { currentBalance: { increment: amount }, totalIncome: { increment: amount } } })`. `totalIncome` increments here (money genuinely arriving), mirroring the field's meaning for every other credit in the app.
6. Create one `FinancialTransaction`: `transactionType: "DEBT_PAYMENT"`, `direction: "OUT"` for `I_OWE` / `"IN"` for `OWED_TO_ME`, positive `amount`, `referenceType: "DebtPayment"`, `referenceId` = the new `DebtPayment`'s id.
7. Create the `DebtPayment` row itself.

Call `revalidateFinancialViews([affectedBoxId], [debtId])` on success (see section D for the extended signature).

### A.3 Status derivation — never stored

Computed at read time, matching Commitments' `Overdue` precedent exactly:
- `Fully Paid` if `remainingAmount === 0` (Decimal equality, never float) — per the PRD's edge case.
- else `Overdue` if `dueDate` is set and `dueDate < today` (the same literal instant-comparison already used elsewhere — the Decision above explicitly defers fixing this nuance).
- else `Partially Paid` if `remainingAmount < originalAmount` (some payment has been made).
- else `Active` (no payments yet, not overdue).

### A.4 No edit, no delete — explicitly out of scope

Same literal reading of the PRD as Commitments: §18-21 describes only create and payment, with no edit section (unlike Financial Boxes' explicit §8.2), and the mock's Debts screens have no edit/delete affordance — only "Add debt" and "Record payment."

## B. Screens

Layout matches the mock's actual markup (read directly from `Finance Boxes.dc.html`), not re-derived from memory:

- **`/debts` (list)**: header (title + subtitle) + "Add debt" button. A 3-stat grid — proposed fresh (no existing precedent to copy, same as Commitments' stats): **Total I owe** (sum of `remainingAmount` where `direction: I_OWE`), **Total owed to me** (sum where `direction: OWED_TO_ME`), **Overdue** (count of debts currently deriving to `Overdue`). A `SegmentedTabs` 2-tab subnav ("I owe" / "Owed to me") filtering one server-fetched list client-side, matching Commitments' exact pattern (reusing the primitive built in Phase 4, not a new component). A card grid (`grid-template-columns: repeat(auto-fill, minmax(340px, 1fr))` per the mock) — each card: debt name + person name; a status badge (`Overdue` bold red, everything else muted); the remaining amount large (26px/800 per the mock, an established one-off size for card totals); "remaining of {originalAmount}"; a thin progress bar (`(originalAmount - remainingAmount) / originalAmount`); a footer row ("{originalAmount - remainingAmount} paid" / the due date via `formatDate`, or "No due date" if unset). Clicking a card navigates to its detail page.
- **`/debts/[debtId]` (detail)**: a "← All debts" back link; header (debt name + a subtitle, e.g. the person's name and direction) + "Record payment" button. A 4-stat grid: **Original amount**, **Remaining amount**, **Total paid** (`originalAmount - remainingAmount`), **Due date** (via `formatDate`, or "No due date"). A payment-history table (Date, Financial box, Description, Amount) — Amount rendered signed via `formatAmount(..., { signed: true })` (matching Box detail's existing convention for ledger rows), positive for `OWED_TO_ME` credits, negative for `I_OWE` debits, so the direction is visually unambiguous without a separate column.
- **"Add debt" Drawer**: the A.1 fields. Direction is a `Select` with two options ("I owe" / "Owed to me"). `ErrorBanner` for rejections, `useActionSuccess` to close+refresh — same shape as every other create-Drawer.
- **"Record payment" Drawer**: the A.2 fields, box picker excludes archived boxes. On a rejected submission (overpayment, insufficient box balance, fully-paid debt), the error surfaces via the shared `ErrorBanner`.
- **Empty state**: `/debts`'s true-empty state (zero debts at all) gets a message + "Add debt" CTA, distinguishing it from "no debts in this tab" (a user with only `I_OWE` debts viewing "Owed to me") — matching the convention established by Phase 3's fix-round finding, applied here from the start rather than discovered later.

## C. Consumers already built, unchanged by this phase

**Dashboard** ("Debt overview") already aggregates `remainingAmount` by `direction` directly (Phase 1) — will reflect this phase's payments with no further work, since a payment only ever decreases `remainingAmount`.

## D. `lib/revalidate.ts` — extended signature

`revalidateFinancialViews` currently takes only `boxIds: string[]`. Extend it to also accept an optional `debtIds` array, mirroring the existing per-box-id loop:

```typescript
export function revalidateFinancialViews(boxIds: string[], debtIds: string[] = []) {
  revalidatePath("/boxes");
  for (const boxId of boxIds) {
    revalidatePath(`/boxes/${boxId}`);
  }
  revalidatePath("/dashboard");
  revalidatePath("/income");
  revalidatePath("/expenses");
  revalidatePath("/commitments");
  revalidatePath("/debts");
  for (const debtId of debtIds) {
    revalidatePath(`/debts/${debtId}`);
  }
}
```

Every existing call site (Boxes/Income/Expenses/Commitments actions) keeps working unchanged since `debtIds` defaults to an empty array — this is a purely additive signature change, not a breaking one.

## Out of scope for Phase 5

Transaction History + Settings (Phase 6 — the final phase). Editing or deleting a debt (§A.4). The Kuwait-calendar-date Overdue-comparison fix (Decision 2 above — deferred).
