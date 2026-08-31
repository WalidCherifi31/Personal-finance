# Phase 1: Dashboard + Financial Boxes — Design Spec

Status: approved by user 2026-08-31, ready for implementation planning.

## Relationship to the master spec

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` ("the master spec"), which remains the binding authority for the overall architecture, data model, design tokens, and per-screen layout detail. This document covers only what's new or changed for Phase 1: closing three gaps the Phase 0 final review deferred here, the two new primitives this phase needs, the seed script, and the Box module's business logic. Screen layouts (Dashboard, Boxes list, Box detail) are as described in the master spec's "Screens" section — not re-derived here; implementers read both documents.

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phase 0 — this spec, a detailed plan, subagent-driven execution with task-level and final review.
2. **Opening tasks**: fix all three Phase 0-deferred gaps (token completion, `className` merge convention, signed money formatting) as this phase's first tasks, before any screen work.
3. **Charting**: custom SVG/CSS for the Dashboard's bar chart and progress-bar breakdown — no charting library. Matches the design mock (itself hand-built, not a charting library) and avoids a dependency for two simple visualizations.
4. **Seed scope**: the full mock dataset (all entities across all future phases), not just boxes — makes Dashboard and Box-detail's cross-module sections (fed-by income types, linked commitments) meaningful now, even though Income/Expenses/Commitments/Debts don't have their own screens until later phases.

## A. Opening tasks — closing Phase 0's deferred gaps

### A.1 Complete the design-token theme

`app/globals.css`'s `@theme` block currently has Colors, Radii, and Shadows only. Add, from the master spec's "Design-system port" section:

- **Spacing** (`--space-1` through `--space-20` = 2/4/6/8/10/12/14/16/20/24/28/32/40/48/64px).
- **Typography scale**: display (34px/1.12, weight 800, tracking -0.02em), heading (22px/1.25), title (20px/1.25), nav (19px/1.2), body-lg (16px/1.4), body (15px/1.45, already the `body` default), sm (14px/1.4), label (12px, uppercase, weight 600, tracking **+0.09em** — every current label in the codebase uses Tailwind's default `tracking-wide` of 0.025em, which is visibly wrong per the master spec and must be corrected at every call site as part of this task, not just added as an unused token).
- **Motion**: durations (instant 80ms, fast 140ms, normal 220ms, slow 320ms, drawer 380ms) and the `ease-standard`/`ease-out`/`ease-in-out` cubic-beziers, plus a `--transition-hover` composite (background/border/shadow, fast + ease-in-out) — needed immediately by this phase's Drawer (380ms slide-in) and hover states on Box cards/rows.

This is purely additive to `@theme` plus fixing the three existing label-tracking call sites (`app-header.tsx`, `sign-in/page.tsx`, `sign-up/page.tsx`) to use the new label token instead of `tracking-wide`.

### A.2 `className` merge convention

Add `tailwind-merge` as a dependency. Update `Button`, `Card`, and `IconButton` (the three Phase 0 primitives that accept `className`) to merge via `twMerge([...classes].join(" "))` instead of a bare string join, so a caller's override class actually wins regardless of Tailwind's internal stylesheet-emission order. Add a regression test to each primitive's existing test file asserting a conflicting override class (e.g. `Card` with `shadow-card` overriding the base `shadow-panel`) actually takes effect — computed by checking which class the merged string ends with for that utility group, since `tailwind-merge` resolves conflicts by keeping the last one. Every new primitive this phase adds (`Drawer`, `Toast`) uses the same merge pattern from the start.

### A.3 Signed currency formatting

`lib/money.ts`'s `formatAmount` always shows the absolute value; `formatSigned` shows the sign but never the `KWD` suffix. Add a `signed?: boolean` option to `formatAmount`:

```typescript
export function formatAmount(
  value: number | string,
  options: { decimals?: number; signed?: boolean } = {},
): string {
  const decimals = options.decimals ?? 3;
  const numeric = toNumber(value);
  const magnitude = Math.abs(numeric).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (!options.signed) return `${magnitude} KWD`;
  const sign = numeric < 0 ? MINUS_SIGN : "+";
  return `${sign}${magnitude} KWD`;
}
```

`formatSigned` (no suffix, used in compact recent-activity rows per the master spec) is unchanged. Add test cases for `formatAmount(-42.5, { signed: true })` → `"−42.500 KWD"` and `formatAmount(400, { signed: true })` → `"+400.000 KWD"`.

## B. New primitives

### B.1 Drawer

Right-anchored slide-over, `460px` wide (matches the actual design mock, not the design system's unused `--drawer-width` token of 420px — already noted as a discrepancy in the master spec), `380ms` `cubic-bezier(.16,1,.3,1)` slide-in animation using the new motion tokens from A.1. Structure: header (title + subtitle + close `IconButton`, bottom hairline), scrollable body (`children`), footer (Cancel `Button` + full-width primary submit `Button` with a caller-supplied label). Controlled via an `open: boolean` + `onClose: () => void` prop pair — no internal open state, so the page/action that triggers it owns the state. Used by every create/edit/pay form across this phase and all future phases.

### B.2 Toast

Bottom-left, inverse (black) pill, `220ms` fade/slide-up, auto-dismisses after `2.6s`. A minimal global implementation: a `ToastProvider` (React Context) wrapping the `(app)` layout, exposing a `useToast()` hook returning a `show(message: string) => void` function. One toast visible at a time (a new `show()` call replaces the current one) — matches the mock's behavior, no queueing needed for this MVP.

## C. Seed script

Replace `prisma/seed.ts`'s Phase 0 stub with a real seed matching the master spec's "Data/content shown" section exactly: user "Noura Al-Sabah" (noura@example.com, a real bcrypt-hashed password — document the plaintext in a code comment for local dev login), `TODAY = '2026-08-30'` as the reference date baked into relative due-dates, 6 financial boxes (Daily Expenses, Savings, Commitments, Charity, Emergency Fund, Travel — the last archived), 4 income types (Salary 1600 KWD/mo, Freelance Income, Gift, Business Income) each with allocation rules summing to exactly 100%, 5 income transactions with their per-box `IncomeAllocation` rows (percentage snapshotted at creation time, per PRD Rule 9), 8 expenses across the 9 standard categories, 4 commitments (Rent 250, Internet 25, Phone bill 12, Car insurance 30) each with generated `CommitmentPayment` rows for every month in their active range with a `PAID`/`PENDING` status derived from the mock's per-month paid arrays, 4 debts (2 "I owe", 2 "Owed to me") with payment histories, and one `FinancialTransaction` ledger row for every income allocation, expense, commitment payment, and debt payment above — this is the append-only ledger's only current writer until Phase 2+ add the real mutating Server Actions. The script must be idempotent-safe to re-run during development (wipe-and-reseed via `resetDb`-style truncation is acceptable for a dev seed; this is not a production migration).

## D. Financial Box business logic (Server Actions)

`lib/boxes/actions.ts`, one Server Action per mutation, each re-deriving the user from `auth()` and scoping every Prisma call by that `userId` — never trusting a client-supplied box id's ownership without a `where: { id, userId }` check:

- `createBox(name, description?)` — creates an `ACTIVE` box with zero balances.
- `updateBox(boxId, name, description?)` — name/description only; never touches balance fields. Rejects if the box isn't found under this user's ownership.
- `archiveBox(boxId)` — sets `status: ARCHIVED`. No balance/history changes (PRD §8.3 — preserves everything).
- `restoreBox(boxId)` — sets `status: ACTIVE` again (the mock's "Restore" action on archived rows; not explicit in the PRD text but present in the design and a natural inverse of archive).
- `recordManualAdjustment(boxId, amount, description?)` — `amount` is signed (positive = credit, negative = debit). Inside a single `prisma.$transaction`: re-reads the box's current balance, rejects if `currentBalance + amount < 0` (PRD Rule 4), then updates `currentBalance` and inserts one `FinancialTransaction` row (`transactionType: MANUAL_ADJUSTMENT`, `direction` derived from the sign of `amount`).

Every action calls `revalidatePath("/boxes")` (and `/boxes/[id]` where applicable, plus `/dashboard` since the header's total-balance figure and the dashboard's box grid both depend on box balances) on success.

## E. Screens

Layout, component composition, and exact data displayed are specified in the master spec's "Screens" section (Dashboard, Boxes — list, Box — detail) and are authoritative here without repetition. Notes specific to this phase's implementation:

- The Dashboard's "Allocated vs. spent" bar chart and "Balance by box" breakdown are custom components (`components/dashboard/allocation-chart.tsx`, `components/dashboard/box-balance-breakdown.tsx`) built with plain divs/SVG sized by inline styles derived from the underlying data — no charting library (Decision 3).
- Box detail's "Fed by income types" and "Commitments on this box" sidebar sections query `IncomeAllocationRule` and `Commitment` respectively, scoped to the box — these tables now have real seeded data (Decision 4) even though their own CRUD screens don't exist until Phases 2 and 4.
- The empty-state pattern (icon + one-line message + primary CTA) from the master spec's "Empty / loading / error states" section is built as a small reusable component (`components/ui/empty-state.tsx`) here, first exercised by the Boxes list when filtered/emptied, even though the seeded dev database won't normally show it.

## Out of scope for Phase 1

Income, Expenses, Commitments, Debts, Transaction History, and Settings screens/business-logic (Phases 2-6, per the master spec's phase breakdown) — this phase only reads their seeded data for Dashboard/Box-detail display, never writes to them.
