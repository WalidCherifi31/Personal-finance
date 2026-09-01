# Phase 6: Transaction History + Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the final two screens of the MVP — `/history` (a filterable, read-only aggregation of every `FinancialTransaction` ever recorded) and the remaining three cards on `/settings` (currency, reference-data counts, business-rules checklist) — closing out the master spec's full navigation surface. This phase adds no new Server Actions and no new writes.

**Architecture:** A shared `lib/transaction-labels.ts` module (extracted from Box detail's existing inline copy) backs both the new History screen and the already-shipped Box detail screen. History resolves its two indirect filter dimensions (Income Type, Expense Category) via small `select`-only lookup maps built from `IncomeTransaction`/`Expense` rows, since `FinancialTransaction` has no direct FK to either. Settings' three new cards are entirely static or simple `count()` queries — no client component needed.

**Tech Stack:** Next.js 16 App Router, Prisma 7 (`@prisma/adapter-pg`), React 19.2, Tailwind v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-09-01-phase6-history-settings-design.md` (addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md`, the master spec).

## Global Constraints

- This phase adds **no new Server Actions** — both screens are read-only.
- Every date renders via `formatDate` (`lib/dates.ts`) — never a raw `toLocaleDateString`. Every money amount renders via `formatAmount` (`lib/money.ts`).
- `TRANSACTION_TYPE_LABELS` lives in exactly one place (`lib/transaction-labels.ts`) — both Box detail and History import it; neither declares its own copy.
- History's transaction fetch is bounded (`take: 500`, most recent first) — every filter (box, type, income type, category, date range) is applied client-side over that one fetch, matching the established "fetch once, filter client-side" convention used by every prior module.
- `FinancialTransaction` has no direct `incomeTypeId`/`categoryId` — resolving those two filter dimensions requires a `referenceType`/`referenceId` lookup through `IncomeTransaction`/`Expense`, confirmed directly from `lib/income/actions.ts` (`referenceType: "IncomeTransaction"`) and `lib/expenses/actions.ts` (`referenceType: "Expense"`).
- A row's signed amount uses its own stored `direction` field directly (`formatAmount(direction === "OUT" ? \`-${amount}\` : amount, {signed: true})`) — unlike Debts' Phase 5 client-side direction-inference, `FinancialTransaction` already stores `direction` per row, so there's nothing to infer.
- Settings' reference-data counts are true totals (`prisma.<model>.count()`, unbounded) — distinct from History's 500-row *display* cap.
- Work happens directly on `main`, no worktree (standing project-wide decision from Phase 0, not re-asked per phase).

---

### Task 1: Extract `TRANSACTION_TYPE_LABELS` to a shared module

**Files:**
- Create: `lib/transaction-labels.ts`
- Create: `lib/transaction-labels.test.ts`
- Modify: `app/(app)/boxes/[boxId]/page.tsx`

**Interfaces:**
- Produces: `TRANSACTION_TYPE_LABELS: Record<string, string>` — Task 2's History screen imports this alongside Box detail.

- [ ] **Step 1: Write the failing test**

