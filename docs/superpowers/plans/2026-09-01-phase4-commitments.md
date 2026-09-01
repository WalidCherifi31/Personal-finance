# Phase 4: Commitments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the write path (create, pay) and dedicated `/commitments` screen for the Commitments module — the `Commitment`/`CommitmentPayment` schema, seed data, and read-only consumers (Dashboard, Box detail) already exist from Phase 0/1.

**Architecture:** `lib/commitments/actions.ts` holds `createCommitmentAction` (validates input, generates every month's `CommitmentPayment` row upfront for the whole `[startDate, endDate]` range — no cron/background job) and `payCommitmentAction` (atomically claims a payment and debits its box, closing both a double-pay race and a balance race in one transaction). The screen follows the exact "fetch once server-side, filter/derive client-side" pattern already used by Income and Expenses, plus a new small `SegmentedTabs` UI primitive for the in-page "This month & upcoming / Payment history" tabs (distinct from the existing route-based `TabNav`).

**Tech Stack:** Next.js 16 App Router, Prisma 7 (`@prisma/adapter-pg`), React 19.2 (`useActionState`), Tailwind v4, Vitest + a real Postgres test database.

**Spec:** `docs/superpowers/specs/2026-09-01-phase4-commitments-design.md` (addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md`, the master spec).

## Global Constraints

- Every Server Action re-derives `userId` via the shared `requireUserId()` (`lib/auth/require-user-id.ts`) — never trust a client-supplied user id.
- Every Server Action returns the shared `ActionFormState` (`lib/auth/action-form-state.ts`) — never a new local form-state type.
- `Prisma.Decimal` for all money arithmetic — never native floats in a Server Action.
- Nothing is ever hard-deleted from ledger/history tables (`Commitment`, `CommitmentPayment`, `FinancialTransaction`).
- Money-moving mutations call `revalidateFinancialViews` (`lib/revalidate.ts`) after success; that helper must include `/commitments` (currently does not — Task 1 adds it).
- A balance-changing mutation on a `FinancialBox` must use an atomic conditional `updateMany` (`where: { ..., currentBalance: { gte: amount } }`, checking `result.count === 0`) — never a separate read-then-write — per the money-correctness precedent established and twice-verified in Phase 3.
- Every date renders via `formatDate` (`lib/dates.ts`) — never a raw `toLocaleDateString`. Every money amount renders via `formatAmount` (`lib/money.ts`).
- `dueDay` is always 1-28 (schema `Int` column, validated at the action layer) so a due date is always valid in every calendar month.
- "Overdue" is never stored — always derived at read time as `status === "PENDING" && dueDate < today`.
- No edit or delete for `Commitment` in this phase (PRD has no edit-commitment flow; the mock's screen has no edit/delete affordance).
- "Pay" is a plain button bound to a specific `CommitmentPayment` id (`payCommitmentAction.bind(null, paymentId)`), matching `ArchiveButton`'s existing pattern in `components/boxes/box-detail-client.tsx` — no confirmation Drawer, no extra form fields.
- Work happens directly on `main`, no worktree (standing project-wide decision from Phase 0, not re-asked per phase).

---

### Task 1: `createCommitmentAction` — commitment creation + monthly payment generation

**Files:**
- Create: `lib/commitments/actions.ts`
- Create: `lib/commitments/actions.test.ts`
- Modify: `lib/revalidate.ts`

**Interfaces:**
- Consumes: `requireUserId()` from `lib/auth/require-user-id.ts` (`(): Promise<string>`); `ActionFormState` from `lib/auth/action-form-state.ts` (`{ error?: string } | undefined`); `revalidateFinancialViews(boxIds: string[])` from `lib/revalidate.ts`; `prisma` from `lib/db.ts`.
- Produces: `createCommitmentAction(prevState: ActionFormState, formData: FormData): Promise<ActionFormState>` — Task 5's Drawer binds directly to this (no bound id, unlike `payCommitmentAction`). Form field names it reads from `FormData`: `name`, `financialBoxId`, `monthlyAmount`, `startDate`, `endDate`, `dueDay`, `description`.

- [ ] **Step 1: Add `/commitments` to `revalidateFinancialViews`**

Read `lib/revalidate.ts` first — it currently revalidates `/boxes`, each `/boxes/${boxId}`, `/dashboard`, `/income`, `/expenses`. Add one line:

```ts
import { revalidatePath } from "next/cache";

export function revalidateFinancialViews(boxIds: string[]) {
  revalidatePath("/boxes");
  for (const boxId of boxIds) {
    revalidatePath(`/boxes/${boxId}`);
  }
  revalidatePath("/dashboard");
  revalidatePath("/income");
  revalidatePath("/expenses");
  revalidatePath("/commitments");
}
```

- [ ] **Step 2: Write the failing tests for `createCommitmentAction`**

Create `lib/commitments/actions.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createCommitmentAction } from "./actions";

async function createTestUser(email = "commitments-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function commitmentFormData(fields: {
  name: string;
  financialBoxId: string;
  monthlyAmount: string;
  startDate: string;
  endDate: string;
  dueDay: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("name", fields.name);
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("monthlyAmount", fields.monthlyAmount);
  fd.set("startDate", fields.startDate);
  fd.set("endDate", fields.endDate);
  fd.set("dueDay", fields.dueDay);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createCommitmentAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "0" },
    });
    return { user, box };
  }

  it("creates a commitment and generates one payment per month in range", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "15",
      }),
    );

    expect(result).toBeUndefined();
    const commitment = await prisma.commitment.findFirstOrThrow({ where: { financialBoxId: box.id } });
    const payments = await prisma.commitmentPayment.findMany({
      where: { commitmentId: commitment.id },
      orderBy: { dueDate: "asc" },
    });
    expect(payments).toHaveLength(3);
    expect(payments.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual([
      "2026-01-15",
      "2026-02-15",
      "2026-03-15",
    ]);
    expect(payments.every((p) => p.status === "PENDING")).toBe(true);
    expect(payments.every((p) => p.amount.toString() === "250")).toBe(true);
  });

  it("excludes a due date that falls before the commitment's start date", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Internet",
        financialBoxId: box.id,
        monthlyAmount: "25.000",
        startDate: "2026-01-15",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result).toBeUndefined();
    const commitment = await prisma.commitment.findFirstOrThrow({ where: { financialBoxId: box.id } });
    const payments = await prisma.commitmentPayment.findMany({
      where: { commitmentId: commitment.id },
      orderBy: { dueDate: "asc" },
    });
    // Jan-01 falls before the Jan-15 start date, so it's excluded — first row is Feb-01.
    expect(payments.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual(["2026-02-01", "2026-03-01"]);
  });

  it("rejects a date range too short to generate any payment", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Short",
        financialBoxId: box.id,
        monthlyAmount: "10.000",
        startDate: "2026-01-01",
        endDate: "2026-01-20",
        dueDay: "25",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects a start date after the end date", async () => {
    const { box } = await setup();

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Bad range",
        financialBoxId: box.id,
        monthlyAmount: "10.000",
        startDate: "2026-03-01",
        endDate: "2026-01-01",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("refuses to create a commitment against a box owned by a different user", async () => {
    const { box } = await setup();
    const attacker = await createTestUser("attacker-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.commitment.findFirst({ where: { financialBoxId: box.id } })).resolves.toBeNull();
  });

  it("does not change the box's balance at creation time", async () => {
    const { box } = await setup();

    await createCommitmentAction(
      undefined,
      commitmentFormData({
        name: "Rent",
        financialBoxId: box.id,
        monthlyAmount: "250.000",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        dueDay: "1",
      }),
    );

    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("0");
    expect(unchanged.totalExpenses.toString()).toBe("0");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/commitments/actions.test.ts`
Expected: FAIL — `./actions` module not found.

- [ ] **Step 3: Implement `createCommitmentAction`**

Create `lib/commitments/actions.ts`:

```ts
"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const commitmentSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    financialBoxId: z.string().min(1, "Select a financial box"),
    monthlyAmount: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
    startDate: z.string().min(1, "Start date is required"),
    endDate: z.string().min(1, "End date is required"),
    dueDay: z.coerce
      .number()
      .int()
      .min(1, "Due day must be between 1 and 28")
      .max(28, "Due day must be between 1 and 28"),
    description: z.string().trim().optional(),
  })
  .refine((data) => new Date(data.startDate) <= new Date(data.endDate), {
    message: "Start date must be before end date",
    path: ["endDate"],
  });

function monthlyDueDates(startDate: Date, endDate: Date, dueDay: number): Date[] {
  const dates: Date[] = [];
  let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
  const last = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1));

  while (cursor.getTime() <= last.getTime()) {
    const due = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), dueDay));
    if (due.getTime() >= startDate.getTime() && due.getTime() <= endDate.getTime()) {
      dates.push(due);
    }
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }

  return dates;
}

