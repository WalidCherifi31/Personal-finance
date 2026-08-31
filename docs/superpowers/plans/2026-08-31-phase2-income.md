# Phase 2: Income Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Income Types, the allocation-rule editor, and income transaction recording with automatic per-box distribution — closing out three carried-forward Phase 1 backlog items along the way (a shared success-detection hook, a written revalidation contract, and the `Select` primitive with archived-box exclusion).

**Architecture:** Same conventions as Phase 1 — Server Components query Prisma and pass data to small Client Components; mutations are Server Actions using `useActionState` + the (now-shared) pending→success hook; all percentage/amount arithmetic uses `Prisma.Decimal`.

**Tech Stack:** Same as Phases 0-1 (Next.js 16, Prisma/Postgres, Tailwind v4, `tailwind-merge`).

**Spec:** `docs/superpowers/specs/2026-08-31-phase2-income-design.md` (addendum) and `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (master — authoritative for screen layouts).

## Global Constraints

- Every Server Action re-derives the user from `auth()` and scopes every read/write by that `userId` — never trusts a client-supplied id's ownership.
- Every income type's allocation rules must sum to *exactly* 100.00% before it can be saved as a complete rule set or used to record an income transaction (PRD Rule 1) — validated with `Prisma.Decimal` summation, never float addition.
- Editing an income type's rules never touches the `percentage` already snapshotted on past `IncomeAllocation` rows (PRD Rule 9) — `saveAllocationRulesAction` only ever writes `IncomeAllocationRule` rows, never `IncomeAllocation`.
- A box picker anywhere in this app only ever offers `status: "ACTIVE"` boxes.
- Money/percentage arithmetic uses `Prisma.Decimal`, never a plain JS `number`, for anything persisted.
- No emoji, sentence case, `tabular-nums` on money/date figures, `formatAmount` for all currency display.

---

### Task 1: Extract `useActionSuccess()` and migrate Phase 1's Drawers

**Files:**
- Create: `lib/hooks/use-action-success.ts`
- Test: `lib/hooks/use-action-success.test.tsx`
- Modify: `components/boxes/box-form-drawer.tsx`
- Modify: `components/boxes/manual-adjustment-drawer.tsx`

**Interfaces:**
- Produces: `useActionSuccess(pending: boolean, hasError: boolean, onSuccess: () => void): void`.

- [ ] **Step 1: Write the failing test**

```tsx
// lib/hooks/use-action-success.test.tsx
/** @vitest-environment jsdom */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useActionSuccess } from "./use-action-success";

