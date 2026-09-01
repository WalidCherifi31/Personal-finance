# Phase 6: Transaction History + Settings — Design Spec

Status: approved by user 2026-09-01, ready for implementation planning.

## Relationship to prior documents

This is an addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (the master spec, authoritative for both screens' layout) and the PRD's §23 (Transaction History, §23.1 Transaction Filters) and §27 (Critical Business Rules, rendered read-only in Settings). Unlike every prior phase, this one adds **no new Server Actions and no new writes** — both screens are read-only aggregations over data every prior phase (0-5) already produces. This is the final phase in the master spec's phase breakdown; after this, the MVP's full navigation surface (Dashboard, Boxes, Income, Expenses, Commitments, Debts, History, Settings) is built.

Settings' account card (avatar, name, email, "Sign out") was already built in Phase 0 (`app/(app)/settings/page.tsx`) — this phase adds the three remaining cards the master spec's mock shows and removes the placeholder paragraph that currently says "Currency, reference data, and business rules settings arrive in Phase 6."

## Decisions (confirmed with user)

1. **Process**: same full ceremony as Phases 0-5.
2. **History's fetch bound**: a bounded fetch (most recent 500 transactions, matching Commitments' Phase 4 precedent) with all filtering — box, type, income type, category, date range — done client-side over that one fetch. This matches every other module's established "fetch once, filter client-side" convention. A 500-row cap is generous for a single-user personal-finance app; explicitly not attempting per-filter server-side pagination.
3. **Shared transaction-type labels**: `TRANSACTION_TYPE_LABELS` (currently a local `const` inline in `app/(app)/boxes/[boxId]/page.tsx`) is extracted to a new shared module, `lib/transaction-labels.ts`, and both Box detail and History import it. These are user-facing copy strings, not computed logic — unlike Phase 5's deliberately-duplicated `debtStatus` helper, wording meant to stay identical across two screens belongs in one place.

## A. Transaction History (`/history`)

### A.1 The reference-resolution problem

`FinancialTransaction` (schema, unchanged by this phase) has direct fields for `financialBoxId`, `transactionType`, `direction`, `amount`, `description`, `transactionDate` — but **no** `incomeTypeId` or `categoryId`. Two of PRD §23.1's five filter dimensions ("Income Type", "Expense Category") require resolving the row's polymorphic `referenceType`/`referenceId`:

- `transactionType: "INCOME_ALLOCATION"` rows have `referenceType: "IncomeTransaction"`, `referenceId` = an `IncomeTransaction.id` (confirmed directly from `lib/income/actions.ts`'s `recordIncomeTransactionAction` — this is the authoritative precedent, not a guess). That `IncomeTransaction` has an `incomeTypeId`.
- `transactionType: "EXPENSE"` rows have `referenceType: "Expense"`, `referenceId` = an `Expense.id` (confirmed from `lib/expenses/actions.ts`). That `Expense` has a `categoryId`.
- Every other `transactionType` (`COMMITMENT_PAYMENT`, `DEBT_PAYMENT`, `MANUAL_ADJUSTMENT`) has no income type or category — those two filter fields simply don't apply to those rows.

No schema change is needed. The page resolves this with two small, `select`-only lookup queries (not full row fetches) alongside the main transaction fetch:
- `prisma.incomeTransaction.findMany({ where: { userId }, select: { id: true, incomeTypeId: true, incomeType: { select: { name: true } } } })` → a `Map<incomeTransactionId, {incomeTypeId, incomeTypeName}>`.
- `prisma.expense.findMany({ where: { userId }, select: { id: true, categoryId: true, category: { select: { name: true } } } })` → a `Map<expenseId, {categoryId, categoryName}>`.

These two lookups are NOT bounded by the same `take: 500` as the main transaction fetch — they're cheap id-to-name maps over tables already fetched unbounded elsewhere in the app (Expenses' own list page, for one), so bounding them separately would only risk a lookup miss for an in-window transaction referencing an out-of-window source row, for no real cost savings.