export async function createCommitmentAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = commitmentSchema.safeParse({
    name: formData.get("name"),
    financialBoxId: formData.get("financialBoxId"),
    monthlyAmount: formData.get("monthlyAmount"),
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
    dueDay: formData.get("dueDay"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const monthlyAmount = new Prisma.Decimal(parsed.data.monthlyAmount);
  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);
  const dueDates = monthlyDueDates(startDate, endDate, parsed.data.dueDay);
  if (dueDates.length === 0) {
    return {
      error: "This date range and due day would generate no payments — adjust the due day or extend the end date",
    };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const commitment = await tx.commitment.create({
        data: {
          userId,
          financialBoxId: box.id,
          name: parsed.data.name,
          monthlyAmount,
          startDate,
          endDate,
          dueDay: parsed.data.dueDay,
          description: parsed.data.description,
        },
      });

      await tx.commitmentPayment.createMany({
        data: dueDates.map((dueDate) => ({
          commitmentId: commitment.id,
          financialBoxId: box.id,
          amount: monthlyAmount,
          dueDate,
          status: "PENDING" as const,
        })),
      });
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews([parsed.data.financialBoxId]);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/commitments/actions.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (baseline 90 + 7 new = 97), no type errors, build succeeds.

- [ ] **Step 6: Commit**

```bash
git add lib/commitments/actions.ts lib/commitments/actions.test.ts lib/revalidate.ts
git commit -m "feat: add createCommitmentAction with upfront monthly payment generation"
```

---

### Task 2: `payCommitmentAction` — atomic pay, closing both the double-pay and balance races

**Files:**
- Modify: `lib/commitments/actions.ts` (append)
- Modify: `lib/commitments/actions.test.ts` (append)

**Interfaces:**
- Consumes: same shared modules as Task 1.
- Produces: `payCommitmentAction(commitmentPaymentId: string, prevState: ActionFormState, formData: FormData): Promise<ActionFormState>`. Task 4's Pay button binds the first argument: `payCommitmentAction.bind(null, paymentId)` — matching `archiveBoxAction`'s exact bound-id pattern in `lib/boxes/actions.ts`.

**Design note on ordering (why this differs slightly from the spec's literal code):** the spec's `payCommitmentAction` sketch only atomicized the balance check. Implementing it in detail surfaces a second race: two concurrent calls for the *same* `commitmentPaymentId` (e.g. a double-clicked Pay button) could both read `status === "PENDING"` before either commits, causing a double debit and two ledger rows for one bill. This task closes that race too, by atomically *claiming* the payment (`status: PENDING` → `PAID` via a guarded `updateMany`) before attempting the balance-guarded box update — if the balance update then fails, the whole `prisma.$transaction` throws and the payment's claim rolls back with it, so a failed pay attempt leaves the payment exactly as `PENDING` as before.

- [ ] **Step 1: Write the failing tests for `payCommitmentAction`**

Append to `lib/commitments/actions.test.ts` (add `payCommitmentAction` to the existing import line: `import { createCommitmentAction, payCommitmentAction } from "./actions";`):

```ts
function payFormData() {
  return new FormData();
}

describe("payCommitmentAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser("pay-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "100.000" },
    });
    const commitment = await prisma.commitment.create({
      data: {
        userId: user.id,
        financialBoxId: box.id,
        name: "Internet",
        monthlyAmount: "25.000",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-12-31"),
        dueDay: 5,
      },
    });
    const payment = await prisma.commitmentPayment.create({
      data: {
        commitmentId: commitment.id,
        financialBoxId: box.id,
        amount: "25.000",
        dueDate: new Date("2026-08-05"),
        status: "PENDING",
      },
    });
    return { user, box, commitment, payment };
  }

  it("pays a pending commitment, debits the box, and records a ledger transaction", async () => {
    const { box, payment } = await setup();

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("75");
    expect(updatedBox.totalExpenses.toString()).toBe("25");
    const updatedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(updatedPayment.status).toBe("PAID");
    expect(updatedPayment.paymentDate).not.toBeNull();
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "COMMITMENT_PAYMENT" },
    });
    expect(transaction).toMatchObject({ direction: "OUT" });
    expect(transaction.referenceId).toBe(payment.id);
  });

  it("rejects a payment that would exceed the box's balance, leaving the payment PENDING", async () => {
    const { box, payment } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { currentBalance: "10.000" } });

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("10");
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("rejects paying an already-paid commitment payment", async () => {
    const { payment } = await setup();
    await payCommitmentAction(payment.id, undefined, payFormData());

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
  });

  it("rejects paying against an archived box, leaving the payment PENDING", async () => {
    const { box, payment } = await setup();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("refuses to pay a commitment payment owned by a different user", async () => {
    const { payment } = await setup();
    const attacker = await createTestUser("attacker-pay-commitments@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await payCommitmentAction(payment.id, undefined, payFormData());

    expect(result?.error).toBeTruthy();
    const unchangedPayment = await prisma.commitmentPayment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(unchangedPayment.status).toBe("PENDING");
  });

  it("only allows one of two concurrent pay attempts on the same payment to succeed", async () => {
    const { box, payment } = await setup();

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      payCommitmentAction(payment.id, undefined, payFormData()),
      payCommitmentAction(payment.id, undefined, payFormData()),
    ]);

    const results = [resultA, resultB];
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(results.filter((r) => r?.error)).toHaveLength(1);

    const finalBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(finalBox.currentBalance.toString()).toBe("75");
    const transactionCount = await prisma.financialTransaction.count({
      where: { financialBoxId: box.id, transactionType: "COMMITMENT_PAYMENT" },
    });
    expect(transactionCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/commitments/actions.test.ts`
Expected: FAIL — `payCommitmentAction` is not exported.

- [ ] **Step 3: Implement `payCommitmentAction`**

Append to `lib/commitments/actions.ts`:

```ts
export async function payCommitmentAction(
  commitmentPaymentId: string,
  _prevState: ActionFormState,
  _formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.commitmentPayment.findFirst({
        where: { id: commitmentPaymentId, commitment: { userId } },
        include: { commitment: true },
      });
      if (!payment) throw new Error("Commitment payment not found");

      const paymentDate = new Date();
      const claimResult = await tx.commitmentPayment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "PAID", paymentDate },
      });
      if (claimResult.count === 0) {
        throw new Error("This payment has already been paid");
      }

      const updateResult = await tx.financialBox.updateMany({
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
      if (updateResult.count === 0) {
        throw new Error("This box doesn't have enough balance for this commitment payment");
      }

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: payment.financialBoxId,
          transactionType: "COMMITMENT_PAYMENT",
          amount: payment.amount,
          direction: "OUT",
          referenceType: "CommitmentPayment",
          referenceId: payment.id,
          description: `${payment.commitment.name} payment`,
          transactionDate: paymentDate,
        },
      });

      affectedBoxId = payment.financialBoxId;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : []);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/commitments/actions.test.ts`
Expected: PASS (13 tests total: 7 from Task 1 + 6 from this task).

- [ ] **Step 5: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (baseline 90 + 13 new = 103), no type errors, build succeeds.

- [ ] **Step 6: Commit**

```bash
git add lib/commitments/actions.ts lib/commitments/actions.test.ts
git commit -m "feat: add payCommitmentAction, closing the double-pay and balance races atomically"
```

---

### Task 3: `SegmentedTabs` UI primitive

**Files:**
- Create: `components/ui/segmented-tabs.tsx`
- Create: `components/ui/segmented-tabs.test.tsx`

**Interfaces:**
- Consumes: nothing project-specific (plain React).
- Produces: `SegmentedTabs({ tabs, value, onChange, className? })` where `tabs: { value: string; label: string }[]`, `value: string`, `onChange: (value: string) => void`. Task 4 imports this as `import { SegmentedTabs } from "@/components/ui/segmented-tabs"`.

This is a controlled, non-routing tab switcher — distinct from the existing `TabNav` (`components/ui/tab-nav.tsx`), which renders `<Link>`s for route-based navigation (the app shell's Dashboard/Boxes/Income/… top nav) and has no `value`/`onChange` mode. The Commitments screen's "This month & upcoming / Payment history" subnav switches in-page state, not routes, so it needs its own small component rather than overloading `TabNav`'s interface or its one existing consumer.

- [ ] **Step 1: Write the failing test**

Create `components/ui/segmented-tabs.test.tsx`:

```tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SegmentedTabs } from "./segmented-tabs";

describe("SegmentedTabs", () => {
  it("renders a tab per entry, marks the active one, and calls onChange when clicked", async () => {
    const onChange = vi.fn();
    render(
      <SegmentedTabs
        tabs={[
          { value: "upcoming", label: "This month & upcoming" },
          { value: "history", label: "Payment history" },
        ]}
        value="upcoming"
        onChange={onChange}
      />,
    );

    const upcomingTab = screen.getByRole("tab", { name: "This month & upcoming" });
    const historyTab = screen.getByRole("tab", { name: "Payment history" });
    expect(upcomingTab).toHaveAttribute("aria-selected", "true");
    expect(historyTab).toHaveAttribute("aria-selected", "false");

    await userEvent.click(historyTab);
    expect(onChange).toHaveBeenCalledWith("history");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run components/ui/segmented-tabs.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `SegmentedTabs`**

Create `components/ui/segmented-tabs.tsx`:

```tsx
"use client";

export interface SegmentedTab {
  value: string;
  label: string;
}

export function SegmentedTabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: SegmentedTab[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={["flex items-center gap-1", className ?? ""].join(" ")}>
      {tabs.map((tab) => {
        const isActive = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.value)}
            className={[
              "rounded-lg px-3 py-2 text-[15px] font-medium transition-colors",
              isActive ? "bg-black text-white" : "text-text-secondary hover:bg-gray-100",
            ].join(" ")}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run components/ui/segmented-tabs.test.tsx`
Expected: PASS.

- [ ] **Step 5: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (baseline 103 + 1 new = 104), no type errors, build succeeds.

- [ ] **Step 6: Commit**

```bash
git add components/ui/segmented-tabs.tsx components/ui/segmented-tabs.test.tsx
git commit -m "feat: add SegmentedTabs primitive for in-page controlled tab switching"
```

---

### Task 4: Commitments screen — stats, tabs, table, Pay wired; "Create commitment" inert

**Files:**
- Create: `components/commitments/commitments-client.tsx`
- Modify: `app/(app)/commitments/page.tsx` (currently a stub: `export default function CommitmentsPage() { return <p>...</p>; }`)

**Interfaces:**
- Consumes: `payCommitmentAction` from `lib/commitments/actions.ts` (Task 2); `SegmentedTabs` from `components/ui/segmented-tabs.tsx` (Task 3); `ActionFormState`, `ErrorBanner`, `EmptyState`, `Button`, `useToast`, `useActionSuccess`, `formatAmount`, `formatDate` — all pre-existing shared modules.
- Produces: `CommitmentsClient({ commitments, payments }: { commitments: CommitmentListItem[]; payments: CommitmentPaymentListItem[] })` and the exported types `CommitmentListItem { id, name, startDate, endDate }` and `CommitmentPaymentListItem { id, commitmentName, dueDay, financialBoxId, boxName, dueDate, amount, status: "PENDING" | "PAID", paymentDate }`. Task 5 imports both types and adds an `activeBoxes` prop plus the "Create commitment" Drawer wiring — purely additive, nothing in this task's code is renamed or removed by Task 5.

The "Create commitment" header button and the true-empty-state's CTA are both rendered **inert** (no `onClick`) in this task — Task 5 wires them, mirroring the exact split used in Phase 3 (Tasks 7 then 8/9 for Expenses) so each task's diff stays independently reviewable.

- [ ] **Step 1: Implement `CommitmentsClient`**

Create `components/commitments/commitments-client.tsx`:

```tsx
"use client";

import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useToast } from "@/components/ui/toast";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { payCommitmentAction } from "@/lib/commitments/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export interface CommitmentListItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
}

export interface CommitmentPaymentListItem {
  id: string;
  commitmentName: string;
  dueDay: number;
  financialBoxId: string;
  boxName: string;
  dueDate: string;
  amount: string;
  status: "PENDING" | "PAID";
  paymentDate: string | null;
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
}

function PayButton({ paymentId }: { paymentId: string }) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    payCommitmentAction.bind(null, paymentId),
    undefined,
  );
  const { show } = useToast();
  useActionSuccess(pending, Boolean(state?.error), () => show("Payment recorded"));

  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Paying…" : "Pay"}
      </Button>
      {state?.error ? <ErrorBanner message={state.error} /> : null}
    </form>
  );
}

export function CommitmentsClient({
  commitments,
  payments,
}: {
  commitments: CommitmentListItem[];
  payments: CommitmentPaymentListItem[];
}) {
  const [tab, setTab] = useState("upcoming");
  const today = useMemo(() => new Date(), []);

  const stats = useMemo(() => {
    const activeCommitments = commitments.filter(
      (c) => new Date(c.startDate) <= today && today <= new Date(c.endDate),
    ).length;

    const thisMonthKey = monthKey(today);
    const dueThisMonth = payments.filter((p) => monthKey(new Date(p.dueDate)) === thisMonthKey);
    const dueThisMonthTotal = dueThisMonth.reduce((sum, p) => sum + Number(p.amount), 0);
    const paidThisMonthTotal = dueThisMonth
      .filter((p) => p.status === "PAID")
      .reduce((sum, p) => sum + Number(p.amount), 0);

    const overduePayments = payments.filter((p) => p.status === "PENDING" && new Date(p.dueDate) < today);
    const overdueTotal = overduePayments.reduce((sum, p) => sum + Number(p.amount), 0);

    return {
      activeCommitments,
      dueThisMonthTotal,
      paidThisMonthTotal,
      overdueCount: overduePayments.length,
      overdueTotal,
    };
  }, [commitments, payments, today]);

  const rows = useMemo(() => {
    if (tab === "upcoming") {
      return payments
        .filter((p) => p.status === "PENDING")
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    }
    return payments
      .filter((p) => p.status === "PAID")
      .sort(
        (a, b) =>
          new Date(b.paymentDate ?? b.dueDate).getTime() - new Date(a.paymentDate ?? a.dueDate).getTime(),
      );
  }, [payments, tab]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Commitments</h1>
          <p className="mt-1 text-text-secondary">Recurring monthly obligations, tracked to payment.</p>
        </div>
        <Button>Create commitment</Button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Active commitments</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{stats.activeCommitments}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Due this month</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.dueThisMonthTotal)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Paid this month</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.paidThisMonthTotal)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Overdue</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.overdueTotal)}</div>
          <div className="mt-1 text-sm text-text-secondary">{stats.overdueCount} payment(s)</div>
        </div>
      </div>

      <SegmentedTabs
        tabs={[
          { value: "upcoming", label: "This month & upcoming" },
          { value: "history", label: "Payment history" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {payments.length === 0 ? (
        <EmptyState icon="calendar" message="No commitments yet" action={<Button>Create commitment</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="calendar"
          message={tab === "upcoming" ? "Nothing due right now" : "No payments recorded yet"}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[1.4fr_1fr_120px_130px_120px_110px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Commitment</span>
            <span>Financial box</span>
            <span>Due</span>
            <span className="text-right">Amount</span>
            <span>Status</span>
            <span></span>
          </div>
          {rows.map((payment) => {
            const isOverdue = payment.status === "PENDING" && new Date(payment.dueDate) < today;
            return (
              <div
                key={payment.id}
                className="grid grid-cols-[1.4fr_1fr_120px_130px_120px_110px] items-center gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
              >
                <div>
                  <div className="font-semibold text-text-strong">{payment.commitmentName}</div>
                  <div className="text-xs text-text-secondary">Due day {payment.dueDay}</div>
                </div>
                <span className="text-text-body">{payment.boxName}</span>
                <span className="text-text-secondary">{formatDate(payment.dueDate, "short")}</span>
                <span className="text-right tabular-nums font-semibold text-text-strong">
                  {formatAmount(payment.amount)}
                </span>
                <div>
                  {payment.status === "PAID" ? (
                    <span className="text-xs font-semibold uppercase tracking-label text-text-muted">
                      Paid {payment.paymentDate ? formatDate(payment.paymentDate, "short") : ""}
                    </span>
                  ) : isOverdue ? (
                    <span className="text-xs font-bold uppercase tracking-label text-red-600">Overdue</span>
                  ) : (
                    <span className="text-xs font-semibold uppercase tracking-label text-text-body">Pending</span>
                  )}
                </div>
                <div className="flex justify-end">
                  {payment.status === "PENDING" ? <PayButton paymentId={payment.id} /> : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Implement the page**

Replace `app/(app)/commitments/page.tsx` entirely:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import {
  CommitmentsClient,
  type CommitmentListItem,
  type CommitmentPaymentListItem,
} from "@/components/commitments/commitments-client";

export default async function CommitmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [commitments, payments] = await Promise.all([
    prisma.commitment.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId } },
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: { commitment: true, financialBox: true },
    }),
  ]);

  const commitmentItems: CommitmentListItem[] = commitments.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate.toISOString(),
    endDate: c.endDate.toISOString(),
  }));

  const paymentItems: CommitmentPaymentListItem[] = payments.map((p) => ({
    id: p.id,
    commitmentName: p.commitment.name,
    dueDay: p.commitment.dueDay,
    financialBoxId: p.financialBoxId,
    boxName: p.financialBox.name,
    dueDate: p.dueDate.toISOString(),
    amount: String(p.amount),
    status: p.status,
    paymentDate: p.paymentDate ? p.paymentDate.toISOString() : null,
  }));

  return <CommitmentsClient commitments={commitmentItems} payments={paymentItems} />;
}
```

- [ ] **Step 3: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (104, unchanged — this task adds no new automated tests, matching the established convention that `*-client.tsx` screen components are verified manually, not unit-tested; see `ExpensesClient`/`IncomeClient`/`BoxDetailClient`, none of which have a dedicated test file), no type errors, build succeeds.

- [ ] **Step 4: Manually verify in a browser**

Start the dev server (`npm run dev`), sign in with the seeded user (`noura@example.com` / `password123`), and visit `/commitments`. Confirm:
- The 4 stats render plausible numbers against the seeded data (4 commitments: Rent, Internet, Phone bill, Car insurance).
- "This month & upcoming" shows PENDING rows sorted soonest-first, including at least one row rendered as "Overdue" in bold red (the seed data deliberately includes an overdue Internet payment).
- Switching to "Payment history" shows PAID rows sorted most-recent-first.
- Clicking "Pay" on a PENDING row succeeds, the row moves to "Payment history" after the page revalidates, and the row's box balance decreases (spot-check via `/boxes`).
- The "Create commitment" button is present but does nothing yet (expected — Task 5 wires it).

- [ ] **Step 5: Commit**

```bash
git add components/commitments/commitments-client.tsx "app/(app)/commitments/page.tsx"
git commit -m "feat: add Commitments screen with stats, tabs, and Pay wired"
```

---

### Task 5: "Create commitment" Drawer

**Files:**
- Create: `components/commitments/create-commitment-drawer.tsx`
- Modify: `components/commitments/commitments-client.tsx` (additive changes only)
- Modify: `app/(app)/commitments/page.tsx` (additive changes only)

**Interfaces:**
- Consumes: `createCommitmentAction` from `lib/commitments/actions.ts` (Task 1); `Drawer`, `Select`, `ErrorBanner`, `useToast`, `useActionSuccess` — all pre-existing shared modules; `CommitmentListItem`/`CommitmentPaymentListItem` types and the `CommitmentsClient` component from Task 4 (extended here, not replaced).
- Produces: `CreateCommitmentDrawer({ open, onClose, activeBoxes }: { open: boolean; onClose: () => void; activeBoxes: { id: string; name: string }[] })`.

This task's changes to `commitments-client.tsx` and `page.tsx` are purely additive — nothing Task 4 established (stats, tabs, table, `PayButton`) is renamed, removed, or restructured.

- [ ] **Step 1: Implement `CreateCommitmentDrawer`**

Create `components/commitments/create-commitment-drawer.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createCommitmentAction } from "@/lib/commitments/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function CreateCommitmentDrawer({
  open,
  onClose,
  activeBoxes,
}: {
  open: boolean;
  onClose: () => void;
  activeBoxes: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createCommitmentAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Commitment created");
    onClose();
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create commitment"
      subtitle="Schedule a recurring monthly obligation"
    >
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">Name</span>
          <input
            name="name"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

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
            Monthly amount (KWD)
          </span>
          <input
            name="monthlyAmount"
            type="number"
            step="0.001"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Start date
          </span>
          <input
            name="startDate"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            End date
          </span>
          <input
            name="endDate"
            type="date"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Due day of month
          </span>
          <input
            name="dueDay"
            type="number"
            min={1}
            max={28}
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
            {pending ? "Creating…" : "Create commitment"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire the Drawer into `commitments-client.tsx`**

Make these additive edits to `components/commitments/commitments-client.tsx`:

1. Add to the imports: `import { useState } from "react";` is already imported (via `useActionState, useMemo, useState` from Task 4) — no change needed there. Add: `import { CreateCommitmentDrawer } from "./create-commitment-drawer";`
2. Change the component's prop type to accept `activeBoxes`:
   ```tsx
   export function CommitmentsClient({
     commitments,
     payments,
     activeBoxes,
   }: {
     commitments: CommitmentListItem[];
     payments: CommitmentPaymentListItem[];
     activeBoxes: { id: string; name: string }[];
   }) {
   ```
3. Add drawer-open state alongside the existing `tab` state: `const [createOpen, setCreateOpen] = useState(false);`
4. Change the header button from `<Button>Create commitment</Button>` to `<Button onClick={() => setCreateOpen(true)}>Create commitment</Button>`.
5. Change the true-empty-state's action from `<Button>Create commitment</Button>` to `<Button onClick={() => setCreateOpen(true)}>Create commitment</Button>`.
6. Add the Drawer's render, just before the component's closing `</div>`:
   ```tsx
   <CreateCommitmentDrawer open={createOpen} onClose={() => setCreateOpen(false)} activeBoxes={activeBoxes} />
   ```

Nothing else in the file changes — the stats `useMemo`, the tabs, the table, and `PayButton` are untouched.

- [ ] **Step 3: Wire `activeBoxes` into the page**

Make this additive edit to `app/(app)/commitments/page.tsx`:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import {
  CommitmentsClient,
  type CommitmentListItem,
  type CommitmentPaymentListItem,
} from "@/components/commitments/commitments-client";

export default async function CommitmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [commitments, payments, activeBoxes] = await Promise.all([
    prisma.commitment.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId } },
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
      take: 500,
      include: { commitment: true, financialBox: true },
    }),
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { name: "asc" } }),
  ]);

  const commitmentItems: CommitmentListItem[] = commitments.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate.toISOString(),
    endDate: c.endDate.toISOString(),
  }));

  const paymentItems: CommitmentPaymentListItem[] = payments.map((p) => ({
    id: p.id,
    commitmentName: p.commitment.name,
    dueDay: p.commitment.dueDay,
    financialBoxId: p.financialBoxId,
    boxName: p.financialBox.name,
    dueDate: p.dueDate.toISOString(),
    amount: String(p.amount),
    status: p.status,
    paymentDate: p.paymentDate ? p.paymentDate.toISOString() : null,
  }));

  return (
    <CommitmentsClient
      commitments={commitmentItems}
      payments={paymentItems}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
}
```

(Only the `activeBoxes` query, the new import, and the new prop passed to `<CommitmentsClient>` are new — everything else is unchanged from Task 4.)

- [ ] **Step 4: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (104, unchanged — no new automated tests for this Drawer either, matching the established convention that no Drawer in the codebase has a dedicated component test file; `BoxFormDrawer`, `AddIncomeDrawer`, `ExpenseCategoryDrawer`, `AddExpenseDrawer` all rely on their Server Action's own test coverage instead), no type errors, build succeeds.

- [ ] **Step 5: Manually verify in a browser**

With the dev server running, visit `/commitments` and:
- Click "Create commitment", fill in a new commitment (e.g. name "Gym membership", an active box, monthly amount, a start/end date a few months apart, a due day), submit.
- Confirm the Drawer closes, a "Commitment created" toast appears, and the new commitment's generated payment rows appear in "This month & upcoming" (or "Payment history" if the due dates are all in the past).
- Try submitting with a due-day/date-range combination that generates zero payments (e.g. start and end date both within the same few days, due day outside that window) and confirm the friendly rejection renders via the error banner, with no commitment created.
- Confirm the box picker excludes any archived box (e.g. "Travel" from the seed data).

- [ ] **Step 6: Commit**

```bash
git add components/commitments/create-commitment-drawer.tsx components/commitments/commitments-client.tsx "app/(app)/commitments/page.tsx"
git commit -m "feat: wire Create commitment Drawer into the Commitments screen"
```
