# Phase 4: Commitments — Design Spec

Status: approved by user 2026-09-01, ready for implementation planning.

## Relationship to prior documents

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (the master spec, authoritative for the Commitments screen's layout) and the PRD's §14-17 (Commitment Management, Status, Payment) and §28 edge cases (Commitment End Date, Overdue Commitments). It builds on Phases 0-3's shipped primitives (`Drawer`, `Toast`, `EmptyState`, `Select`, `ErrorBanner`, `useActionSuccess`, `formatDate`) and conventions (Server Actions re-deriving `userId` via the shared `requireUserId()`, the shared `ActionFormState` type, `Prisma.Decimal` for all money arithmetic, `revalidateFinancialViews` for cache invalidation, the atomic-conditional-`updateMany` balance-check pattern established and twice-verified in Phase 3). Only what's new for Phase 4 is covered here.

The `Commitment` and `CommitmentPayment` models already exist in `prisma/schema.prisma` (created in Phase 0) and are already seeded (`prisma/seed.ts`) and already read by the Dashboard ("Upcoming commitments" section) and Box detail ("Commitments on this box" sidebar) — this phase adds the write path (create, pay) and the dedicated `/commitments` screen; it does not change the schema.

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phases 0-3.
2. **Monthly instance generation**: full upfront generation. At `createCommitmentAction` time, generate every month's `CommitmentPayment` row for the entire `[startDate, endDate]` range in one transaction. This matches the schema's existing design comment ("one row pre-generated per active month in [startDate, endDate] ... satisfies the PRD's overdue edge-case rule without a background job") and needs no cron/background job ever, at the cost of a multi-year commitment creating more rows upfront (e.g. ~60 rows for a 5-year phone plan) — trivial for Postgres at single-user scale.
3. **Pay UX**: a plain button, no confirmation Drawer — matching the existing `ArchiveButton`/`RestoreButton` pattern in `components/boxes/box-detail-client.tsx`. There are no fields to collect (amount, box, and due date are already fixed on the `CommitmentPayment` row; `paymentDate` is simply "now"), so a Drawer would add ceremony with nothing to fill in.

## A. Data layer — `lib/commitments/actions.ts`

Follows the established conventions exactly: every action re-derives `userId` via the shared `requireUserId()` (`lib/auth/require-user-id.ts`), returns the shared `ActionFormState` (`lib/auth/action-form-state.ts`), uses `Prisma.Decimal` for all amount arithmetic, and calls `revalidateFinancialViews` after a successful mutation.

### A.1 `createCommitmentAction(prevState, formData)`

Fields, per PRD §15:
- `name` (string, required)
- `monthlyAmount` (decimal string, required, > 0)
- `financialBoxId` (required; box must be scoped `{id, userId, status: "ACTIVE"}` — archived boxes excluded from the picker, same as every other box-picker in the app)
- `startDate`, `endDate` (dates, required; reject if `startDate > endDate`)
- `dueDay` (integer 1-28, required — capped at 28 so a due day is always valid in every calendar month, avoiding a Feb-30-style edge case)
- `description` (optional)

Validation, then inside one `prisma.$transaction`:
1. Re-verify the box: `tx.financialBox.findFirst({ where: { id: financialBoxId, userId, status: "ACTIVE" } })` — reject with a friendly error if not found/archived/cross-user.
2. Create the `Commitment` row.
3. Walk every calendar month from the month containing `startDate` through the month containing `endDate`. For each month, compute `dueDate` = that month's `dueDay`-th day, and create one `CommitmentPayment` row **only if that `dueDate` falls within `[startDate, endDate]` inclusive** — this handles the edge case where `startDate`'s day-of-month is after `dueDay` (e.g. a commitment starting 2026-01-15 with `dueDay: 1` skips a Jan-01 due date that falls before the commitment even started, generating its first row for Feb-01 instead) and symmetrically excludes a final month's due date that would fall after `endDate`. Each generated row: `commitmentId`, `financialBoxId` (copied from the commitment — Rule 6 fixes payments to the commitment's own box, so this is a denormalized snapshot, never independently chosen), `amount: monthlyAmount`, `dueDate`, `paymentDate: null`, `status: "PENDING"`.