describe("useActionSuccess", () => {
  it("fires onSuccess when pending transitions from true to false with no error", () => {
    const onSuccess = vi.fn();
    const { rerender } = renderHook(
      ({ pending, hasError }) => useActionSuccess(pending, hasError, onSuccess),
      { initialProps: { pending: false, hasError: false } },
    );

    rerender({ pending: true, hasError: false });
    expect(onSuccess).not.toHaveBeenCalled();

    rerender({ pending: false, hasError: false });
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it("does not fire onSuccess if the action ended with an error", () => {
    const onSuccess = vi.fn();
    const { rerender } = renderHook(
      ({ pending, hasError }) => useActionSuccess(pending, hasError, onSuccess),
      { initialProps: { pending: false, hasError: false } },
    );

    rerender({ pending: true, hasError: false });
    rerender({ pending: false, hasError: true });
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("does not fire onSuccess on the initial mount", () => {
    const onSuccess = vi.fn();
    renderHook(() => useActionSuccess(false, false, onSuccess));
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- use-action-success.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/hooks/use-action-success.ts`**

```typescript
"use client";

import { useEffect, useRef } from "react";

export function useActionSuccess(
  pending: boolean,
  hasError: boolean,
  onSuccess: () => void,
) {
  const wasPending = useRef(false);

  useEffect(() => {
    if (wasPending.current && !pending && !hasError) {
      onSuccess();
    }
    wasPending.current = pending;
  });
}
```

Note: the effect intentionally has no dependency array (runs after every render) — `onSuccess` is typically a fresh closure each render at call sites, and the `wasPending.current` guard already makes re-running harmless and correct; omitting the array avoids every call site needing to memoize its callback.

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- use-action-success.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 5: Migrate `components/boxes/box-form-drawer.tsx`** — replace the inlined `useRef`/`useEffect` with the hook. Remove `useEffect, useRef` from the `react` import, add the hook import, and replace:

```typescript
  const wasPending = useRef(false);

  // useActionState's dispatch function is not awaitable for its result — it's designed to be
  // passed straight to <form action>. To react to a successful submission (close the drawer,
  // show a toast), watch the pending -> !pending transition: if the action just finished and
  // left no error in `state`, treat that as success. This is the standard React 19 pattern for
  // side effects following a Server Action, and is reused by ManualAdjustmentDrawer in Task 11.
  useEffect(() => {
    if (wasPending.current && !pending && !state?.error) {
      show(mode === "create" ? "Box created" : "Box updated");
      onClose();
    }
    wasPending.current = pending;
  }, [pending, state, mode, show, onClose]);
```

with:

```typescript
  useActionSuccess(pending, Boolean(state?.error), () => {
    show(mode === "create" ? "Box created" : "Box updated");
    onClose();
  });
```

Add `import { useActionSuccess } from "@/lib/hooks/use-action-success";` to the imports.

- [ ] **Step 6: Migrate `components/boxes/manual-adjustment-drawer.tsx`** the same way — replace its equivalent inlined `wasPending`/`useEffect` block with:

```typescript
  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Adjustment recorded");
    onClose();
  });
```

Remove `useEffect, useRef` from its `react` import if no longer used elsewhere in the file, and add the hook import.

- [ ] **Step 7: Manually verify no behavior regression**

```bash
npm run build
```

Expected: succeeds. (Full browser re-verification of Boxes create/edit/archive/adjustment isn't required here — the hook's unit tests cover the extracted logic exactly, and the migration is a mechanical substitution with identical semantics.)

- [ ] **Step 8: Run the full suite**

```bash
npm test
```

Expected: all tests pass, no regressions to Phase 1's existing Boxes tests (which test the Server Actions, not the Drawer components, so they're unaffected by this UI-layer refactor).

- [ ] **Step 9: Commit**

```bash
git add lib/hooks/use-action-success.ts lib/hooks/use-action-success.test.tsx components/boxes/box-form-drawer.tsx components/boxes/manual-adjustment-drawer.tsx
git commit -m "refactor: extract useActionSuccess hook, migrate Phase 1 Drawers to it"
```

---

### Task 2: `lib/revalidate.ts` and retrofit Phase 1's box actions

**Files:**
- Create: `lib/revalidate.ts`
- Modify: `lib/boxes/actions.ts`

**Interfaces:**
- Produces: `revalidateFinancialViews(boxIds: string[]): void`.

- [ ] **Step 1: Create `lib/revalidate.ts`**

```typescript
import { revalidatePath } from "next/cache";

export function revalidateFinancialViews(boxIds: string[]) {
  revalidatePath("/boxes");
  for (const boxId of boxIds) {
    revalidatePath(`/boxes/${boxId}`);
  }
  revalidatePath("/dashboard");
  revalidatePath("/income");
}
```

- [ ] **Step 2: Retrofit `lib/boxes/actions.ts`** — replace each action's hand-listed `revalidatePath` calls with a single `revalidateFinancialViews([...])` call:

In `createBoxAction`, after the `prisma.financialBox.create` call, capture the created box's `id` and replace the two `revalidatePath` calls:

```typescript
  const box = await prisma.financialBox.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidateFinancialViews([box.id]);
```

In `updateBoxAction`, `archiveBoxAction`, and `restoreBoxAction`, replace each pair of `revalidatePath("/boxes")` / `revalidatePath(\`/boxes/${boxId}\`)` calls with:

```typescript
  revalidateFinancialViews([boxId]);
```

In `recordManualAdjustmentAction`, replace its three `revalidatePath` calls (including the `/dashboard` one added in Phase 1's final review) with:

```typescript
  revalidateFinancialViews([boxId]);
```

Add `import { revalidateFinancialViews } from "@/lib/revalidate";` to the top of the file, and remove the now-unused `import { revalidatePath } from "next/cache";` if nothing else in the file uses it directly.

- [ ] **Step 3: Update the existing test file's mock** — `lib/boxes/actions.test.ts` currently has `vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))`. Since `lib/revalidate.ts` itself calls `revalidatePath` internally, this existing mock still correctly intercepts it transitively (Vitest's `vi.mock` for a module applies wherever that module is imported, including inside `lib/revalidate.ts`) — no test file change should be needed. Run the tests to confirm:

```bash
npm test -- lib/boxes/actions.test.ts
```

Expected: PASS, same 12 tests as before (10 from Phase 1 + 2 added in Phase 1's final review), with no changes needed to the test file itself. If this does NOT pass as-is, the mock needs to move or be duplicated — investigate and fix before proceeding, documenting exactly why in your report.

- [ ] **Step 4: Run the full suite and build**

```bash
npm test
npm run build
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/revalidate.ts lib/boxes/actions.ts
git commit -m "refactor: centralize revalidation into revalidateFinancialViews, retrofit box actions"
```

---

### Task 3: `Select` primitive

**Files:**
- Create: `components/ui/select.tsx`
- Test: `components/ui/select.test.tsx`

**Interfaces:**
- Consumes: `cn` from `lib/cn.ts`.
- Produces: `Select({ options, placeholder?, size?, ...props })`, `SelectOption = { value: string; label: string }`.

- [ ] **Step 1: Write the failing tests**

```tsx
// components/ui/select.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select } from "./select";

describe("Select", () => {
  const options = [
    { value: "a", label: "Box A" },
    { value: "b", label: "Box B" },
  ];

  it("renders every option plus a disabled placeholder", () => {
    render(<Select options={options} placeholder="Choose a box" onChange={() => {}} />);
    expect(screen.getByRole("option", { name: "Choose a box" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "Box A" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Box B" })).toBeInTheDocument();
  });

  it("calls onChange with the selected value", async () => {
    const onChange = vi.fn();
    render(<Select options={options} value="a" onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "b");
    expect(onChange).toHaveBeenCalled();
  });

  it("renders no placeholder option when none is given", () => {
    render(<Select options={options} value="a" onChange={() => {}} />);
    expect(screen.queryAllByRole("option")).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- select.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/select.tsx`**

```tsx
"use client";

import { type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  options: SelectOption[];
  placeholder?: string;
  size?: "sm" | "md";
}

export function Select({ options, placeholder, size = "md", className, ...props }: SelectProps) {
  const classes = cn(
    "rounded-lg border border-border-default bg-surface-card text-[15px] text-text-body",
    size === "sm" ? "px-3 py-2" : "px-3.5 py-3",
    className,
  );

  return (
    <select className={classes} {...props}>
      {placeholder ? (
        <option value="" disabled>
          {placeholder}
        </option>
      ) : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- select.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add components/ui/select.tsx components/ui/select.test.tsx
git commit -m "feat: add Select primitive"
```

---

### Task 4: `createIncomeTypeAction`

**Files:**
- Create: `lib/income/actions.ts`
- Test: `lib/income/actions.test.ts`

**Interfaces:**
- Consumes: `prisma`, `auth`, `revalidateFinancialViews`.
- Produces: `IncomeFormState = { error?: string } | undefined`; `createIncomeTypeAction(prevState, formData)`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/income/actions.test.ts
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
import { createIncomeTypeAction } from "./actions";

async function createTestUser(email = "income-test@example.com") {
  return prisma.user.create({
    data: { name: "Test User", email, passwordHash: await hashPassword("irrelevant") },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createIncomeTypeAction", () => {
  afterEach(resetDb);

  it("creates an income type owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createIncomeTypeAction(
      undefined,
      formData({ name: "Salary", description: "Monthly pay" }),
    );

    expect(result).toBeUndefined();
    const incomeType = await prisma.incomeType.findFirstOrThrow({ where: { userId: user.id } });
    expect(incomeType).toMatchObject({ name: "Salary", description: "Monthly pay" });
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createIncomeTypeAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeType.findFirst({ where: { userId: user.id } }),
    ).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/income/actions.ts`** (create with just this one action for now — Tasks 5-6 append more)

```typescript
"use server";

import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { revalidateFinancialViews } from "@/lib/revalidate";

export type IncomeFormState = { error?: string } | undefined;

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user.id;
}

const incomeTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
});

export async function createIncomeTypeAction(
  _prevState: IncomeFormState,
  formData: FormData,
): Promise<IncomeFormState> {
  const userId = await requireUserId();
  const parsed = incomeTypeSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  await prisma.incomeType.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidateFinancialViews([]);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/income/actions.ts lib/income/actions.test.ts
git commit -m "feat: add createIncomeTypeAction"
```

---

### Task 5: `saveAllocationRulesAction`

**Files:**
- Modify: `lib/income/actions.ts`
- Modify: `lib/income/actions.test.ts`

**Interfaces:**
- Produces (appended): `saveAllocationRulesAction(incomeTypeId, prevState, formData)`. Accepts a `rules` form field containing a JSON string: `Array<{ financialBoxId: string; percentage: string }>`.

- [ ] **Step 1: Write the failing tests** (append to `lib/income/actions.test.ts`)

```typescript
import { Prisma } from "@prisma/client";
import { saveAllocationRulesAction } from "./actions";

function rulesFormData(rules: { financialBoxId: string; percentage: string }[]) {
  const fd = new FormData();
  fd.set("rules", JSON.stringify(rules));
  return fd;
}

describe("saveAllocationRulesAction", () => {
  afterEach(resetDb);

  async function setup() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Salary" } });
    const boxA = await prisma.financialBox.create({ data: { userId: user.id, name: "Box A" } });
    const boxB = await prisma.financialBox.create({ data: { userId: user.id, name: "Box B" } });
    return { user, incomeType, boxA, boxB };
  }

  it("saves a rule set that sums to exactly 100%", async () => {
    const { incomeType, boxA, boxB } = await setup();

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "60.00" },
        { financialBoxId: boxB.id, percentage: "40.00" },
      ]),
    );

    expect(result).toBeUndefined();
    const rules = await prisma.incomeAllocationRule.findMany({ where: { incomeTypeId: incomeType.id } });
    expect(rules).toHaveLength(2);
    const total = rules.reduce((sum, r) => sum.add(r.percentage), new Prisma.Decimal(0));
    expect(total.toString()).toBe("100");
  });

  it("rejects a rule set that doesn't sum to exactly 100%", async () => {
    const { incomeType, boxA } = await setup();

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "70.00" }]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a rule referencing an archived box", async () => {
    const { incomeType, boxA, boxB } = await setup();
    await prisma.financialBox.update({ where: { id: boxB.id }, data: { status: "ARCHIVED" } });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: boxB.id, percentage: "50.00" },
      ]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("rejects a rule referencing a box owned by a different user", async () => {
    const { incomeType, boxA } = await setup();
    const otherUser = await createTestUser("other-user@example.com");
    const otherBox = await prisma.financialBox.create({ data: { userId: otherUser.id, name: "Not mine" } });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: otherBox.id, percentage: "50.00" },
      ]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });

  it("replaces an existing rule set cleanly without touching past allocation snapshots", async () => {
    const { user, incomeType, boxA, boxB } = await setup();
    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );
    const incomeTransaction = await prisma.incomeTransaction.create({
      data: { userId: user.id, incomeTypeId: incomeType.id, amount: "100.000", date: new Date() },
    });
    await prisma.incomeAllocation.create({
      data: {
        incomeTransactionId: incomeTransaction.id,
        financialBoxId: boxA.id,
        percentage: "100.00",
        amount: "100.000",
      },
    });

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "50.00" },
        { financialBoxId: boxB.id, percentage: "50.00" },
      ]),
    );

    expect(result).toBeUndefined();
    const rules = await prisma.incomeAllocationRule.findMany({ where: { incomeTypeId: incomeType.id } });
    expect(rules).toHaveLength(2);
    const pastAllocation = await prisma.incomeAllocation.findFirstOrThrow({
      where: { incomeTransactionId: incomeTransaction.id },
    });
    expect(pastAllocation.percentage.toString()).toBe("100");
  });

  it("refuses to save rules for an income type owned by a different user", async () => {
    const { incomeType, boxA } = await setup();
    const attacker = await createTestUser("attacker@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );

    expect(result?.error).toBeTruthy();
    await expect(
      prisma.incomeAllocationRule.findFirst({ where: { incomeTypeId: incomeType.id } }),
    ).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: FAIL — `saveAllocationRulesAction` not exported.

- [ ] **Step 3: Append `saveAllocationRulesAction` to `lib/income/actions.ts`**

```typescript
import { Prisma } from "@prisma/client";
```

(add to the top imports, alongside the existing ones)

```typescript
const ruleInputSchema = z.object({
  financialBoxId: z.string().min(1),
  percentage: z
    .string()
    .refine(
      (v) => !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100,
      "Each percentage must be between 0 and 100",
    ),
});
const rulesSchema = z.array(ruleInputSchema).min(1, "Add at least one box before saving");

export async function saveAllocationRulesAction(
  incomeTypeId: string,
  _prevState: IncomeFormState,
  formData: FormData,
): Promise<IncomeFormState> {
  const userId = await requireUserId();

  const incomeType = await prisma.incomeType.findFirst({ where: { id: incomeTypeId, userId } });
  if (!incomeType) return { error: "Income type not found" };

  let rawRules: unknown;
  try {
    rawRules = JSON.parse(String(formData.get("rules") ?? "[]"));
  } catch {
    return { error: "Invalid rules data" };
  }
  const parsed = rulesSchema.safeParse(rawRules);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid rules" };
  }

  const boxIds = parsed.data.map((r) => r.financialBoxId);
  if (new Set(boxIds).size !== boxIds.length) {
    return { error: "Each box can only appear once in the rules" };
  }

  const activeBoxCount = await prisma.financialBox.count({
    where: { id: { in: boxIds }, userId, status: "ACTIVE" },
  });
  if (activeBoxCount !== boxIds.length) {
    return { error: "One or more selected boxes are invalid or archived" };
  }

  const total = parsed.data.reduce(
    (sum, rule) => sum.add(new Prisma.Decimal(rule.percentage)),
    new Prisma.Decimal(0),
  );
  if (!total.equals(new Prisma.Decimal(100))) {
    return { error: `Rules must total exactly 100% (currently ${total.toString()}%)` };
  }

  await prisma.$transaction([
    prisma.incomeAllocationRule.deleteMany({ where: { incomeTypeId } }),
    prisma.incomeAllocationRule.createMany({
      data: parsed.data.map((rule) => ({
        incomeTypeId,
        financialBoxId: rule.financialBoxId,
        percentage: new Prisma.Decimal(rule.percentage),
      })),
    }),
  ]);

  revalidateFinancialViews(boxIds);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: PASS (8 tests: 2 from Task 4 + 6 new).

- [ ] **Step 5: Commit**

```bash
git add lib/income/actions.ts lib/income/actions.test.ts
git commit -m "feat: add saveAllocationRulesAction with exact-100% validation"
```

---

### Task 6: `recordIncomeTransactionAction`

**Files:**
- Modify: `lib/income/actions.ts`
- Modify: `lib/income/actions.test.ts`

**Interfaces:**
- Produces (appended): `recordIncomeTransactionAction(prevState, formData)`.

- [ ] **Step 1: Write the failing tests** (append to `lib/income/actions.test.ts`)

```typescript
import { recordIncomeTransactionAction } from "./actions";

function incomeTxFormData(fields: { incomeTypeId: string; amount: string; date: string; description?: string }) {
  const fd = new FormData();
  fd.set("incomeTypeId", fields.incomeTypeId);
  fd.set("amount", fields.amount);
  fd.set("date", fields.date);
  if (fields.description) fd.set("description", fields.description);
  return fd;
}

describe("recordIncomeTransactionAction", () => {
  afterEach(resetDb);

  async function setupWithCompleteRules() {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Salary" } });
    const boxA = await prisma.financialBox.create({ data: { userId: user.id, name: "Box A" } });
    const boxB = await prisma.financialBox.create({ data: { userId: user.id, name: "Box B" } });
    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([
        { financialBoxId: boxA.id, percentage: "60.00" },
        { financialBoxId: boxB.id, percentage: "40.00" },
      ]),
    );
    return { user, incomeType, boxA, boxB };
  }

  it("distributes an income transaction across boxes per the allocation rules", async () => {
    const { incomeType, boxA, boxB } = await setupWithCompleteRules();

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "1000.000", date: "2026-08-30", description: "Pay" }),
    );

    expect(result).toBeUndefined();

    const updatedA = await prisma.financialBox.findUniqueOrThrow({ where: { id: boxA.id } });
    const updatedB = await prisma.financialBox.findUniqueOrThrow({ where: { id: boxB.id } });
    expect(updatedA.currentBalance.toString()).toBe("600");
    expect(updatedB.currentBalance.toString()).toBe("400");

    const allocations = await prisma.incomeAllocation.findMany({
      where: { incomeTransaction: { incomeTypeId: incomeType.id } },
    });
    expect(allocations).toHaveLength(2);

    const transactions = await prisma.financialTransaction.findMany({
      where: { transactionType: "INCOME_ALLOCATION" },
    });
    expect(transactions).toHaveLength(2);
    expect(transactions.every((t) => t.direction === "IN")).toBe(true);
  });

  it("rejects recording income for a type whose rules don't total 100%", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const incomeType = await prisma.incomeType.create({ data: { userId: user.id, name: "Incomplete" } });

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "500.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.incomeTransaction.findFirst({ where: { incomeTypeId: incomeType.id } })).resolves.toBeNull();
  });

  it("refuses to record income against an income type owned by a different user", async () => {
    const { incomeType } = await setupWithCompleteRules();
    const attacker = await createTestUser("attacker2@example.com");
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "500.000", date: "2026-08-30" }),
    );

    expect(result?.error).toBeTruthy();
    await expect(prisma.incomeTransaction.findFirst({ where: { incomeTypeId: incomeType.id } })).resolves.toBeNull();
  });

  it("does not let a later rule edit change a past transaction's allocation percentages", async () => {
    const { incomeType, boxA, boxB } = await setupWithCompleteRules();
    await recordIncomeTransactionAction(
      undefined,
      incomeTxFormData({ incomeTypeId: incomeType.id, amount: "1000.000", date: "2026-08-30" }),
    );

    await saveAllocationRulesAction(
      incomeType.id,
      undefined,
      rulesFormData([{ financialBoxId: boxA.id, percentage: "100.00" }]),
    );

    const allocations = await prisma.incomeAllocation.findMany({
      where: { incomeTransaction: { incomeTypeId: incomeType.id } },
      orderBy: { financialBoxId: "asc" },
    });
    const percentages = allocations.map((a) => a.percentage.toString()).sort();
    expect(percentages).toEqual(["40", "60"]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: FAIL — `recordIncomeTransactionAction` not exported.

- [ ] **Step 3: Append `recordIncomeTransactionAction` to `lib/income/actions.ts`**

```typescript
const incomeTransactionSchema = z.object({
  incomeTypeId: z.string().min(1, "Select an income type"),
  amount: z
    .string()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Enter a valid amount"),
  date: z.string().min(1, "Date is required"),
  description: z.string().trim().optional(),
});

export async function recordIncomeTransactionAction(
  _prevState: IncomeFormState,
  formData: FormData,
): Promise<IncomeFormState> {
  const userId = await requireUserId();
  const parsed = incomeTransactionSchema.safeParse({
    incomeTypeId: formData.get("incomeTypeId"),
    amount: formData.get("amount"),
    date: formData.get("date"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);
  const affectedBoxIds: string[] = [];

  try {
    await prisma.$transaction(async (tx) => {
      const incomeType = await tx.incomeType.findFirst({
        where: { id: parsed.data.incomeTypeId, userId },
        include: { allocationRules: true },
      });
      if (!incomeType) throw new Error("Income type not found");

      const total = incomeType.allocationRules.reduce(
        (sum, rule) => sum.add(rule.percentage),
        new Prisma.Decimal(0),
      );
      if (!total.equals(new Prisma.Decimal(100))) {
        throw new Error("This income type's allocation rules don't total 100% yet");
      }

      const incomeTransaction = await tx.incomeTransaction.create({
        data: {
          userId,
          incomeTypeId: incomeType.id,
          amount,
          date: new Date(parsed.data.date),
          description: parsed.data.description,
        },
      });

      for (const rule of incomeType.allocationRules) {
        const allocationAmount = amount.mul(rule.percentage).div(100);

        await tx.incomeAllocation.create({
          data: {
            incomeTransactionId: incomeTransaction.id,
            financialBoxId: rule.financialBoxId,
            percentage: rule.percentage,
            amount: allocationAmount,
          },
        });

        await tx.financialBox.update({
          where: { id: rule.financialBoxId },
          data: {
            currentBalance: { increment: allocationAmount },
            totalIncome: { increment: allocationAmount },
          },
        });

        await tx.financialTransaction.create({
          data: {
            userId,
            financialBoxId: rule.financialBoxId,
            transactionType: "INCOME_ALLOCATION",
            amount: allocationAmount,
            direction: "IN",
            referenceType: "IncomeTransaction",
            referenceId: incomeTransaction.id,
            description: parsed.data.description,
            transactionDate: new Date(parsed.data.date),
          },
        });

        affectedBoxIds.push(rule.financialBoxId);
      }
    });
  } catch (error) {
    if (error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidateFinancialViews(affectedBoxIds);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/income/actions.test.ts
```

Expected: PASS (12 tests: 8 from Task 5 + 4 new).

- [ ] **Step 5: Commit**

```bash
git add lib/income/actions.ts lib/income/actions.test.ts
git commit -m "feat: add recordIncomeTransactionAction with per-box distribution"
```

---

### Task 7: Income screen — type list and page shell

**Files:**
- Create: `components/income/income-client.tsx`
- Create: `app/(app)/income/page.tsx` (replaces the Phase 0 stub)

**Interfaces:**
- Consumes: `EmptyState`, `Button`, `Card` from `components/ui/*`.
- Produces: the working `/income` route showing the income-type list and a selection state; the right panel is a placeholder until Tasks 8-9 fill it in.

- [ ] **Step 1: Create `components/income/income-client.tsx`**

```tsx
"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

export interface IncomeTypeListItem {
  id: string;
  name: string;
  description: string | null;
  totalPercentage: string;
  boxCount: number;
  isComplete: boolean;
}

export function IncomeClient({ incomeTypes }: { incomeTypes: IncomeTypeListItem[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(incomeTypes[0]?.id ?? null);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">Income</h1>
          <p className="mt-1 text-text-secondary">Manage income types and their allocation rules.</p>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary">New income type</Button>
          <Button>Add income</Button>
        </div>
      </div>

      {incomeTypes.length === 0 ? (
        <EmptyState
          icon="circle-dollar-sign"
          message="No income types yet — create your first one"
          action={<Button>New income type</Button>}
        />
      ) : (
        <div className="grid grid-cols-[340px_1fr] gap-4">
          <div className="flex flex-col gap-2">
            {incomeTypes.map((type) => (
              <button
                key={type.id}
                onClick={() => setSelectedId(type.id)}
                className={cn(
                  "rounded-2xl border p-4 text-left transition-colors",
                  selectedId === type.id
                    ? "border-black bg-surface-card"
                    : "border-border-subtle hover:bg-gray-50",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-text-strong">{type.name}</span>
                  <span className="tabular-nums text-sm text-text-muted">{type.totalPercentage}%</span>
                </div>
                {type.description ? (
                  <p className="mt-1 text-sm text-text-secondary">{type.description}</p>
                ) : null}
                <p
                  className={cn(
                    "mt-2 text-xs font-semibold",
                    type.isComplete ? "text-text-muted" : "text-red-600",
                  )}
                >
                  {type.isComplete ? `Active · ${type.boxCount} boxes` : "Rules incomplete"}
                </p>
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-border-subtle p-4">
            {selectedId ? (
              <p className="text-text-secondary">
                Allocation rules editor arrives in Task 8.
              </p>
            ) : (
              <p className="text-text-secondary">Select an income type to view its rules.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Create `app/(app)/income/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { IncomeClient, type IncomeTypeListItem } from "@/components/income/income-client";

export default async function IncomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const incomeTypes = await prisma.incomeType.findMany({
    where: { userId: session.user.id },
    include: { allocationRules: true },
    orderBy: { createdAt: "asc" },
  });

  const items: IncomeTypeListItem[] = incomeTypes.map((type) => {
    const total = type.allocationRules.reduce(
      (sum, rule) => sum.add(rule.percentage),
      new Prisma.Decimal(0),
    );
    return {
      id: type.id,
      name: type.name,
      description: type.description,
      totalPercentage: total.toString(),
      boxCount: type.allocationRules.length,
      isComplete: total.equals(new Prisma.Decimal(100)),
    };
  });

  return <IncomeClient incomeTypes={items} />;
}
```

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Sign in, visit `/income`, confirm all 4 seeded income types render with correct total% and "Active · N boxes" status (all 4 should be complete/100% per the Phase 1 seed data), clicking between them updates the right-panel placeholder text.

- [ ] **Step 4: Commit**

```bash
git add components/income/income-client.tsx "app/(app)/income/page.tsx"
git commit -m "feat: add Income screen type list and page shell"
```

---

### Task 8: Allocation-rules editor

**Files:**
- Create: `components/income/allocation-rules-editor.tsx`
- Modify: `components/income/income-client.tsx`
- Modify: `app/(app)/income/page.tsx`

**Interfaces:**
- Consumes: `Select`, `IconButton`, `Button` from `components/ui/*`, `saveAllocationRulesAction` from `lib/income/actions.ts`, `useActionSuccess`, `useToast`, `formatAmount`.
- Produces: `AllocationRulesEditor({ incomeTypeId, initialRules, activeBoxes })`.

- [ ] **Step 1: Create `components/income/allocation-rules-editor.tsx`**

```tsx
"use client";

import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { formatAmount } from "@/lib/money";
import { saveAllocationRulesAction, type IncomeFormState } from "@/lib/income/actions";

const SAMPLE_BASE = 1000;

export interface EditableRule {
  financialBoxId: string;
  percentage: string;
}

export function AllocationRulesEditor({
  incomeTypeId,
  incomeTypeName,
  initialRules,
  activeBoxes,
}: {
  incomeTypeId: string;
  incomeTypeName: string;
  initialRules: EditableRule[];
  activeBoxes: { id: string; name: string }[];
}) {
  const [rules, setRules] = useState<EditableRule[]>(initialRules);
  const [boxToAdd, setBoxToAdd] = useState("");
  const [state, formAction, pending] = useActionState<IncomeFormState, FormData>(
    saveAllocationRulesAction.bind(null, incomeTypeId),
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Allocation rules saved");
  });

  const boxNameById = useMemo(
    () => new Map(activeBoxes.map((box) => [box.id, box.name])),
    [activeBoxes],
  );
  const availableBoxes = activeBoxes.filter(
    (box) => !rules.some((rule) => rule.financialBoxId === box.id),
  );

  const total = rules.reduce((sum, rule) => sum + (Number(rule.percentage) || 0), 0);
  const isValidTotal = Math.abs(total - 100) < 0.001;

  function updatePercentage(financialBoxId: string, percentage: string) {
    setRules((prev) =>
      prev.map((rule) => (rule.financialBoxId === financialBoxId ? { ...rule, percentage } : rule)),
    );
  }

  function removeRule(financialBoxId: string) {
    setRules((prev) => prev.filter((rule) => rule.financialBoxId !== financialBoxId));
  }

  function addBox() {
    if (!boxToAdd) return;
    setRules((prev) => [...prev, { financialBoxId: boxToAdd, percentage: "0" }]);
    setBoxToAdd("");
  }

  return (
    <div className="rounded-2xl border border-border-subtle p-4">
      <h3 className="text-title font-semibold text-text-strong">{incomeTypeName} — allocation rules</h3>

      <div className="mt-4 flex flex-col gap-2">
        {rules.map((rule) => (
          <div
            key={rule.financialBoxId}
            className="grid grid-cols-[1fr_130px_160px_40px] items-center gap-3 rounded-xl bg-surface-sunken px-4 py-3"
          >
            <span>{boxNameById.get(rule.financialBoxId) ?? "Unknown box"}</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={rule.percentage}
                onChange={(e) => updatePercentage(rule.financialBoxId, e.target.value)}
                className="w-20 rounded-lg border border-border-default px-2 py-1.5 text-right text-[15px]"
              />
              <span className="text-text-muted">%</span>
            </div>
            <span className="tabular-nums text-sm text-text-muted">
              On {formatAmount(SAMPLE_BASE)}: {formatAmount((SAMPLE_BASE * (Number(rule.percentage) || 0)) / 100)}
            </span>
            <IconButton
              icon="trash-2"
              aria-label={`Remove ${boxNameById.get(rule.financialBoxId) ?? "box"}`}
              onClick={() => removeRule(rule.financialBoxId)}
            />
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Select
            size="sm"
            placeholder="Choose a box"
            value={boxToAdd}
            onChange={(e) => setBoxToAdd(e.target.value)}
            options={availableBoxes.map((box) => ({ value: box.id, label: box.name }))}
          />
          <Button type="button" variant="secondary" size="sm" onClick={addBox} disabled={!boxToAdd}>
            Add box to rules
          </Button>
        </div>
        <div className="text-right">
          <p className={isValidTotal ? "text-sm text-green-600" : "text-sm font-semibold text-red-600"}>
            {isValidTotal
              ? "100% — complete"
              : `${(100 - total).toFixed(2)}% unallocated — this type cannot be used`}
          </p>
          <p className="text-heading font-bold tabular-nums">{total.toFixed(2)}%</p>
        </div>
      </div>

      <form
        action={(formData) => {
          formData.set("rules", JSON.stringify(rules));
          return formAction(formData);
        }}
        className="mt-4"
      >
        {state?.error ? (
          <p className="mb-3 rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
        ) : null}
        <Button type="submit" disabled={pending || !isValidTotal || rules.length === 0}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </form>
    </div>
  );
}
```

- [ ] **Step 2: Wire `AllocationRulesEditor` into `components/income/income-client.tsx`** — replace the placeholder right-panel `<div>` content. `IncomeClient` needs two more props: `activeBoxes: { id: string; name: string }[]` and each income type item needs its `rules: EditableRule[]` included.

Update `IncomeTypeListItem` to add `rules: { financialBoxId: string; percentage: string }[]`, add an `activeBoxes` prop to `IncomeClient`, and replace:

```tsx
          <div className="rounded-2xl border border-border-subtle p-4">
            {selectedId ? (
              <p className="text-text-secondary">
                Allocation rules editor arrives in Task 8.
              </p>
            ) : (
              <p className="text-text-secondary">Select an income type to view its rules.</p>
            )}
          </div>
```

with:

```tsx
          {selectedId ? (
            (() => {
              const selected = incomeTypes.find((t) => t.id === selectedId)!;
              return (
                <AllocationRulesEditor
                  incomeTypeId={selected.id}
                  incomeTypeName={selected.name}
                  initialRules={selected.rules}
                  activeBoxes={activeBoxes}
                />
              );
            })()
          ) : (
            <div className="rounded-2xl border border-border-subtle p-4">
              <p className="text-text-secondary">Select an income type to view its rules.</p>
            </div>
          )}
```

Add the import: `import { AllocationRulesEditor } from "./allocation-rules-editor";`

- [ ] **Step 3: Update `app/(app)/income/page.tsx`** to fetch active boxes and include each type's rules in the mapped data

```typescript
  const [incomeTypes, activeBoxes] = await Promise.all([
    prisma.incomeType.findMany({
      where: { userId: session.user.id },
      include: { allocationRules: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.financialBox.findMany({
      where: { userId: session.user.id, status: "ACTIVE" },
      orderBy: { name: "asc" },
    }),
  ]);

  const items: IncomeTypeListItem[] = incomeTypes.map((type) => {
    const total = type.allocationRules.reduce(
      (sum, rule) => sum.add(rule.percentage),
      new Prisma.Decimal(0),
    );
    return {
      id: type.id,
      name: type.name,
      description: type.description,
      totalPercentage: total.toString(),
      boxCount: type.allocationRules.length,
      isComplete: total.equals(new Prisma.Decimal(100)),
      rules: type.allocationRules.map((rule) => ({
        financialBoxId: rule.financialBoxId,
        percentage: rule.percentage.toString(),
      })),
    };
  });

  return (
    <IncomeClient
      incomeTypes={items}
      activeBoxes={activeBoxes.map((box) => ({ id: box.id, name: box.name }))}
    />
  );
```

- [ ] **Step 4: Manually verify**

```bash
npm run dev
```

Select "Salary" (seeded, 5 rules summing to 100%), confirm all 5 boxes show with correct percentages and sample amounts on 1,000 KWD. Try changing a percentage so the total isn't 100 — confirm the validation message turns red and "Save changes" disables. Fix it back to 100 and save — confirm the toast appears and the page's income-type card still shows "Active". Remove a box and re-add a different one, save, confirm it persists after a page reload.

- [ ] **Step 5: Commit**

```bash
git add components/income/allocation-rules-editor.tsx components/income/income-client.tsx "app/(app)/income/page.tsx"
git commit -m "feat: add allocation-rules editor with bulk save"
```

---

### Task 9: Per-type income transaction table

**Files:**
- Modify: `components/income/income-client.tsx`
- Modify: `app/(app)/income/page.tsx`

**Interfaces:**
- Produces: a transaction table appended below the allocation-rules editor for the currently-selected income type.

- [ ] **Step 1: Update `app/(app)/income/page.tsx`** — for each income type, also fetch its recent transactions with allocations:

```typescript
  const transactionsByType = await prisma.incomeTransaction.findMany({
    where: { userId: session.user.id },
    orderBy: { date: "desc" },
    take: 200,
    include: { allocations: { include: { financialBox: true } } },
  });
```

Group them by `incomeTypeId` and pass to `IncomeClient` as a new prop `transactionsByIncomeTypeId: Record<string, TransactionItem[]>`, where each `TransactionItem` is `{ id, date, amount, description, distribution: string }` — `distribution` is a joined summary string like `"Daily Expenses 35%, Savings 20%, ..."` built from `allocations.map(a => \`${a.financialBox.name} ${a.percentage}%\`).join(", ")`.

- [ ] **Step 2: Render the table in `components/income/income-client.tsx`**, appended below the `AllocationRulesEditor` when a type is selected:

```tsx
              {transactions.length > 0 ? (
                <div className="mt-4 overflow-hidden rounded-2xl border border-border-subtle">
                  <div className="grid grid-cols-[110px_130px_1.5fr_1.6fr] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
                    <span>Date</span>
                    <span>Amount</span>
                    <span>Description</span>
                    <span>Distribution</span>
                  </div>
                  {transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="grid grid-cols-[110px_130px_1.5fr_1.6fr] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
                    >
                      <span className="text-text-muted">
                        {new Date(tx.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                      </span>
                      <span className="tabular-nums font-semibold">{formatAmount(tx.amount)}</span>
                      <span className="text-text-secondary">{tx.description ?? "—"}</span>
                      <span className="text-text-secondary">{tx.distribution}</span>
                    </div>
                  ))}
                </div>
              ) : null}
```

Wire `transactions` from the new `transactionsByIncomeTypeId` prop, looked up by `selectedId` (default to `[]` if none).

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Select "Salary," confirm its 2 seeded transactions (July and August) show with correct amounts and a distribution summary listing all 5 boxes with percentages.

- [ ] **Step 4: Commit**

```bash
git add components/income/income-client.tsx "app/(app)/income/page.tsx"
git commit -m "feat: add per-income-type transaction table"
```

---

### Task 10: "New income type" Drawer

**Files:**
- Create: `components/income/income-type-form-drawer.tsx`
- Modify: `components/income/income-client.tsx`

**Interfaces:**
- Consumes: `Drawer`, `Button` from `components/ui/*`, `createIncomeTypeAction`, `useActionSuccess`, `useToast`.

- [ ] **Step 1: Create `components/income/income-type-form-drawer.tsx`**

```tsx
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { createIncomeTypeAction, type IncomeFormState } from "@/lib/income/actions";

export function IncomeTypeFormDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, formAction, pending] = useActionState<IncomeFormState, FormData>(
    createIncomeTypeAction,
    undefined,
  );
  const { show } = useToast();

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Income type created");
    onClose();
  });

  return (
    <Drawer open={open} onClose={onClose} title="New income type" subtitle="Add a source of income">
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
            Description (optional)
          </span>
          <input
            name="description"
            type="text"
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
        ) : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Creating…" : "Create income type"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire it into `components/income/income-client.tsx`** — add `useState` for `newTypeDrawerOpen`, wire the existing "New income type" `Button`'s `onClick` to open it, and render `<IncomeTypeFormDrawer open={newTypeDrawerOpen} onClose={() => setNewTypeDrawerOpen(false)} />` at the bottom of the component.

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Click "New income type," create one (e.g. "Bonus"), confirm the toast shows, the drawer closes, and it appears in the list marked "Rules incomplete" (no rules yet). Add rules for it via Task 8's editor and confirm it flips to "Active."

- [ ] **Step 4: Commit**

```bash
git add components/income/income-type-form-drawer.tsx components/income/income-client.tsx
git commit -m "feat: add New income type Drawer"
```

---

### Task 11: "Add income" Drawer with live distribution preview

**Files:**
- Create: `components/income/add-income-drawer.tsx`
- Modify: `components/income/income-client.tsx`

**Interfaces:**
- Consumes: `Drawer`, `Select`, `Button` from `components/ui/*`, `recordIncomeTransactionAction`, `useActionSuccess`, `useToast`, `formatAmount`.

- [ ] **Step 1: Create `components/income/add-income-drawer.tsx`**

```tsx
"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { useActionSuccess } from "@/lib/hooks/use-action-success";
import { formatAmount } from "@/lib/money";
import { recordIncomeTransactionAction, type IncomeFormState } from "@/lib/income/actions";

export interface CompleteIncomeTypeOption {
  id: string;
  name: string;
  rules: { boxName: string; percentage: string }[];
}

export function AddIncomeDrawer({
  open,
  onClose,
  completeIncomeTypes,
}: {
  open: boolean;
  onClose: () => void;
  completeIncomeTypes: CompleteIncomeTypeOption[];
}) {
  const [state, formAction, pending] = useActionState<IncomeFormState, FormData>(
    recordIncomeTransactionAction,
    undefined,
  );
  const { show } = useToast();
  const [selectedTypeId, setSelectedTypeId] = useState("");
  const [amount, setAmount] = useState("");

  useActionSuccess(pending, Boolean(state?.error), () => {
    show("Income recorded");
    onClose();
    setSelectedTypeId("");
    setAmount("");
  });

  const selectedType = completeIncomeTypes.find((t) => t.id === selectedTypeId);
  const numericAmount = Number(amount) || 0;

  return (
    <Drawer open={open} onClose={onClose} title="Add income" subtitle="Distributes automatically across your boxes">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Income type
          </span>
          <Select
            name="incomeTypeId"
            required
            placeholder="Choose an income type"
            value={selectedTypeId}
            onChange={(e) => setSelectedTypeId(e.target.value)}
            options={completeIncomeTypes.map((t) => ({ value: t.id, label: t.name }))}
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
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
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

        {selectedType && numericAmount > 0 ? (
          <div className="rounded-xl bg-surface-sunken p-4">
            <p className="text-xs font-semibold uppercase tracking-label text-text-muted">
              Automatic distribution
            </p>
            <div className="mt-2 flex flex-col gap-1.5">
              {selectedType.rules.map((rule) => (
                <div key={rule.boxName} className="flex justify-between text-sm">
                  <span>
                    {rule.boxName} ({rule.percentage}%)
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatAmount((numericAmount * Number(rule.percentage)) / 100)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{state.error}</p>
        ) : null}

        <div className="mt-2 flex gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={pending} className="flex-1">
            {pending ? "Recording…" : "Record income"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Wire it into `components/income/income-client.tsx`** — add `useState` for `addIncomeDrawerOpen`, wire the "Add income" `Button`'s `onClick` to open it, compute `completeIncomeTypes` by filtering `incomeTypes` to `isComplete` ones and mapping each to `{ id, name, rules: rule => ({ boxName: boxNameById.get(rule.financialBoxId), percentage: rule.percentage }) }` (you'll need each income type's rules with box names available in `IncomeClient` — extend `IncomeTypeListItem`'s `rules` entries to carry `boxName` alongside `financialBoxId`/`percentage`, populated in `app/(app)/income/page.tsx` from the already-fetched `activeBoxes` list), and render `<AddIncomeDrawer open={addIncomeDrawerOpen} onClose={...} completeIncomeTypes={completeIncomeTypes} />` at the bottom of the component.

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Click "Add income," select "Salary," type an amount (e.g. 500), confirm the live distribution preview shows all 5 boxes with correct computed amounts (35%/30%/20%/10%/5% of 500). Submit with a date, confirm the toast shows, the drawer closes, and the boxes' balances on `/boxes` and `/dashboard` reflect the new allocation. Confirm an income type with incomplete rules (if you leave one incomplete from earlier testing) does NOT appear in the "Income type" picker's options.

- [ ] **Step 4: Run the full suite and build one final time**

```bash
npm test
npm run build
```

Expected: all tests pass, build succeeds.

- [ ] **Step 5: Commit**

```bash
git add components/income/add-income-drawer.tsx components/income/income-client.tsx "app/(app)/income/page.tsx"
git commit -m "feat: add Add income Drawer with live distribution preview"
```

---

## Notes for Phase 3 onward

- `SearchInput` remains deferred — Phase 3 (Expenses) is its first consumer.
- `Select`'s archived-box exclusion pattern (fetch only `status: "ACTIVE"` boxes for any picker) must be followed by every future phase's box pickers (Commitments, Debts, Expenses).
- The still-open Phase 1 backlog items (`lib/dates.ts` extraction, the manual-adjustment/totalIncome invariant question, Drawer accessibility hardening) remain open — Phase 2 didn't need to resolve them and didn't make them worse.