Create `lib/transaction-labels.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { TRANSACTION_TYPE_LABELS } from "./transaction-labels";

describe("TRANSACTION_TYPE_LABELS", () => {
  it("has a human-readable label for every FinancialTransactionType", () => {
    expect(TRANSACTION_TYPE_LABELS).toEqual({
      INCOME_ALLOCATION: "Income allocation",
      EXPENSE: "Expense",
      COMMITMENT_PAYMENT: "Commitment payment",
      DEBT_PAYMENT: "Debt payment",
      MANUAL_ADJUSTMENT: "Manual adjustment",
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run lib/transaction-labels.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Create the shared module**

Create `lib/transaction-labels.ts`:

```ts
export const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  INCOME_ALLOCATION: "Income allocation",
  EXPENSE: "Expense",
  COMMITMENT_PAYMENT: "Commitment payment",
  DEBT_PAYMENT: "Debt payment",
  MANUAL_ADJUSTMENT: "Manual adjustment",
};
```

- [ ] **Step 4: Retrofit `app/(app)/boxes/[boxId]/page.tsx`**

Read the file first — it currently declares this exact object as a local `const` right after its imports. Remove that local declaration entirely, and add an import for the shared module instead. The top of the file changes from:

```tsx
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { BoxDetailClient, type BoxDetailData } from "@/components/boxes/box-detail-client";

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  INCOME_ALLOCATION: "Income allocation",
  EXPENSE: "Expense",
  COMMITMENT_PAYMENT: "Commitment payment",
  DEBT_PAYMENT: "Debt payment",
  MANUAL_ADJUSTMENT: "Manual adjustment",
};
```

to:

```tsx
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { BoxDetailClient, type BoxDetailData } from "@/components/boxes/box-detail-client";
import { TRANSACTION_TYPE_LABELS } from "@/lib/transaction-labels";
```

Nothing else in the file changes — the rest of the file already references `TRANSACTION_TYPE_LABELS` by that exact name, so no other line needs editing.

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run lib/transaction-labels.test.ts`
Expected: PASS.

- [ ] **Step 6: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (124 baseline + 1 new = 125), no type errors, build succeeds. Box detail's manual behavior is unchanged (same labels, same source of truth) — no regression risk beyond a wrong import path, which the build will catch.

- [ ] **Step 7: Commit**

```bash
git add lib/transaction-labels.ts lib/transaction-labels.test.ts "app/(app)/boxes/[boxId]/page.tsx"
git commit -m "refactor: extract TRANSACTION_TYPE_LABELS into a shared module"
```

---

### Task 2: Transaction History screen

**Files:**
- Create: `components/history/history-client.tsx`
- Modify: `app/(app)/history/page.tsx` (currently a stub: `export default function HistoryPage() { return <p>...</p>; }`)

**Interfaces:**
- Consumes: `TRANSACTION_TYPE_LABELS` from `lib/transaction-labels.ts` (Task 1); `Select`, `Button`, `EmptyState`, `formatAmount`, `formatDate` — all pre-existing shared modules.
- Produces: `HistoryClient({ transactions, boxes, incomeTypes, categories })` and the exported type `HistoryTransactionItem { id, date, transactionType, financialBoxId, boxName, description: string | null, amount, direction: "IN" | "OUT", incomeTypeId: string | null, incomeTypeName: string | null, categoryId: string | null, categoryName: string | null }`.

This task is self-contained — unlike every prior phase's list screen, History has no "create" flow and no Drawer, so there's no inert-button-then-wire split needed; the page and its client component are built together in one task.

- [ ] **Step 1: Implement `HistoryClient`**

