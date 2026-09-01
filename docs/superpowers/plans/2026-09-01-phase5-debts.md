# Phase 5: Debts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the write path (create debt, record payment) and the two dedicated screens (`/debts` list, `/debts/[debtId]` detail) for the Debts module — the `Debt`/`DebtPayment` schema, seed data, and read-only consumer (Dashboard's "Debt overview") already exist from Phase 0/1.

**Architecture:** `lib/debts/actions.ts` holds `createDebtAction` (no box, no balance change — a debt only records an obligation) and `recordDebtPaymentAction` (direction-dependent box effect confirmed from the Phase 0 seed script's own logic: `I_OWE` debits the box, `OWED_TO_ME` credits it — plus an atomic-conditional guard on `Debt.remainingAmount` built in from day one, applying the lesson from Phase 3/4's reactive race fixes proactively). The screens follow the exact "fetch once server-side, filter/derive client-side" pattern already used by Commitments, reusing the `SegmentedTabs` primitive built in Phase 4 for the "I owe / Owed to me" tabs.

**Tech Stack:** Next.js 16 App Router, Prisma 7 (`@prisma/adapter-pg`), React 19.2 (`useActionState`), Tailwind v4, Vitest + a real Postgres test database.

**Spec:** `docs/superpowers/specs/2026-09-01-phase5-debts-design.md` (addendum to `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md`, the master spec).

## Global Constraints

- Every Server Action re-derives `userId` via the shared `requireUserId()` (`lib/auth/require-user-id.ts`) — never trust a client-supplied user id.
- Every Server Action returns the shared `ActionFormState` (`lib/auth/action-form-state.ts`) — never a new local form-state type.
- `Prisma.Decimal` for all money arithmetic — never native floats in a Server Action.
- Nothing is ever hard-deleted from ledger/history tables (`Debt`, `DebtPayment`, `FinancialTransaction`).
- A balance-changing mutation on `FinancialBox.currentBalance` or `Debt.remainingAmount` must use an atomic conditional `updateMany` (`where: { ..., <field>: { gte: amount } }`, checking `result.count === 0`) — never a separate read-then-write — per the money-correctness precedent established in Phase 3 and reused in Phase 4.
- **Direction-dependent box effect** (confirmed from `prisma/seed.ts`'s own `isCredit = direction === "OWED_TO_ME"` logic, the authoritative precedent): an `I_OWE` debt payment debits the box (balance-guarded, `totalExpenses` incremented); an `OWED_TO_ME` debt payment credits the box (plain atomic increment, no guard needed, `totalIncome` incremented).
- A debt payment exceeding `Debt.remainingAmount` is rejected outright — no partial application, no overpayment.
- Every date renders via `formatDate` (`lib/dates.ts`) — never a raw `toLocaleDateString`. Every money amount renders via `formatAmount` (`lib/money.ts`), using its `{ signed: true }` option for ledger-style rows (matching `BoxDetailClient`'s existing convention).
- Debt status (`Active` / `Partially Paid` / `Fully Paid` / `Overdue`) is never stored — always derived at read time: `Fully Paid` if `remainingAmount` is zero; else `Overdue` if `dueDate` is set and past; else `Partially Paid` if `remainingAmount < originalAmount`; else `Active`. This reuses the same literal instant-comparison already used by Commitments/Dashboard for their own "Overdue" — the known nuance (fires the instant a date's UTC-midnight timestamp passes, not after a full Kuwait calendar day) is explicitly NOT being fixed in this phase, per the approved spec decision.
- No edit or delete for `Debt` in this phase (the PRD's Debt sections describe only create and payment; the mock's screens have no edit/delete affordance).
- "Record payment" opens a Drawer (unlike Commitments' plain-button "Pay") — a debt payment genuinely needs fields (box, amount, date), unlike Commitments' fully-pre-determined installment.
- Work happens directly on `main`, no worktree (standing project-wide decision from Phase 0, not re-asked per phase).

---

### Task 1: `createDebtAction` + `revalidateFinancialViews` extension

**Files:**
- Create: `lib/debts/actions.ts`
- Create: `lib/debts/actions.test.ts`
- Modify: `lib/revalidate.ts`

**Interfaces:**
- Consumes: `requireUserId()`, `ActionFormState`, `prisma` from `lib/db.ts`.
- Produces: `createDebtAction(prevState: ActionFormState, formData: FormData): Promise<ActionFormState>` — Task 4's Drawer binds directly to this (no bound id). Form field names: `name`, `direction`, `personName`, `originalAmount`, `startDate`, `dueDate`, `installmentAmount`, `description`. Also produces the extended `revalidateFinancialViews(boxIds: string[], debtIds: string[] = [])` signature — Task 2 (and no other existing call site) needs the new second parameter; every existing call site elsewhere in the codebase (Boxes/Income/Expenses/Commitments) keeps compiling unchanged since `debtIds` defaults to `[]`.

- [ ] **Step 1: Extend `revalidateFinancialViews`**

Read `lib/revalidate.ts` first — it currently revalidates `/boxes`, each `/boxes/${boxId}`, `/dashboard`, `/income`, `/expenses`, `/commitments`. Replace its contents with:

```ts
import { revalidatePath } from "next/cache";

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

- [ ] **Step 2: Write the failing tests for `createDebtAction`**

Create `lib/debts/actions.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { auth } from "@/auth";
import { createDebtAction } from "./actions";

async function createTestUser(email = "debts-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function debtFormData(fields: {
  name: string;
  direction: string;
  personName: string;
  originalAmount: string;
  startDate: string;
  dueDate?: string;
  installmentAmount?: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("name", fields.name);
  fd.set("direction", fields.direction);
  fd.set("personName", fields.personName);
  fd.set("originalAmount", fields.originalAmount);
  fd.set("startDate", fields.startDate);
  if (fields.dueDate) fd.set("dueDate", fields.dueDate);
  if (fields.installmentAmount) fd.set("installmentAmount", fields.installmentAmount);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("createDebtAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    return { user };
  }

  it("creates an I_OWE debt with remainingAmount equal to originalAmount", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Personal loan",
        direction: "I_OWE",
        personName: "Ahmed",
        originalAmount: "2000.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Personal loan" } });
    expect(debt.direction).toBe("I_OWE");
    expect(debt.originalAmount.toString()).toBe("2000");
    expect(debt.remainingAmount.toString()).toBe("2000");
  });

  it("creates an OWED_TO_ME debt", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Money lent to Sara",
        direction: "OWED_TO_ME",
        personName: "Sara",
        originalAmount: "500.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Money lent to Sara" } });
    expect(debt.direction).toBe("OWED_TO_ME");
    expect(debt.remainingAmount.toString()).toBe("500");
  });

  it("creates a debt with optional fields omitted", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "No frills debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "100.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "No frills debt" } });
    expect(debt.dueDate).toBeNull();
    expect(debt.installmentAmount).toBeNull();
    expect(debt.description).toBeNull();
  });

  it("stores dueDate and installmentAmount when provided", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Car loan",
        direction: "I_OWE",
        personName: "Gulf Bank",
        originalAmount: "5000.000",
        startDate: "2026-01-01",
        dueDate: "2028-01-01",
        installmentAmount: "150.000",
        description: "Monthly car payment",
      }),
    );

    expect(result).toBeUndefined();
    const debt = await prisma.debt.findFirstOrThrow({ where: { name: "Car loan" } });
    expect(debt.dueDate?.toISOString().slice(0, 10)).toBe("2028-01-01");
    expect(debt.installmentAmount?.toString()).toBe("150");
    expect(debt.description).toBe("Monthly car payment");
  });

  it("rejects an invalid direction", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Bad debt",
        direction: "SIDEWAYS",
        personName: "Someone",
        originalAmount: "100.000",
        startDate: "2026-01-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Bad debt" } })).resolves.toBeNull();
  });

  it("rejects a non-positive original amount", async () => {
    await setup();

    const result = await createDebtAction(
      undefined,
      debtFormData({
        name: "Zero debt",
        direction: "I_OWE",
        personName: "Someone",
        originalAmount: "0",
        startDate: "2026-01-01",
      }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debt.findFirst({ where: { name: "Zero debt" } })).resolves.toBeNull();
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run lib/debts/actions.test.ts`
Expected: FAIL — `./actions` module not found.

- [ ] **Step 4: Implement `createDebtAction`**

Create `lib/debts/actions.ts`:

```ts
"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth/require-user-id";
import type { ActionFormState } from "@/lib/auth/action-form-state";
import { revalidateFinancialViews } from "@/lib/revalidate";

const debtSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  direction: z.enum(["I_OWE", "OWED_TO_ME"], { message: "Choose a direction" }),
  personName: z.string().trim().min(1, "Person or organization is required"),
  originalAmount: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  startDate: z.string().min(1, "Start date is required"),
  dueDate: z.string().optional(),
  installmentAmount: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => v === undefined || v === "" || (!Number.isNaN(Number(v)) && Number(v) > 0),
      "Enter a valid installment amount",
    ),
  description: z.string().trim().optional(),
});

