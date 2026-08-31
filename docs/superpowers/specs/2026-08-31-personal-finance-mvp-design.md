# Personal Finance MVP — Design Spec

Status: approved by user 2026-08-31, ready for implementation planning.

## Sources

- PRD: Claude Design project `6220a249-3ad1-456a-b846-22d44ad22f28`, file `uploads/Product Requirements Document (PRD).md` ("Personal Finance Management System – MVP").
- Design mock: same project, `Finance Boxes.dc.html` — a single interactive Claude Design canvas prototype (not a static image) with real client-side mock business logic (allocation validation, debt/commitment status derivation, live distribution preview).
- Bound design system: `_ds/walid-01-design-system-f4c265d8-c59e-4114-9c83-9ab6dea69650/` — reverse-engineered from an unrelated barbershop POS/scheduling app. Its scheduling/commerce components (AppointmentCard, ProductTile, BlockCard, StaffColumnHeader, LineItem, PriceRow, AppointmentSummaryCard, Stepper, LocationPill) are **not used** anywhere in the finance mock and are out of scope. Only its design tokens (color/type/spacing/radii/elevation/motion) and a handful of components (Button, IconButton, Icon, TabNav, Select, SearchInput, Avatar) are relevant.

## Scope confirmation

The design mock covers **all 8 PRD navigation areas** plus a sign-in screen: Dashboard, Financial Boxes (list + detail), Income (types + allocation rules combined), Expenses, Commitments, Debts (list + detail), Financial History, Settings, plus a global Drawer (used for every create/edit/pay form) and a toast notification. This is broader than the file's name ("Finance Boxes.dc.html") suggests — confirmed via full read of the canvas file.

Gaps between the design mock and the PRD (resolved with the user, see "Decisions" below):
- Sign-in screen has no real credential check (any input logs in) — PRD wants real auth.
- No empty states (0 boxes/transactions/debts).
- No loading/error states for async operations (mock is synchronous client-side state).
- No responsive/mobile breakpoints — fixed desktop layout (grid columns, 460px drawer).
- No sign-up screen, despite PRD implying account creation exists.
- Settings screen is present but shallow/mostly read-only (account info, static KWD currency display, reference-data counts, read-only business-rules checklist) — acceptable for MVP since PRD doesn't require editable settings beyond auth.

## Decisions (confirmed with user)