Create `components/history/history-client.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { TRANSACTION_TYPE_LABELS } from "@/lib/transaction-labels";

export interface HistoryTransactionItem {
  id: string;
  date: string;
  transactionType: string;
  financialBoxId: string;
  boxName: string;
  description: string | null;
  amount: string;
  direction: "IN" | "OUT";
  incomeTypeId: string | null;
  incomeTypeName: string | null;
  categoryId: string | null;
  categoryName: string | null;
}

export function HistoryClient({
  transactions,
  boxes,
  incomeTypes,
  categories,
}: {
  transactions: HistoryTransactionItem[];
  boxes: { id: string; name: string }[];
  incomeTypes: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const [boxFilter, setBoxFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [incomeTypeFilter, setIncomeTypeFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const filtered = useMemo(() => {
    return transactions.filter((tx) => {
      if (boxFilter && tx.financialBoxId !== boxFilter) return false;
      if (typeFilter && tx.transactionType !== typeFilter) return false;
      if (incomeTypeFilter && tx.incomeTypeId !== incomeTypeFilter) return false;
      if (categoryFilter && tx.categoryId !== categoryFilter) return false;
      if (fromDate && tx.date.slice(0, 10) < fromDate) return false;
      if (toDate && tx.date.slice(0, 10) > toDate) return false;
      return true;
    });
  }, [transactions, boxFilter, typeFilter, incomeTypeFilter, categoryFilter, fromDate, toDate]);

  const net = filtered.reduce(
    (sum, tx) => sum + (tx.direction === "OUT" ? -Number(tx.amount) : Number(tx.amount)),
    0,
  );

  function clearFilters() {
    setBoxFilter("");
    setTypeFilter("");
    setIncomeTypeFilter("");
    setCategoryFilter("");
    setFromDate("");
    setToDate("");
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-display font-extrabold tracking-tight text-text-strong">Financial history</h1>
        <p className="mt-1 text-text-secondary">
          Every allocation, expense, commitment payment, debt payment and adjustment.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select
          size="sm"
          placeholder="All boxes"
          value={boxFilter}
          onChange={(e) => setBoxFilter(e.target.value)}
          options={boxes.map((box) => ({ value: box.id, label: box.name }))}
          aria-label="Filter by box"
        />
        <Select
          size="sm"
          placeholder="All types"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          options={Object.entries(TRANSACTION_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          aria-label="Filter by type"
        />
        <Select
          size="sm"
          placeholder="All income types"
          value={incomeTypeFilter}
          onChange={(e) => setIncomeTypeFilter(e.target.value)}
          options={incomeTypes.map((it) => ({ value: it.id, label: it.name }))}
          aria-label="Filter by income type"
        />
        <Select
          size="sm"
          placeholder="All categories"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
          aria-label="Filter by category"
        />
        <div className="ml-auto flex items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-border-default px-3 py-2 text-sm"
            aria-label="From date"
          />
          <span className="text-sm text-text-muted">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-border-default px-3 py-2 text-sm"
            aria-label="To date"
          />
          <Button variant="ghost" onClick={clearFilters}>
            Clear
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="file-text" message="No transactions match these filters" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[110px_170px_1fr_1.5fr_140px] gap-3 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Type</span>
            <span>Box</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {filtered.map((tx) => (
            <div
              key={tx.id}
              className="grid grid-cols-[110px_170px_1fr_1.5fr_140px] gap-3 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-secondary">{formatDate(tx.date, "short")}</span>
              <span className="text-text-body">{TRANSACTION_TYPE_LABELS[tx.transactionType] ?? tx.transactionType}</span>
              <span className="font-semibold text-text-strong">{tx.boxName}</span>
              <span className="truncate text-text-secondary">{tx.description ?? "—"}</span>
              <span className="text-right tabular-nums font-semibold text-text-strong">
                {formatAmount(tx.direction === "OUT" ? `-${tx.amount}` : tx.amount, { signed: true })}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between bg-surface-sunken px-5 py-4 text-sm">
            <span className="text-text-secondary">{filtered.length} transactions</span>
            <span className="text-base font-bold tabular-nums text-text-strong">
              Net {formatAmount(net, { signed: true })}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Implement the page**

Replace `app/(app)/history/page.tsx` entirely:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { HistoryClient, type HistoryTransactionItem } from "@/components/history/history-client";

export default async function HistoryPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [transactions, incomeTransactions, expenses, boxes, incomeTypes, categories] = await Promise.all([
    prisma.financialTransaction.findMany({
      where: { userId },
      orderBy: { transactionDate: "desc" },
      take: 500,
      include: { financialBox: true },
    }),
    prisma.incomeTransaction.findMany({
      where: { userId },
      select: { id: true, incomeTypeId: true, incomeType: { select: { name: true } } },
    }),
    prisma.expense.findMany({
      where: { userId },
      select: { id: true, categoryId: true, category: { select: { name: true } } },
    }),
    prisma.financialBox.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.incomeType.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.expenseCategory.findMany({ where: { userId }, orderBy: { name: "asc" } }),
  ]);

  const incomeTransactionMap = new Map(
    incomeTransactions.map((it) => [it.id, { incomeTypeId: it.incomeTypeId, incomeTypeName: it.incomeType.name }]),
  );
  const expenseMap = new Map(
    expenses.map((exp) => [exp.id, { categoryId: exp.categoryId, categoryName: exp.category.name }]),
  );

  const items: HistoryTransactionItem[] = transactions.map((tx) => {
    const incomeInfo =
      tx.transactionType === "INCOME_ALLOCATION" ? incomeTransactionMap.get(tx.referenceId) : undefined;
    const expenseInfo = tx.transactionType === "EXPENSE" ? expenseMap.get(tx.referenceId) : undefined;
    return {
      id: tx.id,
      date: tx.transactionDate.toISOString(),
      transactionType: tx.transactionType,
      financialBoxId: tx.financialBoxId,
      boxName: tx.financialBox.name,
      description: tx.description,
      amount: String(tx.amount),
      direction: tx.direction,
      incomeTypeId: incomeInfo?.incomeTypeId ?? null,
      incomeTypeName: incomeInfo?.incomeTypeName ?? null,
      categoryId: expenseInfo?.categoryId ?? null,
      categoryName: expenseInfo?.categoryName ?? null,
    };
  });

  return (
    <HistoryClient
      transactions={items}
      boxes={boxes.map((box) => ({ id: box.id, name: box.name }))}
      incomeTypes={incomeTypes.map((it) => ({ id: it.id, name: it.name }))}
      categories={categories.map((cat) => ({ id: cat.id, name: cat.name }))}
    />
  );
}
```

