# Phase 3: Expenses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Expense Categories and balance-validated expense recording, closing out three carried-forward Phase 2 backlog items along the way (pinned-timezone date formatting, shared action/form scaffolding, and `SearchInput`'s first real consumer).

**Architecture:** Same conventions as Phases 0-2 — Server Components query Prisma and pass data to Client Components; mutations are Server Actions using `useActionState` + `useActionSuccess`; all money arithmetic uses `Prisma.Decimal`; filters/search are client-side over a once-fetched list (matching Income's established pattern).

**Tech Stack:** Same as Phases 0-2 (Next.js 16, Prisma/Postgres, Tailwind v4).

**Spec:** `docs/superpowers/specs/2026-09-01-phase3-expenses-design.md` (addendum) and `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (master — authoritative for screen layouts).

## Global Constraints

- Every Server Action re-derives the user from `auth()` (via the now-shared `requireUserId()`) and scopes every read/write by that `userId`.
- An expense can never push its box's `currentBalance` negative (PRD Rule 5) — enforced by checking the resulting balance before committing, inside the same `prisma.$transaction` as the write.
- Money arithmetic uses `Prisma.Decimal`, never a plain JS `number`, for anything persisted.
- A box picker only ever offers `status: "ACTIVE"` boxes.
- Dates are formatted via the new `lib/dates.ts` helper everywhere — no ad-hoc `toLocaleDateString` calls remain anywhere in the app after Task 1.
- No new UI primitive before this phase actually consumes it — `SearchInput` is built here because Task 7 genuinely needs it.

---

### Task 1: `lib/dates.ts` and migrate every existing date call site

**Files:**
- Create: `lib/dates.ts`
- Test: `lib/dates.test.ts`
- Modify: `components/boxes/boxes-list-client.tsx`
- Modify: `components/boxes/box-detail-client.tsx`
- Modify: `components/income/income-client.tsx`
- Modify: `app/(app)/dashboard/page.tsx`

**Interfaces:**
- Produces: `formatDate(date: Date | string, style?: "full" | "short"): string`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/dates.test.ts
import { describe, expect, it } from "vitest";
import { formatDate } from "./dates";

describe("formatDate", () => {
  it("formats a full date with the year, pinned to Asia/Kuwait regardless of local timezone", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z", "full")).toBe("Aug 30, 2026");
  });

  it("formats a short date without the year", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z", "short")).toBe("Aug 30");
  });

  it("defaults to the full style when none is given", () => {
    expect(formatDate("2026-08-30T00:00:00.000Z")).toBe("Aug 30, 2026");
  });

  it("accepts a Date object as well as a string", () => {
    expect(formatDate(new Date("2026-08-30T00:00:00.000Z"), "short")).toBe("Aug 30");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/dates.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/dates.ts`**

```typescript
const TIME_ZONE = "Asia/Kuwait";

export function formatDate(date: Date | string, style: "full" | "short" = "full"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    ...(style === "full" ? { year: "numeric" as const } : {}),
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/dates.test.ts
```

Expected: PASS (4 tests).

- [ ] **Step 5: Migrate every existing date-formatting call site to use `formatDate`.** Find every remaining `toLocaleDateString` call in the app:

```bash
grep -rn "toLocaleDateString" app/ components/
```

Expected to find exactly these 5 call sites — replace each with a call to `formatDate` (importing it from `@/lib/dates`), matching the style each one already uses (the ones with `year: "numeric"` become `formatDate(x, "full")`; the ones without become `formatDate(x, "short")` or just `formatDate(x)` if "short" — check each site's exact current options object to determine which):

1. `components/boxes/boxes-list-client.tsx` — the box `createdAt` display in the table (currently `month: "short", day: "numeric", year: "numeric"` → `formatDate(box.createdAt, "full")`).
2. `components/boxes/box-detail-client.tsx` — the transaction history's date column (currently `month: "short", day: "numeric"` only → `formatDate(tx.date, "short")`).
3. `components/income/income-client.tsx` — the per-type transaction table's date column (currently `month: "short", day: "numeric"` only → `formatDate(tx.date, "short")`).
4. `app/(app)/dashboard/page.tsx` — the recent-income list's date (short style).
5. `app/(app)/dashboard/page.tsx` — the upcoming-commitments list's due date (short style).

After each replacement, remove the now-unused inline `.toLocaleDateString("en-US", {...})` call and its options object entirely — don't leave a dead options literal behind.

- [ ] **Step 6: Verify no `toLocaleDateString` calls remain and the app still builds**

```bash
grep -rn "toLocaleDateString" app/ components/
```

Expected: no output (every call site migrated).

```bash
npm run build
```

Expected: succeeds.

- [ ] **Step 7: Manually spot-check one screen** — visit `/boxes`, `/income`, and `/dashboard` in a browser, confirm dates still display correctly (should be visually identical to before, since Kuwait is UTC+3 and every seeded date is already correctly attributed to the right day regardless of timezone — this migration fixes a latent bug for viewers in other timezones, not something visible in this environment).

- [ ] **Step 8: Commit**

```bash
git add lib/dates.ts lib/dates.test.ts components/boxes/boxes-list-client.tsx components/boxes/box-detail-client.tsx components/income/income-client.tsx "app/(app)/dashboard/page.tsx"
git commit -m "feat: add pinned-timezone date formatting, migrate all call sites"
```

---

### Task 2: Extract `requireUserId()` into shared module

**Files:**
- Create: `lib/auth/require-user-id.ts`
- Modify: `lib/boxes/actions.ts`
- Modify: `lib/income/actions.ts`

**Interfaces:**
- Produces: `requireUserId(): Promise<string>`.

- [ ] **Step 1: Create `lib/auth/require-user-id.ts`**

```typescript
import { auth } from "@/auth";

export async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user.id;
}
```

- [ ] **Step 2: Remove the duplicate declaration from `lib/boxes/actions.ts`** — delete its local `async function requireUserId(): Promise<string> { ... }` declaration and add `import { requireUserId } from "@/lib/auth/require-user-id";` to the top imports.

- [ ] **Step 3: Do the same in `lib/income/actions.ts`** — delete its local `requireUserId` declaration, add the same import.

- [ ] **Step 4: Run both existing test files to confirm no regression**

```bash
npm test -- lib/boxes/actions.test.ts lib/income/actions.test.ts
```

Expected: PASS, same test counts as before this change (no test imports `requireUserId` directly — it's only used internally by the actions).

- [ ] **Step 5: Run the full suite and build**

```bash
npm test
npm run build
```

Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add lib/auth/require-user-id.ts lib/boxes/actions.ts lib/income/actions.ts
git commit -m "refactor: extract requireUserId into a shared module"
```

---

### Task 3: Extract `ActionFormState` and rename `BoxFormState`/`IncomeFormState`

**Files:**
- Create: `lib/auth/action-form-state.ts`
- Modify: `lib/boxes/actions.ts`
- Modify: `lib/income/actions.ts`
- Modify: `components/boxes/box-form-drawer.tsx`
- Modify: `components/boxes/manual-adjustment-drawer.tsx`
- Modify: `components/boxes/boxes-list-client.tsx`
- Modify: `components/boxes/box-detail-client.tsx`
- Modify: `components/income/income-type-form-drawer.tsx`
- Modify: `components/income/allocation-rules-editor.tsx`
- Modify: `components/income/add-income-drawer.tsx`

**Interfaces:**
- Produces: `ActionFormState = { error?: string } | undefined`, replacing `BoxFormState` and `IncomeFormState` everywhere.

- [ ] **Step 1: Create `lib/auth/action-form-state.ts`**

```typescript
export type ActionFormState = { error?: string } | undefined;
```

- [ ] **Step 2: In `lib/boxes/actions.ts`**, remove the line `export type BoxFormState = { error?: string } | undefined;`, add `import type { ActionFormState } from "@/lib/auth/action-form-state";` to the imports, and replace every use of `BoxFormState` in this file (as a parameter type and return type across all 5 actions) with `ActionFormState`.

- [ ] **Step 3: Do the same in `lib/income/actions.ts`** — remove its `IncomeFormState` type declaration, import `ActionFormState` instead, replace every use.

- [ ] **Step 4: Update every consuming component.** Find every remaining reference:

```bash
grep -rln "BoxFormState\|IncomeFormState" app/ components/ lib/
```

For each file found (expected: `box-form-drawer.tsx`, `manual-adjustment-drawer.tsx`, `boxes-list-client.tsx`, `box-detail-client.tsx`, `income-type-form-drawer.tsx`, `allocation-rules-editor.tsx`, `add-income-drawer.tsx`), change the import from `import { ..., type BoxFormState } from "@/lib/boxes/actions";` (or the income equivalent) to import `ActionFormState` from `@/lib/auth/action-form-state` instead, keeping the other named imports (the actual action functions) importing from their original module unchanged. Update every local `useActionState<BoxFormState, FormData>` / `useActionState<IncomeFormState, FormData>` generic to `useActionState<ActionFormState, FormData>`.

- [ ] **Step 5: Verify nothing was missed**

```bash
grep -rn "BoxFormState\|IncomeFormState" app/ components/ lib/
```

Expected: no output.

- [ ] **Step 6: Run the full suite and build**

```bash
npm test
npm run build
```

Expected: all pass, no TypeScript errors.

- [ ] **Step 7: Manually verify no behavior change** — this is a pure type-rename with no logic change; a quick sanity check is sufficient: visit `/boxes`, create a box via the drawer, confirm it still works exactly as before (toast, close, appears in list).

- [ ] **Step 8: Commit**

```bash
git add lib/auth/action-form-state.ts lib/boxes/actions.ts lib/income/actions.ts components/boxes/box-form-drawer.tsx components/boxes/manual-adjustment-drawer.tsx components/boxes/boxes-list-client.tsx components/boxes/box-detail-client.tsx components/income/income-type-form-drawer.tsx components/income/allocation-rules-editor.tsx components/income/add-income-drawer.tsx
git commit -m "refactor: extract shared ActionFormState, replace BoxFormState/IncomeFormState"
```

---

### Task 4: `ErrorBanner` primitive and migrate the 5 existing error blocks

**Files:**
- Create: `components/ui/error-banner.tsx`
- Test: `components/ui/error-banner.test.tsx`
- Modify: `components/boxes/box-form-drawer.tsx`
- Modify: `components/boxes/manual-adjustment-drawer.tsx`
- Modify: `components/income/income-type-form-drawer.tsx`
- Modify: `components/income/allocation-rules-editor.tsx`
- Modify: `components/income/add-income-drawer.tsx`

**Interfaces:**
- Produces: `ErrorBanner({ message: string })`.

- [ ] **Step 1: Write the failing test**

```tsx
// components/ui/error-banner.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ErrorBanner } from "./error-banner";

describe("ErrorBanner", () => {
  it("renders the given message", () => {
    render(<ErrorBanner message="Something went wrong" />);
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- error-banner.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/error-banner.tsx`**

```tsx
export function ErrorBanner({ message }: { message: string }) {
  return <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{message}</p>;
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- error-banner.test.tsx
```

Expected: PASS (1 test).

- [ ] **Step 5: Migrate the 5 existing error blocks.** Find every remaining copy:

```bash
grep -rln 'bg-red-50 px-3.5 py-2.5 text-sm text-red-600' components/
```

In each of the 5 files (`box-form-drawer.tsx`, `manual-adjustment-drawer.tsx`, `income-type-form-drawer.tsx`, `allocation-rules-editor.tsx`, `add-income-drawer.tsx`), replace the pattern:

```tsx
{state?.error ? (
  <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
) : null}
```

with:

```tsx
{state?.error ? <ErrorBanner message={state.error} /> : null}
```

Add `import { ErrorBanner } from "@/components/ui/error-banner";` to each file's imports.

- [ ] **Step 6: Verify nothing was missed**

```bash
grep -rn 'bg-red-50 px-3.5 py-2.5 text-sm text-red-600' components/
```

Expected: only `components/ui/error-banner.tsx` itself.

- [ ] **Step 7: Run the full suite and build**

```bash
npm test
npm run build
```

Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add components/ui/error-banner.tsx components/ui/error-banner.test.tsx components/boxes/box-form-drawer.tsx components/boxes/manual-adjustment-drawer.tsx components/income/income-type-form-drawer.tsx components/income/allocation-rules-editor.tsx components/income/add-income-drawer.tsx
git commit -m "feat: add ErrorBanner primitive, migrate existing error displays to it"
```

---

### Task 5: `createExpenseCategoryAction`

**Files:**
- Create: `lib/expenses/actions.ts`
- Test: `lib/expenses/actions.test.ts`

**Interfaces:**
- Consumes: `requireUserId`, `ActionFormState`, `prisma`, `revalidateFinancialViews`.
- Produces: `createExpenseCategoryAction(prevState, formData)`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/expenses/actions.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/auth";
import { createExpenseCategoryAction } from "./actions";

async function createTestUser(email = "expenses-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createExpenseCategoryAction", () => {
  afterEach(resetDb);

  it("creates a category owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(result).toBeUndefined();
    const category = await prisma.expenseCategory.findFirstOrThrow({ where: { userId: user.id } });
    expect(category.name).toBe("Food");
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createExpenseCategoryAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.expenseCategory.findFirst({ where: { userId: user.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a duplicate category name for the same user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    const result = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(result?.error).toBeTruthy();
    const count = await prisma.expenseCategory.count({ where: { userId: user.id, name: "Food" } });
    expect(count).toBe(1);
  });

  it("allows two different users to each have a category with the same name", async () => {
    const userA = await createTestUser("expenses-a@example.com");
    const userB = await createTestUser("expenses-b@example.com");

    vi.mocked(auth).mockResolvedValue({ user: { id: userA.id } } as never);
    const resultA = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));
    vi.mocked(auth).mockResolvedValue({ user: { id: userB.id } } as never);
    const resultB = await createExpenseCategoryAction(undefined, formData({ name: "Food" }));

    expect(resultA).toBeUndefined();
    expect(resultB).toBeUndefined();
    const total = await prisma.expenseCategory.count({ where: { name: "Food" } });
    expect(total).toBe(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/expenses/actions.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/expenses/actions.ts`** (create with just this one action for now — Task 6 appends the rest)

```typescript
"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const categorySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

export async function createExpenseCategoryAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = categorySchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    await prisma.expenseCategory.create({
      data: { userId, name: parsed.data.name },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "A category with that name already exists" };
    }
    throw error;
  }

  revalidateFinancialViews([]);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/expenses/actions.test.ts
```

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/expenses/actions.ts lib/expenses/actions.test.ts
git commit -m "feat: add createExpenseCategoryAction"
```

---

### Task 6: `createExpenseAction`

**Files:**
- Modify: `lib/expenses/actions.ts`
- Modify: `lib/expenses/actions.test.ts`

**Interfaces:**
- Produces (appended): `createExpenseAction(prevState, formData)`.

- [ ] **Step 1: Write the failing tests** (append to `lib/expenses/actions.test.ts`)

```typescript
import { createExpenseAction } from "./actions";

function expenseFormData(fields: {
  financialBoxId: string;
  categoryId: string;
  amount: string;
  date: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("categoryId", fields.categoryId);
  fd.set("amount", fields.amount);
  fd.set("date", fields.date);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createExpenseAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Daily Expenses", currentBalance: "100.000" },
    });
    const category = await prisma.expenseCategory.create({ data: { userId: user.id, name: "Food" } });
    return { user, box, category };
  }

  it("creates an expense, debits the box, and records a ledger transaction", async () => {
    const { box, category } = await setup();

    const result = await createExpenseAction(
      undefined,
      expenseFormData({
        financialBoxId: box.id,
        categoryId: category.id,
        amount: "25.000",
        date: "2026-08-30",
        description: "Groceries",
      }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("75");
    expect(updatedBox.totalExpenses.toString()).toBe("25");
    const expense = await prisma.expense.findFirstOrThrow({ where: { financialBoxId: box.id } });
    expect(expense.amount.toString()).toBe("25");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "EXPENSE" },
    });
    expect(transaction).toMatchObject({ direction: "OUT" });
    expect(transaction.referenceId).toBe(expense.id);
  });

  it("rejects an expense that would exceed the box's balance", async () => {
    const { box, category } = await setup();

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "150.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100");
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box, category } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("refuses to create an expense against a box owned by a different user", async () => {
    const { box, category } = await setup();
    const attacker = await createTestUser("attacker-expenses@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: category.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100");
  });

  it("refuses to use a category owned by a different user", async () => {
    const { box } = await setup();
    const otherUser = await createTestUser("other-expenses@example.com");
    const otherCategory = await prisma.expenseCategory.create({ data: { userId: otherUser.id, name: "Not mine" } });

    const result = await createExpenseAction(
      undefined,
      expenseFormData({ financialBoxId: box.id, categoryId: otherCategory.id, amount: "10.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.expense.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/expenses/actions.test.ts
```

Expected: FAIL — `createExpenseAction` not exported.

- [ ] **Step 3: Append `createExpenseAction` to `lib/expenses/actions.ts`**

```typescript
const expenseSchema = z.object({
  financialBoxId: z.string().min(1, "Select a financial box"),
  categoryId: z.string().min(1, "Select a category"),
  amount: z
    .string()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  date: z.string().min(1, "Date is required"),
  description: z.string().trim().optional(),
});

export async function createExpenseAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = expenseSchema.safeParse({
    financialBoxId: formData.get("financialBoxId"),
    categoryId: formData.get("categoryId"),
    amount: formData.get("amount"),
    date: formData.get("date"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const category = await tx.expenseCategory.findFirst({
        where: { id: parsed.data.categoryId, userId },
      });
      if (!category) throw new Error("Category not found");

      const newBalance = box.currentBalance.sub(amount);
      if (newBalance.isNegative()) {
        throw new Error("This box doesn't have enough balance for this expense");
      }

      const expense = await tx.expense.create({
        data: {
          userId,
          financialBoxId: box.id,
          categoryId: category.id,
          amount,
          date: new Date(parsed.data.date),
          description: parsed.data.description,
        },
      });

      await tx.financialBox.update({
        where: { id: box.id },
        data: {
          currentBalance: { decrement: amount },
          totalExpenses: { increment: amount },
        },
      });

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: box.id,
          transactionType: "EXPENSE",
          amount,
          direction: "OUT",
          referenceType: "Expense",
          referenceId: expense.id,
          description: parsed.data.description,
          transactionDate: new Date(parsed.data.date),
        },
      });

      affectedBoxId = box.id;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : []);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/expenses/actions.test.ts
```

Expected: PASS (9 tests: 4 from Task 5 + 5 new).

- [ ] **Step 5: Commit**

```bash
git add lib/expenses/actions.ts lib/expenses/actions.test.ts
git commit -m "feat: add createExpenseAction with balance validation"
```

---

### Task 7: Expenses screen — filter, table, and categories sidebar

**Files:**
- Create: `components/ui/search-input.tsx`
- Test: `components/ui/search-input.test.tsx`
- Create: `components/expenses/expenses-client.tsx`
- Create: `app/(app)/expenses/page.tsx`

**Interfaces:**
- Consumes: `Select`, `EmptyState`, `Button` from `components/ui/*`, `formatAmount`, `formatDate`.
- Produces: `SearchInput({ value, onChange, placeholder?, size? })`; the working `/expenses` route (list + filters + categories sidebar; "Add expense"/"Add category" buttons are wired in Tasks 8-9).

- [ ] **Step 1: Write the failing test for `SearchInput`**

```tsx
// components/ui/search-input.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SearchInput } from "./search-input";

describe("SearchInput", () => {
  it("renders the search icon and calls onChange as the user types", async () => {
    const onChange = vi.fn();
    render(<SearchInput value="" onChange={onChange} placeholder="Search expenses" />);
    const input = screen.getByPlaceholderText("Search expenses");
    await userEvent.type(input, "g");
    expect(onChange).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- search-input.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/search-input.tsx`**

```tsx
"use client";

import { type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  size?: "sm" | "md";
}

export function SearchInput({ size = "md", className, ...props }: SearchInputProps) {
  return (
    <div className="relative flex-1">
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
      />
      <input
        type="text"
        className={cn(
          "w-full rounded-2xl border border-border-default bg-surface-card pl-9 text-[15px] text-text-body",
          size === "sm" ? "py-2" : "py-3",
          className,
        )}
        {...props}
      />
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- search-input.test.tsx
```

Expected: PASS (1 test).

- [ ] **Step 5: Create `components/expenses/expenses-client.tsx`**

```tsx
"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export interface ExpenseListItem {
  id: string;
  date: string;
  categoryId: string;
  categoryName: string;
  financialBoxId: string;
  boxName: string;
  description: string | null;
  amount: string;
}

export interface CategoryListItem {
  id: string;
  name: string;
}

export function ExpensesClient({
  expenses,
  categories,
  activeBoxes,
}: {
  expenses: ExpenseListItem[];
  categories: CategoryListItem[];
  activeBoxes: { id: string; name: string }[];
}) {
  const [search, setSearch] = useState("");
  const [boxFilter, setBoxFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const filtered = useMemo(() => {
    return expenses.filter((exp) => {
      const matchesSearch =
        search.trim() === "" ||
        (exp.description ?? "").toLowerCase().includes(search.trim().toLowerCase());
      const matchesBox = boxFilter === "" || exp.financialBoxId === boxFilter;
      const matchesCategory = categoryFilter === "" || exp.categoryId === categoryFilter;
      return matchesSearch && matchesBox && matchesCategory;
    });
  }, [expenses, search, boxFilter, categoryFilter]);

  const total = filtered.reduce((sum, exp) => sum + Number(exp.amount), 0);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const exp of expenses) {
      totals.set(exp.categoryId, (totals.get(exp.categoryId) ?? 0) + Number(exp.amount));
    }
    return totals;
  }, [expenses]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Expenses</h1>
          <p className="mt-1 text-text-secondary">Track spending from your financial boxes.</p>
        </div>
        <Button>Add expense</Button>
      </div>

      <div className="grid grid-cols-[1fr_300px] gap-4">
        <div className="flex flex-col gap-4">
          <div className="flex gap-3">
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search descriptions"
            />
            <Select
              size="sm"
              placeholder="All boxes"
              value={boxFilter}
              onChange={(e) => setBoxFilter(e.target.value)}
              options={activeBoxes.map((box) => ({ value: box.id, label: box.name }))}
            />
            <Select
              size="sm"
              placeholder="All categories"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon="receipt" message="No expenses match these filters" />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border-subtle">
              <div className="grid grid-cols-[110px_1fr_1fr_1.4fr_130px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
                <span>Date</span>
                <span>Category</span>
                <span>Box</span>
                <span>Description</span>
                <span className="text-right">Amount</span>
              </div>
              {filtered.map((exp) => (
                <div
                  key={exp.id}
                  className="grid grid-cols-[110px_1fr_1fr_1.4fr_130px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
                >
                  <span className="text-text-muted">{formatDate(exp.date, "short")}</span>
                  <span>{exp.categoryName}</span>
                  <span className="text-text-secondary">{exp.boxName}</span>
                  <span className="text-text-secondary">{exp.description ?? "—"}</span>
                  <span className="text-right tabular-nums">{formatAmount(exp.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between bg-surface-sunken px-5 py-3 text-sm font-semibold">
                <span>{filtered.length} expenses</span>
                <span className="tabular-nums">{formatAmount(total)}</span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-strong">Categories</h3>
            <button className="text-sm text-text-link">Add</button>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {categories.length === 0 ? (
              <p className="text-sm text-text-muted">No categories yet.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="flex justify-between text-sm">
                  <span>{cat.name}</span>
                  <span className="tabular-nums text-text-secondary">
                    {formatAmount(categoryTotals.get(cat.id) ?? 0)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Create `app/(app)/expenses/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { ExpensesClient, type ExpenseListItem, type CategoryListItem } from "@/components/expenses/expenses-client";

export default async function ExpensesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [expenses, categories, activeBoxes] = await Promise.all([
    prisma.expense.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      include: { category: true, financialBox: true },
    }),
    prisma.expenseCategory.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { name: "asc" } }),
  ]);

  const expenseItems: ExpenseListItem[] = expenses.map((exp) => ({
    id: exp.id,
    date: exp.date.toISOString(),
    categoryId: exp.categoryId,
    categoryName: exp.category.name,
    financialBoxId: exp.financialBoxId,
    boxName: exp.financialBox.name,
    description: exp.description,
    amount: String(exp.amount),
  }));

  const categoryItems: CategoryListItem[] = categories.map((cat) => ({ id: cat.id, name: cat.name }));

  return (
    <ExpensesClient
      expenses={expenseItems}
      categories={categoryItems}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
}
```

- [ ] **Step 7: Manually verify**

```bash
npm run dev
```

Sign in with the seeded account, visit `/expenses`, confirm all 8 seeded expenses render, the categories sidebar shows running totals per category, typing in the search box filters by description substring, and the box/category selects filter correctly (combine all three filters and confirm the footer total updates).

- [ ] **Step 8: Commit**

```bash
git add components/ui/search-input.tsx components/ui/search-input.test.tsx components/expenses/expenses-client.tsx "app/(app)/expenses/page.tsx"
git commit -m "feat: add Expenses screen with filters and categories sidebar"
```

---

### Task 8: "Add category" Drawer

**Files:**
- Create: `components/expenses/expense-category-drawer.tsx`
- Modify: `components/expenses/expenses-client.tsx`

**Interfaces:**
- Consumes: `Drawer`, `Button`, `ErrorBanner` from `components/ui/*`, `createExpenseCategoryAction`, `useActionSuccess`, `useToast`.

- [ ] **Step 1: Create `components/expenses/expense-category-drawer.tsx`**

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createExpenseCategoryAction } from "@/lib/expenses/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function ExpenseCategoryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createExpenseCategoryAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Category created");
    onClose();
  });

  return (
    <Drawer open={open} onClose={onClose} title="Add category" subtitle="Create a new expense category">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Category name
          </span>
          <input
            name="name"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? <ErrorBanner message={state.error} /> : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Creating…" : "Create category"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire it into `components/expenses/expenses-client.tsx`** — add `useState` for `categoryDrawerOpen`, wire the sidebar's "Add" button (currently a bare `<button>text</button>` with no handler) to open it, and render `<ExpenseCategoryDrawer open={categoryDrawerOpen} onClose={() => setCategoryDrawerOpen(false)} />` at the bottom of the component.

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Click "Add" in the categories sidebar, create a new category (e.g. "Subscriptions"), confirm the toast shows, the drawer closes, and it appears in the sidebar with a "0.000 KWD" total (no expenses yet). Try creating a duplicate name and confirm the friendly error shows.

- [ ] **Step 4: Commit**

```bash
git add components/expenses/expense-category-drawer.tsx components/expenses/expenses-client.tsx
git commit -m "feat: add Add category Drawer"
```

---

### Task 9: "Add expense" Drawer

**Files:**
- Create: `components/expenses/add-expense-drawer.tsx`
- Modify: `components/expenses/expenses-client.tsx`

**Interfaces:**
- Consumes: `Drawer`, `Select`, `Button`, `ErrorBanner` from `components/ui/*`, `createExpenseAction`, `useActionSuccess`, `useToast`.

- [ ] **Step 1: Create `components/expenses/add-expense-drawer.tsx`**

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createExpenseAction } from "@/lib/expenses/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function AddExpenseDrawer({
  open,
  onClose,
  activeBoxes,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  activeBoxes: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createExpenseAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Expense recorded");
    onClose();
  });

  return (
    <Drawer open={open} onClose={onClose} title="Add expense" subtitle="Record a new expense">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Financial box
          </span>
          <Select
            name="financialBoxId"
            required
            placeholder="Choose a box"
            options={activeBoxes.map((box) => ({ value: box.id, label: box.name }))}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Category
          </span>
          <Select
            name="categoryId"
            required
            placeholder="Choose a category"
            options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Amount (KWD)
          </span>
          <input
            name="amount"
            type="number"
            step="0.001"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">Date</span>
          <input
            name="date"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Description (optional)
          </span>
          <input
            name="description"
            type="text"
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? <ErrorBanner message={state.error} /> : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Recording…" : "Record expense"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire it into `components/expenses/expenses-client.tsx`** — add `useState` for `expenseDrawerOpen`, wire the header's "Add expense" `Button`'s `onClick` to open it, and render `<AddExpenseDrawer open={expenseDrawerOpen} onClose={() => setExpenseDrawerOpen(false)} activeBoxes={activeBoxes} categories={categories} />` at the bottom of the component.

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Click "Add expense," select "Daily Expenses" and "Food," enter an amount well within the box's balance, a date, and a description, submit — confirm the toast shows, the drawer closes, and the new expense appears in the table (search for its description to confirm it's findable) and the box's balance on `/boxes` reflects the deduction. Then try an amount larger than the box's current balance and confirm the visible error ("This box doesn't have enough balance for this expense") renders via the new `ErrorBanner` without crashing.

- [ ] **Step 4: Run the full suite and build one final time**

```bash
npm test
npm run build
```

Expected: all tests pass, build succeeds.

- [ ] **Step 5: Commit**

```bash
git add components/expenses/add-expense-drawer.tsx components/expenses/expenses-client.tsx
git commit -m "feat: add Add expense Drawer with balance validation"
```

---

## Notes for Phase 4 onward

- Every box picker in this app must continue to exclude archived boxes (`Select` fed only `status: "ACTIVE"` results) — Commitments and Debts will need the same discipline.
- The `requireUserId`/`ActionFormState`/`ErrorBanner` extraction pattern from this phase's opening tasks is now the established convention — `lib/commitments/actions.ts` and `lib/debts/actions.ts` should use them from day one, not duplicate anything.
- `formatDate` from `lib/dates.ts` is now the only sanctioned way to display a date anywhere in the app — never reintroduce an ad-hoc `toLocaleDateString` call.
- The still-open Phase 1/2 backlog items (the manual-adjustment/`totalIncome`-`totalExpenses` invariant question, Drawer accessibility hardening, the narrow archive-guard TOCTOU race) remain open — Phase 3 didn't need to resolve them and didn't make them worse.