export async function createDebtAction(
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = debtSchema.safeParse({
    name: formData.get("name"),
    direction: formData.get("direction"),
    personName: formData.get("personName"),
    originalAmount: formData.get("originalAmount"),
    startDate: formData.get("startDate"),
    dueDate: formData.get("dueDate") || undefined,
    installmentAmount: formData.get("installmentAmount") || undefined,
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const originalAmount = new Prisma.Decimal(parsed.data.originalAmount);
  const installmentAmount =
    parsed.data.installmentAmount && parsed.data.installmentAmount !== ""
      ? new Prisma.Decimal(parsed.data.installmentAmount)
      : undefined;

  await prisma.debt.create({
    data: {
      userId,
      name: parsed.data.name,
      direction: parsed.data.direction,
      personName: parsed.data.personName,
      originalAmount,
      remainingAmount: originalAmount,
      installmentAmount,
      startDate: new Date(parsed.data.startDate),
      dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
      description: parsed.data.description,
    },
  });

  revalidateFinancialViews([]);
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run lib/debts/actions.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 6: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (106 baseline + 6 new = 112), no type errors, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add lib/debts/actions.ts lib/debts/actions.test.ts lib/revalidate.ts
git commit -m "feat: add createDebtAction, extend revalidateFinancialViews for debts"
```

---

### Task 2: `recordDebtPaymentAction` — direction-dependent box effect, atomic on both `Debt.remainingAmount` and the box

**Files:**
- Modify: `lib/debts/actions.ts` (append)
- Modify: `lib/debts/actions.test.ts` (append)

**Interfaces:**
- Consumes: same shared modules as Task 1.
- Produces: `recordDebtPaymentAction(debtId: string, prevState: ActionFormState, formData: FormData): Promise<ActionFormState>`. Task 6's Drawer binds the first argument: `recordDebtPaymentAction.bind(null, debtId)` — matching `payCommitmentAction`'s exact bound-id pattern from Phase 4.

**Design note:** this proactively applies the atomic-conditional-`updateMany` guard to `Debt.remainingAmount`, not just to the box — closing the same class of race Phase 3 (expense balance) and Phase 4 (commitment balance, then a second double-pay race found by its whole-branch review) both had to discover reactively. Here it's built in from the first implementation, not bolted on after a review finding it.

- [ ] **Step 1: Write the failing tests for `recordDebtPaymentAction`**

Append to `lib/debts/actions.test.ts` (add `recordDebtPaymentAction` to the existing import: `import { createDebtAction, recordDebtPaymentAction } from "./actions";`):

```ts
function paymentFormData(fields: {
  financialBoxId: string;
  amount: string;
  paymentDate: string;
  description?: string;
}) {
  const fd = new FormData();
  fd.set("financialBoxId", fields.financialBoxId);
  fd.set("amount", fields.amount);
  fd.set("paymentDate", fields.paymentDate);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("recordDebtPaymentAction", () => {
  afterEach(resetDb);

  async function setupIOwe() {
    const user = await createTestUser("iowe-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Commitments", currentBalance: "100.000" },
    });
    const debt = await prisma.debt.create({
      data: {
        userId: user.id,
        name: "Personal loan",
        direction: "I_OWE",
        personName: "Ahmed",
        originalAmount: "2000.000",
        remainingAmount: "2000.000",
        startDate: new Date("2026-01-01"),
      },
    });
    return { user, box, debt };
  }

  async function setupOwedToMe() {
    const user = await createTestUser("owedtome-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Daily Expenses", currentBalance: "100.000" },
    });
    const debt = await prisma.debt.create({
      data: {
        userId: user.id,
        name: "Money lent to Sara",
        direction: "OWED_TO_ME",
        personName: "Sara",
        originalAmount: "500.000",
        remainingAmount: "500.000",
        startDate: new Date("2026-01-01"),
      },
    });
    return { user, box, debt };
  }

  it("records an I_OWE payment: debits the box, decrements remainingAmount, records the ledger", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("40");
    expect(updatedBox.totalExpenses.toString()).toBe("60");
    const updatedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(updatedDebt.remainingAmount.toString()).toBe("1940");
    const payment = await prisma.debtPayment.findFirstOrThrow({ where: { debtId: debt.id } });
    expect(payment.amount.toString()).toBe("60");
    expect(payment.financialBoxId).toBe(box.id);
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "DEBT_PAYMENT" },
    });
    expect(transaction.direction).toBe("OUT");
    expect(transaction.referenceId).toBe(payment.id);
  });

  it("records an OWED_TO_ME payment: credits the box, decrements remainingAmount", async () => {
    const { box, debt } = await setupOwedToMe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "100.000", paymentDate: "2026-08-18" }),
    );

    expect(result).toBeUndefined();
    const updatedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updatedBox.currentBalance.toString()).toBe("200");
    expect(updatedBox.totalIncome.toString()).toBe("100");
    const updatedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(updatedDebt.remainingAmount.toString()).toBe("400");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id, transactionType: "DEBT_PAYMENT" },
    });
    expect(transaction.direction).toBe("IN");
  });

  it("rejects a payment exceeding the remaining balance of the debt", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "2500.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects a payment against a fully paid debt", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.debt.update({ where: { id: debt.id }, data: { remainingAmount: "0" } });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects an I_OWE payment that would exceed the box's balance", async () => {
    const { box, debt } = await setupIOwe();

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "150.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedBox = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchangedBox.currentBalance.toString()).toBe("100");
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
    await expect(prisma.debtPayment.findFirst({ where: { debtId: debt.id } })).resolves.toBeNull();
  });

  it("rejects an archived box", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.financialBox.update({ where: { id: box.id }, data: { status: "ARCHIVED" } });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("refuses to pay a debt owned by a different user", async () => {
    const { box, debt } = await setupIOwe();
    const attacker = await createTestUser("attacker-debts@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: box.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("refuses to use a box owned by a different user", async () => {
    const { debt } = await setupIOwe();
    const otherUser = await createTestUser("other-debts@example.com");
    const otherBox = await prisma.financialBox.create({
      data: { userId: otherUser.id, name: "Not mine", currentBalance: "500.000" },
    });

    const result = await recordDebtPaymentAction(
      debt.id,
      undefined,
      paymentFormData({ financialBoxId: otherBox.id, amount: "10.000", paymentDate: "2026-08-05" }),
    );

    expect(result?.error).toBeTruthy();
    const unchangedDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(unchangedDebt.remainingAmount.toString()).toBe("2000");
  });

  it("only allows one of two concurrent payments to succeed when only one fits the debt's remaining balance", async () => {
    const { box, debt } = await setupIOwe();
    await prisma.financialBox.update({ where: { id: box.id }, data: { currentBalance: "1000.000" } });
    await prisma.debt.update({ where: { id: debt.id }, data: { remainingAmount: "100.000" } });

    // Warm the connection pool so both concurrent calls interleave for real,
    // rather than serializing behind a cold connection handshake.
    await Promise.all([prisma.$queryRaw`SELECT 1`, prisma.$queryRaw`SELECT 1`]);

    const [resultA, resultB] = await Promise.all([
      recordDebtPaymentAction(
        debt.id,
        undefined,
        paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
      ),
      recordDebtPaymentAction(
        debt.id,
        undefined,
        paymentFormData({ financialBoxId: box.id, amount: "60.000", paymentDate: "2026-08-05" }),
      ),
    ]);

    const results = [resultA, resultB];
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(results.filter((r) => r?.error)).toHaveLength(1);

    const finalDebt = await prisma.debt.findUniqueOrThrow({ where: { id: debt.id } });
    expect(finalDebt.remainingAmount.toString()).toBe("40");
    const paymentCount = await prisma.debtPayment.count({ where: { debtId: debt.id } });
    expect(paymentCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/debts/actions.test.ts`
Expected: FAIL — `recordDebtPaymentAction` is not exported.

- [ ] **Step 3: Implement `recordDebtPaymentAction`**

Append to `lib/debts/actions.ts`:

```ts
const debtPaymentSchema = z.object({
  financialBoxId: z.string().min(1, "Select a financial box"),
  amount: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  paymentDate: z.string().min(1, "Payment date is required"),
  description: z.string().trim().optional(),
});

export async function recordDebtPaymentAction(
  debtId: string,
  _prevState: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const userId = await requireUserId();
  const parsed = debtPaymentSchema.safeParse({
    financialBoxId: formData.get("financialBoxId"),
    amount: formData.get("amount"),
    paymentDate: formData.get("paymentDate"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);
  let affectedBoxId: string | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      const debt = await tx.debt.findFirst({ where: { id: debtId, userId } });
      if (!debt) throw new Error("Debt not found");
      if (debt.remainingAmount.isZero()) throw new Error("This debt is already fully paid");
      if (amount.greaterThan(debt.remainingAmount)) {
        throw new Error("This payment exceeds the remaining balance of this debt");
      }

      const debtUpdateResult = await tx.debt.updateMany({
        where: { id: debtId, userId, remainingAmount: { gte: amount } },
        data: { remainingAmount: { decrement: amount } },
      });
      if (debtUpdateResult.count === 0) {
        throw new Error("This payment exceeds the remaining balance of this debt");
      }

      const box = await tx.financialBox.findFirst({
        where: { id: parsed.data.financialBoxId, userId, status: "ACTIVE" },
      });
      if (!box) throw new Error("Financial box not found");

      const isCredit = debt.direction === "OWED_TO_ME";
      const boxUpdateResult = await tx.financialBox.updateMany({
        where: {
          id: box.id,
          userId,
          status: "ACTIVE",
          ...(isCredit ? {} : { currentBalance: { gte: amount } }),
        },
        data: isCredit
          ? { currentBalance: { increment: amount }, totalIncome: { increment: amount } }
          : { currentBalance: { decrement: amount }, totalExpenses: { increment: amount } },
      });
      if (boxUpdateResult.count === 0) {
        throw new Error("This box doesn't have enough balance for this payment");
      }

      const payment = await tx.debtPayment.create({
        data: {
          debtId: debt.id,
          financialBoxId: box.id,
          amount,
          paymentDate: new Date(parsed.data.paymentDate),
          description: parsed.data.description,
        },
      });

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: box.id,
          transactionType: "DEBT_PAYMENT",
          amount,
          direction: isCredit ? "IN" : "OUT",
          referenceType: "DebtPayment",
          referenceId: payment.id,
          description: parsed.data.description ?? `${debt.name} payment`,
          transactionDate: new Date(parsed.data.paymentDate),
        },
      });

      affectedBoxId = box.id;
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxId ? [affectedBoxId] : [], [debtId]);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/debts/actions.test.ts`
Expected: PASS (15 tests total: 6 from Task 1 + 9 from this task).

- [ ] **Step 5: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (106 baseline + 15 new = 121), no type errors, build succeeds.

- [ ] **Step 6: Commit**

```bash
git add lib/debts/actions.ts lib/debts/actions.test.ts
git commit -m "feat: add recordDebtPaymentAction with direction-dependent box effect"
```

---

### Task 3: Debts list screen — stats, tabs, card grid; "Add debt" inert

**Files:**
- Create: `components/debts/debts-client.tsx`
- Modify: `app/(app)/debts/page.tsx` (currently a stub: `export default function DebtsPage() { return <p>...</p>; }`)

**Interfaces:**
- Consumes: `SegmentedTabs` from `components/ui/segmented-tabs.tsx` (Phase 4); `EmptyState`, `Button`, `formatAmount`, `formatDate` — all pre-existing shared modules.
- Produces: `DebtsClient({ debts }: { debts: DebtListItem[] })` and the exported type `DebtListItem { id, name, direction: "I_OWE" | "OWED_TO_ME", personName, originalAmount, remainingAmount, dueDate: string | null }`. Task 4 imports this type and adds the "Add debt" Drawer wiring — purely additive, nothing in this task's code is renamed or removed by Task 4.

The "Add debt" header button and the true-empty-state's CTA are both rendered **inert** (no `onClick`) in this task — Task 4 wires them, mirroring the exact split used in Phase 4 (Task 4 then Task 5 for Commitments) so each task's diff stays independently reviewable.

- [ ] **Step 1: Implement `DebtsClient`**

Create `components/debts/debts-client.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export interface DebtListItem {
  id: string;
  name: string;
  direction: "I_OWE" | "OWED_TO_ME";
  personName: string;
  originalAmount: string;
  remainingAmount: string;
  dueDate: string | null;
}

type DebtStatus = "Fully Paid" | "Overdue" | "Partially Paid" | "Active";

function debtStatus(debt: DebtListItem, today: Date): DebtStatus {
  if (Number(debt.remainingAmount) === 0) return "Fully Paid";
  if (debt.dueDate && new Date(debt.dueDate) < today) return "Overdue";
  if (Number(debt.remainingAmount) < Number(debt.originalAmount)) return "Partially Paid";
  return "Active";
}

export function DebtsClient({ debts }: { debts: DebtListItem[] }) {
  const [tab, setTab] = useState("i-owe");
  const today = useMemo(() => new Date(), []);

  const stats = useMemo(() => {
    const totalIOwe = debts
      .filter((d) => d.direction === "I_OWE")
      .reduce((sum, d) => sum + Number(d.remainingAmount), 0);
    const totalOwedToMe = debts
      .filter((d) => d.direction === "OWED_TO_ME")
      .reduce((sum, d) => sum + Number(d.remainingAmount), 0);
    const overdueCount = debts.filter((d) => debtStatus(d, today) === "Overdue").length;
    return { totalIOwe, totalOwedToMe, overdueCount };
  }, [debts, today]);

  const rows = useMemo(
    () => debts.filter((d) => (tab === "i-owe" ? d.direction === "I_OWE" : d.direction === "OWED_TO_ME")),
    [debts, tab],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Debts</h1>
          <p className="mt-1 text-text-secondary">Track what you owe and what's owed to you.</p>
        </div>
        <Button>Add debt</Button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total I owe</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.totalIOwe)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total owed to me</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{formatAmount(stats.totalOwedToMe)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Overdue</div>
          <div className="mt-2 text-heading font-bold tabular-nums">{stats.overdueCount}</div>
        </div>
      </div>

      <SegmentedTabs
        tabs={[
          { value: "i-owe", label: "I owe" },
          { value: "owed-to-me", label: "Owed to me" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {debts.length === 0 ? (
        <EmptyState icon="credit-card" message="No debts yet" action={<Button>Add debt</Button>} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="credit-card"
          message={tab === "i-owe" ? "No debts you owe" : "No debts owed to you"}
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-4">
          {rows.map((debt) => {
            const status = debtStatus(debt, today);
            const paid = Number(debt.originalAmount) - Number(debt.remainingAmount);
            const pct = Number(debt.originalAmount) > 0 ? (paid / Number(debt.originalAmount)) * 100 : 0;
            return (
              <Link
                key={debt.id}
                href={`/debts/${debt.id}`}
                className="rounded-2xl border border-border-subtle p-5 hover:bg-gray-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-text-strong">{debt.name}</div>
                    <div className="mt-0.5 text-sm text-text-secondary">{debt.personName}</div>
                  </div>
                  <span
                    className={
                      status === "Overdue"
                        ? "text-xs font-bold uppercase tracking-label text-red-600"
                        : "text-xs font-semibold uppercase tracking-label text-text-muted"
                    }
                  >
                    {status}
                  </span>
                </div>
                <div className="mt-4 text-[26px] font-extrabold tabular-nums text-text-strong">
                  {formatAmount(debt.remainingAmount)}
                </div>
                <div className="mt-1 text-sm text-text-secondary">
                  remaining of {formatAmount(debt.originalAmount)}
                </div>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-gray-150">
                  <div
                    className="h-1.5 rounded-full bg-black"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-sm text-text-secondary">
                  <span>{formatAmount(paid)} paid</span>
                  <span>{debt.dueDate ? formatDate(debt.dueDate, "short") : "No due date"}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
```

Note: `debtStatus` is a small pure function reimplemented in both this file and Task 5's `debt-detail-client.tsx` rather than extracted into a shared module — this matches the codebase's existing convention of each `*-client.tsx` recomputing its own small derived-state helpers independently (e.g. Commitments' stats `useMemo`, Expenses' category totals) rather than factoring out shared utilities for ~5-line pure functions used in only two places.

- [ ] **Step 2: Implement the page**

Replace `app/(app)/debts/page.tsx` entirely:

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { DebtsClient, type DebtListItem } from "@/components/debts/debts-client";

export default async function DebtsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const debts = await prisma.debt.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });

  const debtItems: DebtListItem[] = debts.map((d) => ({
    id: d.id,
    name: d.name,
    direction: d.direction,
    personName: d.personName,
    originalAmount: String(d.originalAmount),
    remainingAmount: String(d.remainingAmount),
    dueDate: d.dueDate ? d.dueDate.toISOString() : null,
  }));

  return <DebtsClient debts={debtItems} />;
}
```

- [ ] **Step 3: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (121, unchanged — this task adds no new automated tests, matching the established convention that `*-client.tsx` screen components are verified manually, not unit-tested), no type errors, build succeeds.

- [ ] **Step 4: Manually verify in a browser**

Start the dev server (`npm run dev`), sign in with the seeded user (`noura@example.com` / `password123`), and visit `/debts`. Confirm:
- The 3 stats render plausible numbers against the seeded data (4 debts: 2 `I_OWE` — Personal loan, Car loan; 2 `OWED_TO_ME` — Money lent to Sara, Money lent to Khalid).
- "I owe" tab shows the 2 `I_OWE` debts as cards; "Owed to me" shows the 2 `OWED_TO_ME` debts.
- Each card shows a plausible progress bar (partial payment already recorded in seed data for all 4) and a status badge.
- The "Add debt" button is present but does nothing yet (expected — Task 4 wires it).
- Clicking a card navigates to `/debts/[debtId]`, which 404s for now (expected — Task 5 builds that route).

- [ ] **Step 5: Commit**

```bash
git add components/debts/debts-client.tsx "app/(app)/debts/page.tsx"
git commit -m "feat: add Debts list screen with stats, tabs, and card grid"
```

---

### Task 4: "Add debt" Drawer

**Files:**
- Create: `components/debts/add-debt-drawer.tsx`
- Modify: `components/debts/debts-client.tsx` (additive changes only)

**Interfaces:**
- Consumes: `createDebtAction` from `lib/debts/actions.ts` (Task 1); `Drawer`, `Select`, `ErrorBanner`, `useToast`, `useActionSuccess` — all pre-existing shared modules.
- Produces: `AddDebtDrawer({ open, onClose }: { open: boolean; onClose: () => void })`. Unlike every other "create X" Drawer in this app, this one needs **no server-fetched options** — `createDebtAction` involves no financial box, so `page.tsx` needs no new query and no new prop threading. This task touches only `debts-client.tsx` and the new Drawer file.

This task's changes to `debts-client.tsx` are purely additive — nothing Task 3 established (stats `useMemo`, tabs, card grid) is renamed, removed, or restructured.

- [ ] **Step 1: Implement `AddDebtDrawer`**

Create `components/debts/add-debt-drawer.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createDebtAction } from "@/lib/debts/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function AddDebtDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    createDebtAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Debt added");
    onClose();
  });

  return (
    <Drawer open={open} onClose={onClose} title="Add debt" subtitle="Track money you owe or that's owed to you">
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
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">Direction</span>
          <Select
            name="direction"
            required
            placeholder="Choose a direction"
            options={[
              { value: "I_OWE", label: "I owe" },
              { value: "OWED_TO_ME", label: "Owed to me" },
            ]}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Person or organization
          </span>
          <input
            name="personName"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Original amount (KWD)
          </span>
          <input
            name="originalAmount"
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
            Due date (optional)
          </span>
          <input
            name="dueDate"
            type="date"
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Installment amount (optional, KWD)
          </span>
          <input
            name="installmentAmount"
            type="number"
            step="0.001"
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
            {pending ? "Adding…" : "Add debt"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire the Drawer into `debts-client.tsx`**

Make these additive edits to `components/debts/debts-client.tsx`:

1. Add to the imports: `import { AddDebtDrawer } from "./add-debt-drawer";`
2. Add drawer-open state alongside the existing `tab` state: `const [drawerOpen, setDrawerOpen] = useState(false);`
3. Change the header button from `<Button>Add debt</Button>` to `<Button onClick={() => setDrawerOpen(true)}>Add debt</Button>`.
4. Change the true-empty-state's action from `<Button>Add debt</Button>` to `<Button onClick={() => setDrawerOpen(true)}>Add debt</Button>`.
5. Add the Drawer's render, just before the component's closing `</div>`:
   ```tsx
   <AddDebtDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
   ```

Nothing else in the file changes — the stats `useMemo`, the tabs, and the card grid are untouched.

- [ ] **Step 3: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (121, unchanged — no new automated tests for this Drawer either, matching the established convention that no Drawer in this codebase has a dedicated component test file), no type errors, build succeeds.

- [ ] **Step 4: Manually verify in a browser**

With the dev server running, visit `/debts` and:
- Click "Add debt", fill in a new debt (e.g. name "Laptop financing", direction "I owe", a person/org name, an original amount, a start date), submit.
- Confirm the Drawer closes, an "Debt added" toast appears, and the new debt's card appears in the "I owe" tab with a 0% progress bar (no payments yet) and status "Active".
- Try creating a debt with direction "Owed to me" and confirm it appears under the "Owed to me" tab instead.
- Try submitting with an empty required field and confirm the browser's native validation blocks it (all required fields use `required`).

- [ ] **Step 5: Commit**

```bash
git add components/debts/add-debt-drawer.tsx components/debts/debts-client.tsx
git commit -m "feat: wire Add debt Drawer into the Debts list screen"
```

---

### Task 5: Debt detail screen — stats, payment history table; "Record payment" inert

**Files:**
- Create: `components/debts/debt-detail-client.tsx`
- Create: `app/(app)/debts/[debtId]/page.tsx`

**Interfaces:**
- Consumes: `EmptyState`, `Button`, `formatAmount`, `formatDate` — all pre-existing shared modules.
- Produces: `DebtDetailClient({ debt }: { debt: DebtDetailData })` and the exported type `DebtDetailData { id, name, direction: "I_OWE" | "OWED_TO_ME", personName, originalAmount, remainingAmount, dueDate: string | null, payments: { id, date, boxName, description: string | null, amount: string }[] }`. Task 6 imports this type, threads a new `activeBoxes` prop into both this component and the page, and wires the "Record payment" Drawer — purely additive, nothing in this task's code is renamed or removed by Task 6.

The "Record payment" header button is rendered **inert** (no `onClick`) in this task — Task 6 wires it to a Drawer, mirroring the split used for the list screen (Tasks 3/4) and for Commitments (Phase 4).

- [ ] **Step 1: Implement `DebtDetailClient`**

Create `components/debts/debt-detail-client.tsx`:

```tsx
"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatAmount } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export interface DebtDetailData {
  id: string;
  name: string;
  direction: "I_OWE" | "OWED_TO_ME";
  personName: string;
  originalAmount: string;
  remainingAmount: string;
  dueDate: string | null;
  payments: {
    id: string;
    date: string;
    boxName: string;
    description: string | null;
    amount: string;
  }[];
}

export function DebtDetailClient({ debt }: { debt: DebtDetailData }) {
  const totalPaid = Number(debt.originalAmount) - Number(debt.remainingAmount);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/debts" className="text-sm text-text-link">
        ← All debts
      </Link>

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">{debt.name}</h1>
          <p className="mt-1 text-text-secondary">
            {debt.personName} · {debt.direction === "I_OWE" ? "You owe" : "Owed to you"}
          </p>
        </div>
        <Button>Record payment</Button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Original amount</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(debt.originalAmount)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Remaining amount</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(debt.remainingAmount)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total paid</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(totalPaid)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Due date</div>
          <div className="mt-1 text-heading font-bold tabular-nums">
            {debt.dueDate ? formatDate(debt.dueDate, "full") : "No due date"}
          </div>
        </div>
      </div>

      {debt.payments.length === 0 ? (
        <EmptyState icon="credit-card" message="No payments recorded yet" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[130px_1fr_1.4fr_140px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Financial box</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {debt.payments.map((p) => (
            <div
              key={p.id}
              className="grid grid-cols-[130px_1fr_1.4fr_140px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-muted">{formatDate(p.date, "short")}</span>
              <span className="text-text-body">{p.boxName}</span>
              <span className="text-text-secondary">{p.description ?? "—"}</span>
              <span className="text-right tabular-nums font-semibold text-text-strong">
                {formatAmount(debt.direction === "OWED_TO_ME" ? p.amount : `-${p.amount}`, { signed: true })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Implement the page**

Create `app/(app)/debts/[debtId]/page.tsx`:

```tsx
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { DebtDetailClient, type DebtDetailData } from "@/components/debts/debt-detail-client";

export default async function DebtDetailPage({
  params,
}: {
  params: Promise<{ debtId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const { debtId } = await params;

  const debt = await prisma.debt.findFirst({ where: { id: debtId, userId: session.user.id } });
  if (!debt) notFound();

  const payments = await prisma.debtPayment.findMany({
    where: { debtId: debt.id },
    orderBy: { paymentDate: "desc" },
    include: { financialBox: true },
  });

  const data: DebtDetailData = {
    id: debt.id,
    name: debt.name,
    direction: debt.direction,
    personName: debt.personName,
    originalAmount: String(debt.originalAmount),
    remainingAmount: String(debt.remainingAmount),
    dueDate: debt.dueDate ? debt.dueDate.toISOString() : null,
    payments: payments.map((p) => ({
      id: p.id,
      date: p.paymentDate.toISOString(),
      boxName: p.financialBox.name,
      description: p.description,
      amount: String(p.amount),
    })),
  };

  return <DebtDetailClient debt={data} />;
}
```

- [ ] **Step 3: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (121, unchanged), no type errors, build succeeds.

- [ ] **Step 4: Manually verify in a browser**

With the dev server running, visit `/debts` and click into one of the seeded debts (e.g. "Personal loan"). Confirm:
- The 4 stats show plausible numbers (Original amount, Remaining amount matching the seed data's post-payment state, Total paid, Due date — seed debts have no `dueDate` set, so this should read "No due date").
- The payment-history table shows the one seeded payment for that debt, with the correct financial box name and a correctly-signed amount (negative/OUT-styled for an `I_OWE` debt like "Personal loan"; spot-check an `OWED_TO_ME` debt like "Money lent to Sara" shows a positive/credit-styled amount instead).
- "Record payment" is present but does nothing yet (expected — Task 6 wires it).
- Navigating back via "← All debts" returns to `/debts`.

- [ ] **Step 5: Commit**

```bash
git add components/debts/debt-detail-client.tsx "app/(app)/debts/[debtId]/page.tsx"
git commit -m "feat: add Debt detail screen with stats and payment history"
```

---

### Task 6: "Record payment" Drawer — the final task of this plan

**Files:**
- Create: `components/debts/record-debt-payment-drawer.tsx`
- Modify: `components/debts/debt-detail-client.tsx` (additive changes only)
- Modify: `app/(app)/debts/[debtId]/page.tsx` (additive changes only)

**Interfaces:**
- Consumes: `recordDebtPaymentAction` from `lib/debts/actions.ts` (Task 2); `Drawer`, `Select`, `ErrorBanner`, `useToast`, `useActionSuccess` — all pre-existing shared modules; `DebtDetailData` type and the `DebtDetailClient` component from Task 5 (extended here, not replaced).
- Produces: `RecordDebtPaymentDrawer({ debtId, open, onClose, activeBoxes }: { debtId: string; open: boolean; onClose: () => void; activeBoxes: { id: string; name: string }[] })`.

This task's changes to `debt-detail-client.tsx` and `[debtId]/page.tsx` are purely additive — nothing Task 5 established (the 4-stat grid, the payment table) is renamed, removed, or restructured. This is the LAST task in this plan — after this is reviewed clean, the whole-branch final review for Phase 5 follows.

- [ ] **Step 1: Implement `RecordDebtPaymentDrawer`**

Create `components/debts/record-debt-payment-drawer.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { recordDebtPaymentAction } from "@/lib/debts/actions";
import type { ActionFormState } from "@/lib/auth/action-form-state";

export function RecordDebtPaymentDrawer({
  debtId,
  open,
  onClose,
  activeBoxes,
}: {
  debtId: string;
  open: boolean;
  onClose: () => void;
  activeBoxes: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    recordDebtPaymentAction.bind(null, debtId),
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Payment recorded");
    onClose();
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Record payment"
      subtitle="Record a payment toward this debt"
    >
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
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Payment date
          </span>
          <input
            name="paymentDate"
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
            {pending ? "Recording…" : "Record payment"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire the Drawer into `debt-detail-client.tsx`**

Make these additive edits to `components/debts/debt-detail-client.tsx`:

1. Add to the imports: `import { useState } from "react";` and `import { RecordDebtPaymentDrawer } from "./record-debt-payment-drawer";`
2. Change the component's signature to accept `activeBoxes`:
   ```tsx
   export function DebtDetailClient({
     debt,
     activeBoxes,
   }: {
     debt: DebtDetailData;
     activeBoxes: { id: string; name: string }[];
   }) {
   ```
3. Add drawer-open state at the top of the component body: `const [drawerOpen, setDrawerOpen] = useState(false);`
4. Change the header button from `<Button>Record payment</Button>` to `<Button onClick={() => setDrawerOpen(true)}>Record payment</Button>`.
5. Add the Drawer's render, just before the component's closing `</div>`:
   ```tsx
   <RecordDebtPaymentDrawer
     debtId={debt.id}
     open={drawerOpen}
     onClose={() => setDrawerOpen(false)}
     activeBoxes={activeBoxes}
   />
   ```

Nothing else in the file changes — the 4-stat grid and the payment table are untouched.

- [ ] **Step 3: Wire `activeBoxes` into the page**

Make this additive edit to `app/(app)/debts/[debtId]/page.tsx`:

```tsx
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { DebtDetailClient, type DebtDetailData } from "@/components/debts/debt-detail-client";

export default async function DebtDetailPage({
  params,
}: {
  params: Promise<{ debtId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const { debtId } = await params;

  const debt = await prisma.debt.findFirst({ where: { id: debtId, userId: session.user.id } });
  if (!debt) notFound();

  const [payments, activeBoxes] = await Promise.all([
    prisma.debtPayment.findMany({
      where: { debtId: debt.id },
      orderBy: { paymentDate: "desc" },
      include: { financialBox: true },
    }),
    prisma.financialBox.findMany({ where: { userId: session.user.id, status: "ACTIVE" }, orderBy: { name: "asc" } }),
  ]);

  const data: DebtDetailData = {
    id: debt.id,
    name: debt.name,
    direction: debt.direction,
    personName: debt.personName,
    originalAmount: String(debt.originalAmount),
    remainingAmount: String(debt.remainingAmount),
    dueDate: debt.dueDate ? debt.dueDate.toISOString() : null,
    payments: payments.map((p) => ({
      id: p.id,
      date: p.paymentDate.toISOString(),
      boxName: p.financialBox.name,
      description: p.description,
      amount: String(p.amount),
    })),
  };

  return (
    <DebtDetailClient
      debt={data}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
}
```

(Only the `activeBoxes` query, the `Promise.all` wrapping, and the new prop passed to `<DebtDetailClient>` are new — everything else is unchanged from Task 5.)

- [ ] **Step 4: Run the full suite and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass (121, unchanged — no new automated tests for this Drawer either, matching the established convention), no type errors, build succeeds.

- [ ] **Step 5: Manually verify in a browser**

With the dev server running, visit an `I_OWE` debt's detail page (e.g. "Personal loan") and:
- Click "Record payment", choose a box with sufficient balance, enter an amount less than the remaining balance, submit.
- Confirm the Drawer closes, a "Payment recorded" toast appears, the stats update (Remaining amount decreases, Total paid increases), and the new payment appears at the top of the payment-history table with a negative/OUT-styled amount.
- Confirm the box's balance decreased by the payment amount (spot-check via `/boxes`).
- Visit an `OWED_TO_ME` debt (e.g. "Money lent to Sara") and record a payment there — confirm the box's balance INCREASES this time, and the new payment row shows a positive/credit-styled amount.
- Try recording a payment larger than the remaining balance and confirm the friendly rejection renders via the error banner, with no payment created.
- Confirm the box picker excludes any archived box (e.g. "Travel" from the seed data).

- [ ] **Step 6: Commit**

```bash
git add components/debts/record-debt-payment-drawer.tsx components/debts/debt-detail-client.tsx "app/(app)/debts/[debtId]/page.tsx"
git commit -m "feat: wire Record payment Drawer into the Debt detail screen"
```