- [ ] **Step 3: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (125, unchanged — this task adds no new automated tests, matching the established convention that `*-client.tsx` screen components are verified manually, not unit-tested), no type errors, build succeeds.

- [ ] **Step 4: Manually verify in a browser**

Start the dev server (`npm run dev`), sign in as the seeded user (`noura@example.com` / `password123`), and visit `/history`. Confirm:
- The table shows transactions from every module (income allocations, expenses, commitment payments, debt payments) mixed together, sorted most-recent-first.
- Filtering by "Income allocation" type shows only income-allocation rows; filtering by a specific box shows only that box's rows.
- Filtering by a specific Income Type (e.g. "Salary") correctly narrows to only that income type's allocation rows across all boxes it feeds — spot-check this against the Income screen's own transaction table for the same income type to confirm the rows match.
- Filtering by a specific Expense Category (e.g. "Food") correctly narrows to only expenses in that category.
- The date-range filter correctly narrows the visible rows.
- "Clear" resets every filter back to showing all rows.
- The footer's row count and net total update correctly as filters change.
- The signed amount column shows a plausible +/− and color/styling consistent with each row's actual `direction` (income allocations and debt-payment credits positive, expenses/commitment payments/debt-payment debits negative).

- [ ] **Step 5: Commit**

```bash
git add components/history/history-client.tsx "app/(app)/history/page.tsx"
git commit -m "feat: add Transaction History screen with cross-module filtering"
```

---

### Task 3: Settings — currency, reference-data, and business-rules cards

**Files:**
- Modify: `app/(app)/settings/page.tsx`

**Interfaces:**
- Consumes: `Card`, `Avatar`, `Icon`, `SignOutButton` — all pre-existing shared modules; `prisma` from `lib/db.ts`.
- Produces: nothing new for later tasks to consume — this is the last task in this plan.

The existing account card (avatar/name/email + sign-out, built in Phase 0) is preserved exactly as-is; this task only adds the three new cards and removes the "arrives in Phase 6" placeholder paragraph. The page currently has no `redirect` guard for a missing session (an existing minor gap, inconsistent with every other page in the app) — this task adds one as a necessary, minimal fix, since the new count queries need a definite `userId`.

- [ ] **Step 1: Replace the page**

Read `app/(app)/settings/page.tsx` first to confirm its current exact content matches what's described above, then replace it entirely:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { SignOutButton } from "@/components/shell/sign-out-button";