Each fetched `FinancialTransaction` row is enriched server-side before being handed to the client: `incomeTypeId`/`incomeTypeName` populated by looking up `referenceId` in the first map (only when `transactionType === "INCOME_ALLOCATION"`), `categoryId`/`categoryName` populated the same way from the second map (only when `transactionType === "EXPENSE"`), both `null` otherwise.

### A.2 Screen

Layout matches the mock's actual markup (read directly from `Finance Boxes.dc.html`):

- Header: "Financial history" title + subtitle ("Every allocation, expense, commitment payment, debt payment and adjustment.").
- Filter row: Box `Select`, Type `Select` (the 5 `FinancialTransactionType` values via `TRANSACTION_TYPE_LABELS`), Income Type `Select`, Category `Select`, a from/to date-range pair (`<input type="date">`), and a "Clear" button (ghost variant) resetting every filter to its default.
- Table: Date (via `formatDate`), Type (via `TRANSACTION_TYPE_LABELS`), Box name, Description (em-dash fallback for `null`), Amount (signed, via `formatAmount(..., {signed: true})` — using the row's own `direction` field directly, no direction-inference needed since `direction` is already stored per-row, unlike Debts' client-side sign logic in Phase 5).
- Footer: row count + "Net {total}" (sum of the signed amounts across the currently-filtered set — a plain `Number()` sum, matching the established display-only-arithmetic convention already used by Expenses/Commitments/Debts).
- Empty state: "No transactions match these filters" when the filtered set is empty (true-zero-history is not a realistic first-run case by Phase 6, since a user must have already created at least one box/income/expense to reach this phase's screens meaningfully — no separate true-empty variant needed, unlike every earlier phase's list screen).

## B. Settings (`/settings`)

Building on the existing account card, this phase adds three cards to `app/(app)/settings/page.tsx`, removing the "arrives in Phase 6" placeholder paragraph:

- **Currency card**: fully static — "Kuwaiti Dinar (KWD)" heading + "Single-currency system. Amounts carry 3 decimal places." (matching `lib/money.ts`'s existing `formatAmount` default of 3 decimals — no new constant needed beyond a literal `"3"` in the copy, since the app has exactly one currency and one decimal convention, hardcoded everywhere already).
- **Reference data card**: four `prisma.<model>.count({ where: { userId } })` calls — Financial boxes (all statuses, since this is an audit count not a picker), Income types, Expense categories, Recorded transactions (`FinancialTransaction` count — the true total, not the History screen's 500-row display cap).
- **Business rules card**: a static, read-only checklist — no query, no interactivity — rendering the following 10 sentences (condensed directly from the PRD's §27 Critical Business Rules, one rule per PRD rule number, preserving their substance exactly rather than paraphrasing loosely):
  1. Every income type's allocation rules must total exactly 100%.
  2. Every income transaction automatically distributes its entire amount — no unallocated income is possible.
  3. Every expense must belong to exactly one financial box.
  4. A financial box's balance can never go negative.
  5. An expense can never exceed the available balance of its financial box.
  6. Commitment payments are always deducted from the financial box assigned to that commitment.
  7. Every debt payment must specify which financial box was used.
  8. Historical financial transactions are never deleted.
  9. Editing an income type's allocation rules never changes how past income transactions were already distributed.
  10. All financial calculations use precise decimal arithmetic, never floating-point.

## C. Consumers already built, unchanged by this phase

None — this phase's two screens are themselves the consumers of every prior phase's data; no other screen reads from or depends on History or Settings.

## Out of scope for Phase 6

Any new Server Action (this phase is entirely read-only). Editing account details (name/email/password) — not in the PRD or mock. Currency selection — the PRD's non-goals explicitly exclude multi-currency. Per-filter server-side pagination (Decision 2 above — deferred, a 500-row bound is sufficient for this app's realistic scale).