No balance change at creation — a commitment only schedules future obligations. If `startDate` is in the past, past months still generate as `PENDING` and will immediately render as "Overdue" once derived (there is no "mark past months as already paid" field in the PRD's create-commitment flow, so this is the correct, literal behavior, not a defect).

Call `revalidateFinancialViews([financialBoxId])` on success (this needs `/commitments` added to that helper's path list — a one-line addition, see section D).

### A.2 `payCommitmentAction(commitmentPaymentId, prevState, formData)`

Bound to a specific `CommitmentPayment` id (same binding pattern as `ArchiveButton`/`RestoreButton` — `payCommitmentAction.bind(null, paymentId)`). No form fields.

Inside one `prisma.$transaction`:
1. Re-fetch the payment scoped by ownership: `tx.commitmentPayment.findFirst({ where: { id: commitmentPaymentId, commitment: { userId } }, include: { commitment: true } })` — reject if not found (covers cross-user access).
2. Reject if `payment.status !== "PENDING"` — an idempotency guard against a double-click or a stale page re-submitting an already-paid row.
3. Atomic conditional update — the same pattern from Phase 3's `createExpenseAction`/`recordManualAdjustmentAction` fixes, applied here from the start rather than discovered via a race after the fact:
   ```ts
   const result = await tx.financialBox.updateMany({
     where: {
       id: payment.financialBoxId,
       userId,
       status: "ACTIVE",
       currentBalance: { gte: payment.amount },
     },
     data: {
       currentBalance: { decrement: payment.amount },
       totalExpenses: { increment: payment.amount },
     },
   });
   if (result.count === 0) {
     throw new Error("This box doesn't have enough balance for this commitment payment");
   }
   ```
   `totalExpenses` is incremented (not left untouched) — confirmed from Phase 0's own seed script, whose `debit()` helper already treats commitment payments as incrementing a box's `totalExpenses`. That field means "money spent," not literally "rows in the `Expense` table," and a box archived since the commitment was created correctly blocks payment (matching `createExpenseAction`'s exact archived-box rejection).
4. Update the payment: `status: "PAID"`, `paymentDate: new Date()`.
5. Create one `FinancialTransaction`: `transactionType: "COMMITMENT_PAYMENT"`, `direction: "OUT"`, positive `amount`, `referenceType: "CommitmentPayment"`, `referenceId: payment.id`, `transactionDate: new Date()`.

Call `revalidateFinancialViews([payment.financialBoxId])` on success.

### A.3 Overdue derivation — never stored

A `CommitmentPayment` renders as "Overdue" whenever `status === "PENDING" && dueDate < today`, computed at read time in the page/component — exactly as the schema's existing comment commits to, and matching the PRD's edge-case rule verbatim (§28: "A Pending commitment automatically becomes Overdue when Current Date > Due Date AND Status = Pending"). No stored/cron-flipped status column, no background job.

### A.4 No edit, no delete — explicitly out of scope

The PRD's Commitment section (§14-17) describes only create and pay; unlike Financial Boxes (which has an explicit §8.2 "Edit Financial Box"), there is no edit section for Commitments, and the mock's Commitments screen has no edit/delete affordance — only "Create commitment" and a per-row "Pay" button. Scoping this out for MVP is a literal reading of the PRD, not a shortcut.

## B. Screen (`/commitments`)

Layout matches the mock's actual markup (read directly from `Finance Boxes.dc.html`), not re-derived from memory:

- **Header**: title + subtitle + "Create commitment" button.
- **4-stat grid** (no existing precedent for a list-level stats grid to copy — proposed and approved as part of this design):
  1. **Active commitments** — count of commitments where today falls within `[startDate, endDate]`.
  2. **Due this month** — sum of `amount` for all `CommitmentPayment` rows whose `dueDate` falls in the current calendar month, regardless of status.
  3. **Paid this month** — sum of `amount` for this month's rows where `status === "PAID"`.
  4. **Overdue** — count and total `amount` of `PENDING` rows past due.
  All four computed client-side from one server-fetched dataset (`useMemo`), no extra queries — same shape as Phase 3's category-sidebar totals.
- **2-tab subnav**: "This month & upcoming" = every non-`PAID` row (`PENDING`, including overdue), sorted by `dueDate` ascending. "Payment history" = every `PAID` row, sorted by `paymentDate` descending. Both are client-side filters over one fetch (matching Income/Expenses' established "fetch once, filter client-side" pattern), bounded with `take: 500` server-side so this doesn't repeat Phase 3's unbounded-fetch finding (F6-2) at a module where payment rows accumulate monthly per commitment.
- **Table columns** (from the mock): Commitment name + period subtext (e.g. its due-day/date-range), Financial box name, Due date (via `formatDate`, never a raw `toLocaleDateString`), Amount, Status text (Paid muted / Pending body / Overdue bold red, per the mock's exact styling), and a "Pay" button shown only for non-`PAID` rows.
- **"Create commitment" Drawer**: the A.1 fields, `ErrorBanner` for rejections, `useActionSuccess` to close and refresh — same shape as every other create-Drawer in the app (`BoxFormDrawer`, `IncomeTypeFormDrawer`, `ExpenseCategoryDrawer`).
- **Empty state**: following Phase 3's fix-round convention (F1-1) rather than repeating its gap — distinguish "no commitments at all" (message + "Create commitment" CTA) from "no rows in this tab" (e.g. a user with only paid history viewing "This month & upcoming" — message only, no CTA, since the fix is a different tab, not creating a new commitment).

## C. Consumers already built, unchanged by this phase

- **Dashboard** ("Upcoming commitments") already queries `CommitmentPayment` directly (Phase 1) — will start showing rows created by this phase's `createCommitmentAction` with no further work.
- **Box detail** ("Commitments on this box" sidebar) already queries `Commitment` directly (Phase 1) — same.

## D. `lib/revalidate.ts` — one-line addition

Add `revalidatePath("/commitments")` alongside the existing paths in `revalidateFinancialViews`, so a commitment payment made from another entry point (there isn't one today, but this keeps the helper's guarantee — "every financial mutation revalidates every view that could show stale data" — intact rather than accumulating another Task-8-style gap).

## Out of scope for Phase 4

Debts (Phase 5), Transaction History + Settings (Phase 6). Editing or deleting a commitment (§A.4). Per-payment box overrides — Rule 6 fixes every payment to the commitment's own box, snapshotted at generation time. Any cron/background job — the full-upfront-generation decision exists specifically to avoid needing one.