const BUSINESS_RULES = [
  "Every income type's allocation rules must total exactly 100%.",
  "Every income transaction automatically distributes its entire amount — no unallocated income is possible.",
  "Every expense must belong to exactly one financial box.",
  "A financial box's balance can never go negative.",
  "An expense can never exceed the available balance of its financial box.",
  "Commitment payments are always deducted from the financial box assigned to that commitment.",
  "Every debt payment must specify which financial box was used.",
  "Historical financial transactions are never deleted.",
  "Editing an income type's allocation rules never changes how past income transactions were already distributed.",
  "All financial calculations use precise decimal arithmetic, never floating-point.",
];

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;
  const name = session.user.name ?? session.user.email ?? "Account";

  const [boxCount, incomeTypeCount, categoryCount, transactionCount] = await Promise.all([
    prisma.financialBox.count({ where: { userId } }),
    prisma.incomeType.count({ where: { userId } }),
    prisma.expenseCategory.count({ where: { userId } }),
    prisma.financialTransaction.count({ where: { userId } }),
  ]);

  return (
    <div className="flex max-w-[820px] flex-col gap-4">
      <Card className="flex items-center justify-between p-5 shadow-card">
        <div className="flex items-center gap-3.5">
          <Avatar name={name} size={52} />
          <div>
            <div className="font-semibold text-text-strong">{name}</div>
            <div className="text-sm text-text-muted">{session.user.email}</div>
          </div>
        </div>
        <SignOutButton />
      </Card>

      <div className="grid grid-cols-2 gap-4">
        <Card className="p-5 shadow-card">
          <div className="text-label font-semibold uppercase tracking-label text-text-muted">Currency</div>
          <div className="mt-3.5 text-title font-bold text-text-strong">Kuwaiti Dinar (KWD)</div>
          <div className="mt-1.5 text-sm text-text-secondary">
            Single-currency system. Amounts carry 3 decimal places.
          </div>
        </Card>

        <Card className="p-5 shadow-card">
          <div className="text-label font-semibold uppercase tracking-label text-text-muted">Reference data</div>
          <div className="mt-3.5 flex flex-col gap-2.5">
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Financial boxes</span>
              <span className="text-[15px] font-semibold text-text-strong">{boxCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Income types</span>
              <span className="text-[15px] font-semibold text-text-strong">{incomeTypeCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Expense categories</span>
              <span className="text-[15px] font-semibold text-text-strong">{categoryCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[15px] text-text-body">Recorded transactions</span>
              <span className="text-[15px] font-semibold text-text-strong">{transactionCount}</span>
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-5 shadow-card">
        <div className="text-label font-semibold uppercase tracking-label text-text-muted">
          Business rules in force
        </div>
        <div className="mt-3.5 flex flex-col gap-2.5">
          {BUSINESS_RULES.map((rule) => (
            <div key={rule} className="flex items-start gap-2.5">
              <Icon name="check" size={18} className="mt-0.5 shrink-0 text-text-muted" />
              <span className="text-[15px] text-text-body">{rule}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
```

- [ ] **Step 2: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (125, unchanged — this page has no dedicated test file, matching the established convention that page-level Server Components in this app aren't unit-tested), no type errors, build succeeds.

- [ ] **Step 3: Manually verify in a browser**

With the dev server running, visit `/settings`. Confirm:
- The account card looks and behaves exactly as before (avatar, name, email, working "Sign out" button).
- The Currency card shows "Kuwaiti Dinar (KWD)" and the decimal-places copy.
- The Reference data card's four counts match the seeded data's actual totals (spot-check against what you already know from prior phases: 6 boxes, 4 income types, however many expense categories were seeded, and a transaction count you can cross-check against `/history`'s row count if it's under 500).
- The Business rules card shows all 10 rules with a check icon each, read-only (no buttons, no interactivity beyond the page's normal scroll).
- Visiting `/settings` while signed out redirects to `/sign-in` (confirms the new guard works).

- [ ] **Step 4: Commit**

```bash
git add "app/(app)/settings/page.tsx"
git commit -m "feat: add currency, reference-data, and business-rules cards to Settings"
```