1. **Auth**: implement real auth now — Auth.js (NextAuth v5) Credentials provider, bcrypt-hashed passwords, JWT session strategy (no separate NextAuth Account/Session tables — keeps the schema matching the PRD's own `Users` entity, which has a `password_hash` column). Route protection via Next.js 16's `proxy.ts` (the renamed `middleware.ts`), redirecting unauthenticated requests to `/sign-in`. A minimal sign-up screen is added even though the design mock only shows sign-in.
2. **Database**: Prisma ORM + local Postgres via docker-compose for dev.
3. **Build order**: foundation phase, then one phase per module, each independently reviewable (see "Phases" below).
4. **Design gaps**: fill empty/loading/error states myself in the same visual language; desktop-only, no responsive breakpoints.

## Tech stack

- Next.js 16 (App Router, already scaffolded), React 19.2, TypeScript, Tailwind v4.
- **Next.js 16 specifics that apply here** (read from `node_modules/next/dist/docs/`, not from training data): route protection file is `proxy.ts` exporting `proxy()`, not `middleware.ts`/`middleware()`; `params`/`searchParams`/`cookies()`/`headers()` are async everywhere; Server Actions ("Server Functions") use `revalidatePath` for simple single-route invalidation (used throughout — no need for `revalidateTag`/`updateTag`'s cache-profile complexity given this app has no ISR/ppr caching needs).
- Prisma ORM, Postgres (docker-compose for local dev).
- Auth.js v5, `bcrypt` for password hashing.
- `lucide-react` for icons (the DS bundle's icon set is Lucide already).
- No external UI kit — bespoke components styled to match the mock exactly.

## Data model (Prisma)

Mirrors PRD §26 entities closely. All money fields `Decimal(14,3)` (KWD's 3-decimal-fils convention — matches the mock's `decimals=3` formatting default). Percentages `Decimal(5,2)`. Nothing is ever hard-deleted from ledger/history tables (PRD Rule 8).

```
User
  id, name, email (unique), passwordHash, createdAt, updatedAt

FinancialBox
  id, userId, name, description?, currentBalance (Decimal, default 0, >= 0 enforced in app layer),
  totalIncome (Decimal, running counter), totalExpenses (Decimal, running counter),
  status (ACTIVE | ARCHIVED), createdAt, updatedAt

IncomeType
  id, userId, name, description?, createdAt, updatedAt
  // "isActive"/usability is derived: an IncomeType is usable only if its rules sum to exactly 100%

IncomeAllocationRule
  id, incomeTypeId, financialBoxId, percentage (Decimal 5,2), createdAt, updatedAt
  // unique (incomeTypeId, financialBoxId); sum per incomeTypeId validated at write time in the action, not a DB constraint

IncomeTransaction
  id, userId, incomeTypeId, amount (Decimal), date, description?, createdAt

IncomeAllocation
  id, incomeTransactionId, financialBoxId, percentage (Decimal, snapshot at time of transaction), amount (Decimal), createdAt
  // percentage is snapshotted here (not re-read from IncomeAllocationRule) so later rule edits never change past transactions (PRD Rule 9)

ExpenseCategory
  id, userId, name, createdAt

Expense
  id, userId, financialBoxId, categoryId, amount (Decimal), date, description?, createdAt

Commitment
  id, userId, financialBoxId, name, monthlyAmount (Decimal), startDate, endDate, dueDay (int 1-28), description?, createdAt, updatedAt
  // no separate "status" column on Commitment itself — status lives per-instance on CommitmentPayment

CommitmentPayment
  id, commitmentId, financialBoxId, amount (Decimal), dueDate, paymentDate?, status (PENDING | PAID), createdAt
  // one row pre-generated per active month in [startDate, endDate]; "Overdue" is derived at read time
  // (status == PENDING && dueDate < today), never a stored/cron-flipped value — satisfies the PRD's
  // overdue edge-case rule without a background job

Debt
  id, userId, name, direction (I_OWE | OWED_TO_ME), personName, originalAmount (Decimal),
  remainingAmount (Decimal), installmentAmount (Decimal)?, startDate, dueDate?, description?, createdAt, updatedAt
  // status (Active/Partially Paid/Fully Paid/Overdue) is derived from remainingAmount + dueDate, not stored

DebtPayment
  id, debtId, financialBoxId, amount (Decimal), paymentDate, description?, createdAt

FinancialTransaction
  id, userId, financialBoxId, transactionType (INCOME_ALLOCATION | EXPENSE | COMMITMENT_PAYMENT | DEBT_PAYMENT | MANUAL_ADJUSTMENT),
  amount (Decimal), direction (IN | OUT), referenceType, referenceId, description?, transactionDate, createdAt
  // append-only ledger; single source for the Financial History screen; created inside the same
  // prisma.$transaction as every mutation above
```

## Business-rule enforcement

Each mutating Server Action wraps its work in a single `prisma.$transaction`, re-derives the user from the session (never trusts client-supplied ownership), and validates before writing:

- **Income**: reject if the IncomeType's active rules don't sum to exactly 100.00%. On success: create `IncomeTransaction`, one `IncomeAllocation` row per box (snapshotting percentage), and bump each box's `currentBalance`/`totalIncome`, plus one `FinancialTransaction` per affected box.
- **Expenses / commitment payments / debt payments**: re-check the box's `currentBalance` server-side immediately before deducting (the drawer's live preview is UI-only, never trusted); reject with a clear error message if insufficient. Boxes can never go negative (Rule 4).
- **Allocation rule edits**: only ever change `IncomeAllocationRule` rows; never touch past `IncomeAllocation` snapshots (Rule 9).
- **Archiving a box**: sets `status = ARCHIVED`; archived boxes are excluded from box pickers in new income-rule/expense/commitment forms but keep full history and remain readable.
- **Manual adjustment**: a `FinancialTransaction` with type `MANUAL_ADJUSTMENT` that directly adjusts a box's balance; still can't push it negative.

## Design-system port

Port these DS token files into a Tailwind v4 `@theme` block, so utilities map 1:1 to the mock's variables:

- **Colors** (`colors.css`): 17-step gray ramp (`gray-0` `#FFFFFF` → `gray-950` `#0D0D0D`), `black` `#111111`; blue accent (`blue-50` `#EFF5FE` … `blue-600` `#1668E3` primary … `blue-700` `#0F51B4`); status colors `green-50/#EDF7F0` `green-600/#1E8E4E`, `amber-50/#FDF5E6` `amber-600/#B37400`, `red-50/#FDEFEF` `red-600/#C4342B`. Semantic aliases: `text-strong`=black, `text-body`=gray-900, `text-secondary`=gray-600, `text-muted`=gray-500, `text-link`=blue-600; `surface-page`=gray-150(`#EBEBEB`), `surface-app`=gray-75(`#F5F5F5`), `surface-card`=gray-0, `surface-sunken`=gray-75, `surface-inverse`=black; `border-subtle`=gray-200(`#E5E5E5`), `border-default`=gray-250(`#DEDEDE`).
- **Typography** (`typography.css`): font `"Plus Jakarta Sans", Helvetica Neue, Helvetica, Arial, sans-serif` (Google Fonts import), mono `"JetBrains Mono"`. Weights 300–800. Scale: display 34px/1.12, heading 22px/1.25, title 20px/1.25, nav 19px/1.2, body-lg 16px/1.4, body 15px/1.45, sm 14px/1.4, label 12px uppercase (+0.09em tracking). One-off larger sizes used directly in the mock (44px/800 dashboard total balance, 26px/800 debt-remaining/card totals) are kept as-is (not forced into the token scale).
- **Spacing** (`spacing.css`): 4px-based scale, `space-1..20` = 2/4/6/8/10/12/14/16/20/24/28/32/40/48/64px. Component paddings: card `14px 16px`, tile `16px`, drawer panel `28px 32px`, input `12px 16px`, button `14px 20px`. Leftover barbershop-specific tokens (`--schedule-gutter`, `--schedule-row`, `--panel-width`, `--column-min`) are **not ported** — unused here. The drawer in the mock is `460px` wide via an inline style, not the DS's `--drawer-width` (420px) token — port the drawer at 460px to match the actual mock, not the DS default.
- **Radii** (`radii.css`): xs 4, sm 6, md 8 (avatars/thumbnails), lg 10 (inputs/rows), xl 12 (cards/buttons), 2xl 16 (search/select), 3xl 20 (app shell), full 999px (pills/badges).
- **Elevation** (`elevation.css`): shadow-xs/sm/card/raised (`0 6px 18px rgba(17,17,17,.08)`)/panel (`0 8px 40px rgba(17,17,17,.10)`)/shell (`0 24px 80px rgba(17,17,17,.10)`)/focus (`0 0 0 3px rgba(22,104,227,.18)`). Convention: a card gets a hairline border OR a shadow, never both, except for selected/active states.
- **Motion** (`motion.css`): ease-standard/out/in-out cubic-beziers; durations instant 80ms, fast 140ms, normal 220ms, slow 320ms, drawer 380ms (`cubic-bezier(.16,1,.3,1)`, matching the mock's `dcDrawerIn` keyframe). Toast: 220ms fade/slide-up, 2.6s auto-dismiss.
- **Base** (`base.css`): global reset, `:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }`.

Formatting conventions (already used consistently in the mock, must be preserved): sentence case everywhere, no emoji, ALL-CAPS only for group/section labels, `font-variant-numeric: tabular-nums` on all money/date figures. Currency: `1,000.000 KWD` (3 decimals, real minus glyph `−` not hyphen for negatives), centralized in one `lib/money.ts` helper (`formatAmount`, `formatSigned`). Dates: `"Aug 30, 2026"` full / `"Aug 30"` short, via a small manual formatter (matches the mock; `Intl.DateTimeFormat` is an acceptable equivalent as long as output format matches exactly).

## Components to build (bespoke, not literal DS ports)

Button (primary/secondary/ghost/link variants; default/sm/lg sizes; fullWidth), IconButton, Icon (via `lucide-react`, matching icon names already in the DS asset folder: arrow-left, bell, calendar, check, chevron-down/left/right, circle-dollar-sign, clock, credit-card, ellipsis, file-text, map-pin, menu, minus, package, pencil, plus, receipt, refresh-cw, scissors, search, settings, timer, trash-2, user-plus, users, x), TabNav, Select, SearchInput, Avatar (initials fallback), Card, Drawer (right-anchored slide-over, 460px, reused for every create/edit/pay form across all modules), Toast (bottom-left, inverse pill, global).

## App shell

`100vh` body with `20px` padding around a single white rounded panel (`radius 20px`, shadow-panel). Sticky header (`16px 28px 0`, bottom hairline): 38px black rounded-12px logo square + "boxes" wordmark → flex-1 `TabNav` (Dashboard/Boxes/Income/Expenses/Commitments/Debts/History/Settings) → right cluster: "Total balance" label+value, divider, bell IconButton, Avatar. Content area `flex:1; overflow:auto; padding:26px 28px 40px`.

## Screens (one route each under the authenticated app shell)

Full per-screen layout detail (grid structure, exact column templates, component composition) was extracted from the design canvas and is authoritative at implementation time by re-reading `Finance Boxes.dc.html` directly (via the `mcp__claude-design__read_file` tool) rather than re-transcribing it here in full. Summary of each screen's composition:

- **Sign in / Sign up**: centered 420px card. Sign in: logo+wordmark, title, subtitle, email/password inputs, full-width primary button. Sign up adds a name field and links back to sign-in (new, not in the mock).
- **Dashboard**: total-balance hero row + Add expense/Add income buttons; 4-stat grid; allocated-vs-spent bar chart + balance-by-box breakdown; financial-boxes card grid; recent income/recent expenses two-column lists; upcoming commitments + debt overview two-column row.
- **Boxes — list**: header + Create box button; table (Box/Balance/Allocated in/Spent out/Created); separate demoted "Archived" section with Restore action.
- **Box — detail**: back button; Edit/Manual adjustment/Archive/Add expense actions; 4-stat grid; transaction-history table + sidebar (fed-by income types, linked commitments).
- **Income**: header + New income type / Add income buttons; left list of income-type cards (status badge: "Active · N boxes" or red "Rules incomplete"); right = allocation-rules editor (per-box % inputs, live total validation, sample-amount preview) + that type's transaction table.
- **Expenses**: header + Add expense; filter row (search + box + category selects); table with footer total; categories sidebar.
- **Commitments**: header + Create commitment; 4-stat grid; 2-tab subnav (This month & upcoming / Payment history); table with status text (Paid muted / Pending body / Overdue bold red) + conditional Pay button.
- **Debts — list**: header + Add debt; 3-stat grid; 2-tab subnav (I owe / Owed to me); card grid (name/person, status badge, remaining amount, progress bar, paid/due footer).
- **Debt — detail**: back button; Record payment action; 4-stat grid; payment-history table.
- **History**: filter row (box/type/income-type/category selects + date range + Clear); table with footer count + net total.
- **Settings**: account card (avatar/name/email/sign-out); currency card (static KWD); reference-data counts card; read-only business-rules checklist card.
- **Drawer** (global overlay, reused everywhere): title/sub/close header; scrollable field list; conditional live-distribution preview (income drawer only); conditional red error banner; Cancel + dynamic-label primary submit footer.
- **Toast** (global overlay): bottom-left success/error confirmation.

## Empty / loading / error states (new — not in the design mock)

Design once, reuse everywhere: an empty-state pattern (icon + one-line message + primary CTA, e.g. "No boxes yet — Create your first box") for every list/table screen at zero records; a loading skeleton matching each screen's card/table shape for the initial data fetch; inline red error banners (reusing the drawer's existing error-banner style: `bg-red-50`, `text-red-600`) for Server Action failures.

## Phases (each gets its own implementation plan via writing-plans, reviewed independently)

0. **Foundation** — Prisma schema/migrations/seed (mirroring the mock's seed data: user "Noura Al-Sabah", 6 boxes incl. one archived, 4 income types with rules, 5 income transactions, 8 expenses, 4 commitments, 4 debts), docker-compose Postgres, Auth.js sign-in/sign-up + `proxy.ts` route protection, Tailwind token theme, core UI primitives, app shell.
1. **Dashboard + Financial Boxes** — list, detail, create/edit/archive, manual adjustment.
2. **Income** — types, allocation-rule editor with live 100% validation, add income + distribution.
3. **Expenses** — categories, add expense with balance validation.
4. **Commitments** — create, monthly instance generation, pay, status derivation.
5. **Debts** — create, record payment, status derivation.
6. **Transaction History + Settings**.

## Out of scope (per PRD §5, unchanged)

Bank/credit-card integrations, investment/crypto tracking, multi-currency, AI recommendations, shared/family accounts, automatic bill payments, mobile apps, forecasting.
