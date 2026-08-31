# Phase 1: Dashboard + Financial Boxes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a working Dashboard and Financial Boxes module (list, detail, create/edit/archive/restore, manual adjustment) on top of Phase 0's foundation, backed by a realistic seeded database, and close the three design-system gaps Phase 0's final review deferred here.

**Architecture:** Server Components query Prisma directly and pass data to small Client Components that own Drawer-open state; all mutations are Server Actions using the `useActionState` + bound-args pattern already established in Phase 0's auth actions. Money arithmetic uses `Prisma.Decimal` throughout, never JS `number`, for anything that touches a balance.

**Tech Stack:** Same as Phase 0 (Next.js 16, Prisma/Postgres, Tailwind v4), plus `tailwind-merge`.

**Spec:** `docs/superpowers/specs/2026-08-31-phase1-boxes-dashboard-design.md` (addendum) and `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md` (master — authoritative for screen layouts).

## Global Constraints

- Money fields are `Decimal(14,3)`; all balance arithmetic in Server Actions and the seed script uses `Prisma.Decimal`, never a plain JS `number`, to avoid float precision drift.
- Every Server Action re-derives the user from `auth()` and scopes every read/write by that `userId` — never trusts a client-supplied id's ownership without a `where: { id, userId }` filter (or an ownership check inside the same transaction before acting).
- A box's `currentBalance` can never go negative (PRD Rule 4) — enforced in `recordManualAdjustment` by checking the resulting balance before committing, inside the same `prisma.$transaction` as the write.
- Archiving/restoring a box never touches its balance or history (PRD §8.3).
- Every mutating action calls `revalidatePath` for every route whose displayed data it affects (the list, the detail page, and `/dashboard` when balances change).
- No emoji, sentence case, `font-variant-numeric: tabular-nums` already applied globally to money/date figures via `.tabular-nums` (Phase 0) — use it on every new money/date display.
- No new UI primitive is built before this phase actually consumes it (YAGNI, continuing Phase 0's discipline) — `Select`/`SearchInput` are NOT part of this phase.

---

### Task 1: Complete the design-token theme

**Files:**
- Modify: `app/globals.css`
- Modify: `components/shell/app-header.tsx`
- Modify: `app/(auth)/sign-in/page.tsx`
- Modify: `app/(auth)/sign-up/page.tsx`

**Interfaces:**
- Produces: Tailwind utilities `text-display`, `text-heading`, `text-title`, `text-nav`, `text-body-lg`, `text-label`, `tracking-label`, `tracking-snug`, `ease-standard`; a `drawer-in` and `toast-in` `@keyframes` pair for Tasks 4/5 to consume via `animate-[drawer-in_380ms_var(--ease-drawer)]`-style arbitrary values.

- [ ] **Step 1: Add the typography and tracking tokens to `app/globals.css`'s `@theme` block** (insert after the existing Radii section, before Shadows — exact placement doesn't matter, keep tokens grouped by kind)

```css
  /* Typography scale (font-size + line-height bundled; weight/tracking applied separately) */
  --text-display: 34px;
  --text-display--line-height: 1.12;
  --text-heading: 22px;
  --text-heading--line-height: 1.25;
  --text-title: 20px;
  --text-title--line-height: 1.25;
  --text-nav: 19px;
  --text-nav--line-height: 1.2;
  --text-body-lg: 16px;
  --text-body-lg--line-height: 1.4;
  --text-sm: 14px;
  --text-sm--line-height: 1.4;
  --text-label: 12px;
  --text-label--line-height: 1.3;

  /* Tracking */
  --tracking-tight: -0.02em;
  --tracking-snug: -0.01em;
  --tracking-label: 0.09em;

  /* Motion easings (durations use arbitrary values directly, e.g. duration-[380ms] —
     Tailwind v4 has no named-duration theme namespace) */
  --ease-standard: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-out: cubic-bezier(0, 0, 0.2, 1);
  --ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
```

- [ ] **Step 2: Add the two component keyframes** (append near the end of `app/globals.css`, after the existing `.tabular-nums` rule)

```css
@keyframes drawer-in {
  from {
    transform: translateX(100%);
  }
  to {
    transform: translateX(0);
  }
}

@keyframes toast-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
```

- [ ] **Step 3: Fix the three existing label-tracking call sites to use the new `tracking-label` token instead of Tailwind's default `tracking-wide`**

In `components/shell/app-header.tsx`, find the "Total balance" label `<div>` and change its className from including `tracking-wide` to `tracking-label`. In both `app/(auth)/sign-in/page.tsx` and `app/(auth)/sign-up/page.tsx`, find every `<span>` with `uppercase tracking-wide` (the field label spans above each input) and change `tracking-wide` to `tracking-label`. Do not change anything else in these files — this is a one-word find/replace in each of the 5 call sites (1 in app-header, 2 in sign-in, 2 in sign-up).

- [ ] **Step 4: Verify the build and existing tests still pass**

```bash
npm run build
npm test
```

Expected: build succeeds, all existing tests still pass (no test asserted the old `tracking-wide` class, so this is a safe visual-only change — confirm by grepping if unsure: `grep -rn "tracking-wide" app/ components/` should now return nothing).

- [ ] **Step 5: Commit**

```bash
git add app/globals.css components/shell/app-header.tsx "app/(auth)/sign-in/page.tsx" "app/(auth)/sign-up/page.tsx"
git commit -m "feat: complete design-token theme (typography, tracking, motion)"
```

---

### Task 2: Adopt `tailwind-merge` for className conflict resolution

**Files:**
- Modify: `components/ui/button.tsx`
- Modify: `components/ui/button.test.tsx`
- Modify: `components/ui/card.tsx`
- Modify: `components/ui/card.test.tsx`
- Modify: `components/ui/icon-button.tsx`

**Interfaces:**
- Produces: a shared `cn(...classes: Array<string | undefined | false>): string` helper at `lib/cn.ts`, used by every primitive from here on (including Tasks 4-6's new ones).

- [ ] **Step 1: Install `tailwind-merge`**

```bash
npm install tailwind-merge
```

- [ ] **Step 2: Create `lib/cn.ts`**

```typescript
import { twMerge } from "tailwind-merge";

export function cn(...classes: Array<string | undefined | false | null>): string {
  return twMerge(classes.filter(Boolean).join(" "));
}
```

- [ ] **Step 3: Write the failing regression test for `Button`** (add to the existing `components/ui/button.test.tsx`, don't replace the file)

```tsx
it("lets a caller-supplied className override a conflicting base class", () => {
  render(
    <Button variant="primary" className="bg-blue-600">
      Save
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Save" });
  expect(button).toHaveClass("bg-blue-600");
  expect(button).not.toHaveClass("bg-black");
});
```

- [ ] **Step 4: Run it to verify it fails**

```bash
npm test -- button.test.tsx
```

Expected: FAIL — the current naive `[base, className].join(" ")` implementation puts `bg-black` (from `VARIANT_CLASSES.primary`) after `bg-blue-600` in the class string, but Tailwind resolves conflicts by stylesheet order not attribute order, so `bg-black` wins and `toHaveClass("bg-blue-600")` still passes (both classes are present) — **but** `not.toHaveClass("bg-black")` fails, since `bg-black` is still literally in the className string even though `cn()` hasn't been applied yet. This proves the current implementation never removes the losing class, which is exactly the bug.

- [ ] **Step 5: Update `components/ui/button.tsx`** to use `cn()` instead of the manual `.filter(Boolean).join(" ")`

Replace the import line and the `classes` construction:

```tsx
import { type ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/cn";
```

```tsx
    const classes = cn(
      "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
      VARIANT_CLASSES[variant],
      variant !== "link" ? SIZE_CLASSES[size] : "",
      fullWidth ? "w-full" : "",
      className,
    );

    return <button ref={ref} className={classes} {...props} />;
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
npm test -- button.test.tsx
```

Expected: PASS (4 tests, including the new one).

- [ ] **Step 7: Repeat the same pattern for `Card`** — write the failing test first:

```tsx
// add to components/ui/card.test.tsx
it("lets a caller-supplied className override a conflicting base class", () => {
  render(
    <Card data-testid="card" className="shadow-card">
      Content
    </Card>,
  );
  expect(screen.getByTestId("card")).toHaveClass("shadow-card");
  expect(screen.getByTestId("card")).not.toHaveClass("shadow-panel");
});
```

```bash
npm test -- card.test.tsx
```

Expected: FAIL (same reasoning as Button — `shadow-panel` is still present in the className string).

Update `components/ui/card.tsx`:

```tsx
import { type HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const classes = cn("rounded-3xl bg-surface-card shadow-panel", className);
  return <div className={classes} {...props} />;
}
```

```bash
npm test -- card.test.tsx
```

Expected: PASS (2 tests).

- [ ] **Step 8: Update `components/ui/icon-button.tsx`** to use `cn()` (no dedicated test exists for this one per Phase 0 — none added here either, it's covered transitively by any component that uses it with an override; this task is about consistency, not new coverage)

```tsx
import { type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  "aria-label": string;
}

export function IconButton({ icon, className, ...props }: IconButtonProps) {
  const classes = cn(
    "flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none",
    className,
  );

  return (
    <button className={classes} {...props}>
      <Icon name={icon} />
    </button>
  );
}
```

- [ ] **Step 9: Run the full suite to confirm no regressions**

```bash
npm test
```

Expected: all tests pass, including the two new regression tests.

- [ ] **Step 10: Commit**

```bash
git add lib/cn.ts components/ui/button.tsx components/ui/button.test.tsx components/ui/card.tsx components/ui/card.test.tsx components/ui/icon-button.tsx package.json package-lock.json
git commit -m "feat: adopt tailwind-merge for className conflict resolution"
```

---

### Task 3: Signed currency formatting

**Files:**
- Modify: `lib/money.ts`
- Modify: `lib/money.test.ts`

**Interfaces:**
- Produces: `formatAmount(value, { decimals?, signed? })` — `signed: true` prefixes `+`/`−` and keeps the `KWD` suffix.

- [ ] **Step 1: Write the failing tests** (add to the existing `lib/money.test.ts`)

```typescript
describe("formatAmount with signed option", () => {
  it("prefixes a positive value with + and keeps the KWD suffix", () => {
    expect(formatAmount(400, { signed: true })).toBe("+400.000 KWD");
  });

  it("prefixes a negative value with the real minus glyph and keeps the KWD suffix", () => {
    expect(formatAmount(-42.5, { signed: true })).toBe("−42.500 KWD");
  });

  it("defaults to unsigned (absolute value, no prefix) when signed is omitted", () => {
    expect(formatAmount(-42.5)).toBe("42.500 KWD");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/money.test.ts
```

Expected: FAIL — `formatAmount(400, { signed: true })` currently ignores the `signed` option and returns `"400.000 KWD"` (no `+`).

- [ ] **Step 3: Update `lib/money.ts`**

```typescript
const MINUS_SIGN = "−";

function toNumber(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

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

export function formatSigned(
  value: number | string,
  options: { decimals?: number } = {},
): string {
  const decimals = options.decimals ?? 3;
  const numeric = toNumber(value);
  const sign = numeric < 0 ? MINUS_SIGN : "+";
  const formatted = Math.abs(numeric).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${formatted}`;
}
```

(`formatSigned` is unchanged — included above only so the file's full intended content is unambiguous.)

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/money.test.ts
```

Expected: PASS (9 tests: 6 pre-existing + 3 new).

- [ ] **Step 5: Commit**

```bash
git add lib/money.ts lib/money.test.ts
git commit -m "feat: add signed option to formatAmount for debit/credit display"
```

---

### Task 4: Drawer primitive

**Files:**
- Create: `components/ui/drawer.tsx`
- Test: `components/ui/drawer.test.tsx`

**Interfaces:**
- Consumes: `IconButton` from `components/ui/icon-button.tsx`, `cn` from `lib/cn.ts`.
- Produces: `Drawer({ open, onClose, title, subtitle?, children })`. Viewport-fixed (not shell-relative — a deliberate simplification versus the mock's shell-relative positioning, since a fixed overlay is simpler, standard, and the visual difference is a few pixels past a rounded corner).

- [ ] **Step 1: Write the failing test**

```tsx
// components/ui/drawer.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Drawer } from "./drawer";

describe("Drawer", () => {
  it("renders nothing when closed", () => {
    render(
      <Drawer open={false} onClose={() => {}} title="Create box">
        Body
      </Drawer>,
    );
    expect(screen.queryByText("Create box")).not.toBeInTheDocument();
  });

  it("renders the title, subtitle, and children when open", () => {
    render(
      <Drawer open title="Create box" subtitle="Add a new financial box" onClose={() => {}}>
        <p>Form goes here</p>
      </Drawer>,
    );
    expect(screen.getByText("Create box")).toBeInTheDocument();
    expect(screen.getByText("Add a new financial box")).toBeInTheDocument();
    expect(screen.getByText("Form goes here")).toBeInTheDocument();
  });

  it("calls onClose when the close button is clicked", async () => {
    const onClose = vi.fn();
    render(
      <Drawer open title="Create box" onClose={onClose}>
        Body
      </Drawer>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- drawer.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/drawer.tsx`**

```tsx
import { type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}

export function Drawer({ open, onClose, title, subtitle, children, className }: DrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} aria-hidden="true" />
      <div
        className={cn(
          "absolute right-0 top-0 flex h-full w-[460px] flex-col bg-surface-card shadow-panel",
          "animate-[drawer-in_380ms_var(--ease-out,cubic-bezier(.16,1,.3,1))_forwards]",
          className,
        )}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between border-b border-border-subtle px-8 py-7">
          <div>
            <h2 className="text-heading font-extrabold tracking-tight text-text-strong">
              {title}
            </h2>
            {subtitle ? <p className="mt-1 text-sm text-text-secondary">{subtitle}</p> : null}
          </div>
          <IconButton icon="x" aria-label="Close" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-auto px-8 py-6">{children}</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- drawer.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add components/ui/drawer.tsx components/ui/drawer.test.tsx
git commit -m "feat: add Drawer primitive"
```

---

### Task 5: Toast primitive

**Files:**
- Create: `components/ui/toast.tsx`
- Test: `components/ui/toast.test.tsx`
- Modify: `app/(app)/layout.tsx`

**Interfaces:**
- Produces: `ToastProvider({ children })`, `useToast(): { show: (message: string) => void }`.
- Consumed by: every future create/edit/pay Drawer form (starting with Task 10/11 in this phase) to confirm a successful mutation.

- [ ] **Step 1: Write the failing test**

```tsx
// components/ui/toast.test.tsx
/** @vitest-environment jsdom */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ToastProvider, useToast } from "./toast";

function TestButton() {
  const { show } = useToast();
  return <button onClick={() => show("Box created")}>Trigger</button>;
}

describe("Toast", () => {
  it("shows a message after show() is called, and hides it after the auto-dismiss delay", async () => {
    render(
      <ToastProvider>
        <TestButton />
      </ToastProvider>,
    );

    expect(screen.queryByText("Box created")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Trigger" }));
    expect(screen.getByText("Box created")).toBeInTheDocument();

    await waitFor(
      () => expect(screen.queryByText("Box created")).not.toBeInTheDocument(),
      { timeout: 3500 },
    );
  });

  it("throws when useToast is called outside a ToastProvider", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    function Broken() {
      useToast();
      return null;
    }
    expect(() => render(<Broken />)).toThrow("useToast must be used within a ToastProvider");
    consoleError.mockRestore();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- toast.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/toast.tsx`**

```tsx
"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

interface ToastContextValue {
  show: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const AUTO_DISMISS_MS = 2600;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);

  const show = useCallback((next: string) => {
    setMessage(next);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {message ? (
        <div
          role="status"
          className="fixed bottom-6 left-6 z-50 animate-[toast-in_220ms_ease-out_forwards] rounded-full bg-surface-inverse px-4 py-3 text-sm text-white shadow-raised"
        >
          {message}
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- toast.test.tsx
```

Expected: PASS (2 tests). The auto-dismiss test takes ~2.6s real time — that's expected, not a hang.

- [ ] **Step 5: Wrap the authenticated app shell in `ToastProvider`** — edit `app/(app)/layout.tsx`, adding the import and wrapping `{children}`:

```tsx
import { ToastProvider } from "@/components/ui/toast";
```

```tsx
        <AppHeader
          userName={session.user.name ?? session.user.email ?? "Account"}
          totalBalance={_sum.currentBalance?.toString() ?? "0"}
        />
        <div className="flex-1 overflow-auto px-7 py-6">
          <ToastProvider>{children}</ToastProvider>
        </div>
```

- [ ] **Step 6: Verify the build still succeeds**

```bash
npm run build
```

Expected: succeeds (a Client Component rendered from a Server Component layout is a standard, supported pattern).

- [ ] **Step 7: Commit**

```bash
git add components/ui/toast.tsx components/ui/toast.test.tsx "app/(app)/layout.tsx"
git commit -m "feat: add Toast primitive and wire it into the app shell"
```

---

### Task 6: EmptyState primitive

**Files:**
- Create: `components/ui/empty-state.tsx`
- Test: `components/ui/empty-state.test.tsx`

**Interfaces:**
- Consumes: `Icon`/`IconName` from `components/ui/icon.tsx`.
- Produces: `EmptyState({ icon, message, action? })`.

- [ ] **Step 1: Write the failing test**

```tsx
// components/ui/empty-state.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";

describe("EmptyState", () => {
  it("renders the icon, message, and optional action", () => {
    render(
      <EmptyState
        icon="package"
        message="No boxes yet"
        action={<button>Create your first box</button>}
      />,
    );
    expect(screen.getByText("No boxes yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create your first box" })).toBeInTheDocument();
  });

  it("renders without an action", () => {
    render(<EmptyState icon="package" message="No boxes yet" />);
    expect(screen.getByText("No boxes yet")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- empty-state.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/empty-state.tsx`**

```tsx
import { type ReactNode } from "react";
import { Icon, type IconName } from "./icon";

export function EmptyState({
  icon,
  message,
  action,
}: {
  icon: IconName;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-default py-16 text-center">
      <Icon name={icon} size={28} className="text-text-muted" />
      <p className="text-text-secondary">{message}</p>
      {action}
    </div>
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- empty-state.test.tsx
```

Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add components/ui/empty-state.tsx components/ui/empty-state.test.tsx
git commit -m "feat: add EmptyState primitive"
```

---

### Task 7: Real seed script

**Files:**
- Modify: `prisma/seed.ts`

**Interfaces:**
- Produces: a fully-seeded dev database matching the master spec's example data, internally consistent by construction (every box's `currentBalance`/`totalIncome`/`totalExpenses` is computed from its actual `FinancialTransaction` rows, never hand-typed as a separate, potentially-drifting number).

- [ ] **Step 1: Replace `prisma/seed.ts`'s stub with the real seed script**

```typescript
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";
import { hashPassword } from "../lib/auth/password";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const D = (value: string) => new Prisma.Decimal(value);

type BoxKey = "dailyExpenses" | "savings" | "commitments" | "charity" | "emergencyFund" | "travel";

interface BoxLedger {
  balance: Prisma.Decimal;
  totalIncome: Prisma.Decimal;
  totalExpenses: Prisma.Decimal;
}

async function main() {
  console.log("Seeding database...");

  const passwordHash = await hashPassword("password123");
  const user = await prisma.user.create({
    data: { name: "Noura Al-Sabah", email: "noura@example.com", passwordHash },
  });
  console.log(`Created user noura@example.com / password123 (id ${user.id})`);

  const boxDefs: Record<BoxKey, { name: string; description: string }> = {
    dailyExpenses: { name: "Daily Expenses", description: "Groceries, transport, and everyday spending" },
    savings: { name: "Savings", description: "Long-term savings" },
    commitments: { name: "Commitments", description: "Rent, bills, and recurring obligations" },
    charity: { name: "Charity", description: "Charitable giving" },
    emergencyFund: { name: "Emergency Fund", description: "Rainy-day reserve" },
    travel: { name: "Travel", description: "Trip savings (archived)" },
  };

  const boxes: Record<BoxKey, { id: string }> = {} as Record<BoxKey, { id: string }>;
  const ledger: Record<BoxKey, BoxLedger> = {} as Record<BoxKey, BoxLedger>;

  for (const [key, def] of Object.entries(boxDefs) as [BoxKey, (typeof boxDefs)[BoxKey]][]) {
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: def.name, description: def.description },
    });
    boxes[key] = box;
    ledger[key] = { balance: D("0"), totalIncome: D("0"), totalExpenses: D("0") };
  }

  function credit(key: BoxKey, amount: Prisma.Decimal) {
    ledger[key].balance = ledger[key].balance.add(amount);
    ledger[key].totalIncome = ledger[key].totalIncome.add(amount);
  }

  function debit(key: BoxKey, amount: Prisma.Decimal) {
    ledger[key].balance = ledger[key].balance.sub(amount);
    ledger[key].totalExpenses = ledger[key].totalExpenses.add(amount);
  }

  // --- Income types + allocation rules (each must sum to exactly 100%) ---
  const salary = await prisma.incomeType.create({
    data: { userId: user.id, name: "Salary", description: "Monthly employment income" },
  });
  const salaryRules: [BoxKey, string][] = [
    ["dailyExpenses", "35.00"],
    ["commitments", "30.00"],
    ["savings", "20.00"],
    ["emergencyFund", "10.00"],
    ["charity", "5.00"],
  ];
  for (const [key, pct] of salaryRules) {
    await prisma.incomeAllocationRule.create({
      data: { incomeTypeId: salary.id, financialBoxId: boxes[key].id, percentage: D(pct) },
    });
  }

  const freelance = await prisma.incomeType.create({
    data: { userId: user.id, name: "Freelance Income", description: "Contract and project work" },
  });
  const freelanceRules: [BoxKey, string][] = [
    ["dailyExpenses", "50.00"],
    ["savings", "30.00"],
    ["emergencyFund", "20.00"],
  ];
  for (const [key, pct] of freelanceRules) {
    await prisma.incomeAllocationRule.create({
      data: { incomeTypeId: freelance.id, financialBoxId: boxes[key].id, percentage: D(pct) },
    });
  }

  const gift = await prisma.incomeType.create({
    data: { userId: user.id, name: "Gift", description: "Money received as a gift" },
  });
  const giftRules: [BoxKey, string][] = [
    ["savings", "70.00"],
    ["charity", "30.00"],
  ];
  for (const [key, pct] of giftRules) {
    await prisma.incomeAllocationRule.create({
      data: { incomeTypeId: gift.id, financialBoxId: boxes[key].id, percentage: D(pct) },
    });
  }

  const business = await prisma.incomeType.create({
    data: { userId: user.id, name: "Business Income", description: "Side-business revenue" },
  });
  const businessRules: [BoxKey, string][] = [
    ["dailyExpenses", "40.00"],
    ["savings", "30.00"],
    ["commitments", "20.00"],
    ["emergencyFund", "10.00"],
  ];
  for (const [key, pct] of businessRules) {
    await prisma.incomeAllocationRule.create({
      data: { incomeTypeId: business.id, financialBoxId: boxes[key].id, percentage: D(pct) },
    });
  }

  // --- Income transactions (5 total) ---
  const incomeTransactions: { incomeTypeId: string; rules: [BoxKey, string][]; amount: string; date: string; description: string }[] = [
    { incomeTypeId: salary.id, rules: salaryRules, amount: "1600.000", date: "2026-07-01", description: "July salary" },
    { incomeTypeId: salary.id, rules: salaryRules, amount: "1600.000", date: "2026-08-01", description: "August salary" },
    { incomeTypeId: freelance.id, rules: freelanceRules, amount: "450.000", date: "2026-08-15", description: "Website project" },
    { incomeTypeId: gift.id, rules: giftRules, amount: "100.000", date: "2026-08-10", description: "Birthday gift" },
    { incomeTypeId: business.id, rules: businessRules, amount: "300.000", date: "2026-08-20", description: "Consulting" },
  ];

  for (const tx of incomeTransactions) {
    const incomeTransaction = await prisma.incomeTransaction.create({
      data: {
        userId: user.id,
        incomeTypeId: tx.incomeTypeId,
        amount: D(tx.amount),
        date: new Date(tx.date),
        description: tx.description,
      },
    });
    for (const [key, pct] of tx.rules) {
      const amount = D(tx.amount).mul(D(pct)).div(100);
      await prisma.incomeAllocation.create({
        data: {
          incomeTransactionId: incomeTransaction.id,
          financialBoxId: boxes[key].id,
          percentage: D(pct),
          amount,
        },
      });
      await prisma.financialTransaction.create({
        data: {
          userId: user.id,
          financialBoxId: boxes[key].id,
          transactionType: "INCOME_ALLOCATION",
          amount,
          direction: "IN",
          referenceType: "IncomeTransaction",
          referenceId: incomeTransaction.id,
          description: tx.description,
          transactionDate: new Date(tx.date),
        },
      });
      credit(key, amount);
    }
  }

  // --- Expense categories + 8 expenses (all from Daily Expenses) ---
  const categoryNames = [
    "Food",
    "Transportation",
    "Shopping",
    "Entertainment",
    "Healthcare",
    "Utilities",
    "Housing",
    "Education",
    "Other",
  ];
  const categories: Record<string, { id: string }> = {};
  for (const name of categoryNames) {
    categories[name] = await prisma.expenseCategory.create({ data: { userId: user.id, name } });
  }

  const expenses: { category: string; amount: string; date: string; description: string }[] = [
    { category: "Food", amount: "25.000", date: "2026-08-03", description: "Grocery shopping" },
    { category: "Transportation", amount: "15.000", date: "2026-08-05", description: "Fuel" },
    { category: "Shopping", amount: "40.000", date: "2026-08-08", description: "Clothing" },
    { category: "Entertainment", amount: "20.000", date: "2026-08-12", description: "Cinema" },
    { category: "Healthcare", amount: "35.000", date: "2026-08-14", description: "Pharmacy" },
    { category: "Utilities", amount: "28.000", date: "2026-08-18", description: "Electricity bill" },
    { category: "Food", amount: "18.500", date: "2026-08-22", description: "Restaurant" },
    { category: "Education", amount: "60.000", date: "2026-08-25", description: "Course fee" },
  ];

  for (const exp of expenses) {
    const expense = await prisma.expense.create({
      data: {
        userId: user.id,
        financialBoxId: boxes.dailyExpenses.id,
        categoryId: categories[exp.category].id,
        amount: D(exp.amount),
        date: new Date(exp.date),
        description: exp.description,
      },
    });
    await prisma.financialTransaction.create({
      data: {
        userId: user.id,
        financialBoxId: boxes.dailyExpenses.id,
        transactionType: "EXPENSE",
        amount: D(exp.amount),
        direction: "OUT",
        referenceType: "Expense",
        referenceId: expense.id,
        description: exp.description,
        transactionDate: new Date(exp.date),
      },
    });
    debit("dailyExpenses", D(exp.amount));
  }

  // --- Commitments (4), with payment instances for Jul/Aug/Sep 2026 ---
  interface CommitmentDef {
    name: string;
    monthlyAmount: string;
    startDate: string;
    endDate: string;
    dueDay: number;
    months: { date: string; paid: boolean }[];
  }
  const commitmentDefs: CommitmentDef[] = [
    {
      name: "Rent",
      monthlyAmount: "250.000",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      dueDay: 1,
      months: [
        { date: "2026-07-01", paid: true },
        { date: "2026-08-01", paid: true },
        { date: "2026-09-01", paid: false },
      ],
    },
    {
      name: "Internet",
      monthlyAmount: "25.000",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      dueDay: 5,
      months: [
        { date: "2026-07-05", paid: true },
        { date: "2026-08-05", paid: false }, // deliberately overdue: due date already passed, still pending
        { date: "2026-09-05", paid: false },
      ],
    },
    {
      name: "Phone bill",
      monthlyAmount: "12.000",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      dueDay: 10,
      months: [
        { date: "2026-07-10", paid: true },
        { date: "2026-08-10", paid: true },
        { date: "2026-09-10", paid: false },
      ],
    },
    {
      name: "Car insurance",
      monthlyAmount: "30.000",
      startDate: "2026-06-01",
      endDate: "2027-05-31",
      dueDay: 15,
      months: [
        { date: "2026-06-15", paid: true },
        { date: "2026-07-15", paid: true },
        { date: "2026-08-15", paid: true },
        { date: "2026-09-15", paid: false },
      ],
    },
  ];

  for (const def of commitmentDefs) {
    const commitment = await prisma.commitment.create({
      data: {
        userId: user.id,
        financialBoxId: boxes.commitments.id,
        name: def.name,
        monthlyAmount: D(def.monthlyAmount),
        startDate: new Date(def.startDate),
        endDate: new Date(def.endDate),
        dueDay: def.dueDay,
      },
    });
    for (const month of def.months) {
      const payment = await prisma.commitmentPayment.create({
        data: {
          commitmentId: commitment.id,
          financialBoxId: boxes.commitments.id,
          amount: D(def.monthlyAmount),
          dueDate: new Date(month.date),
          paymentDate: month.paid ? new Date(month.date) : null,
          status: month.paid ? "PAID" : "PENDING",
        },
      });
      if (month.paid) {
        await prisma.financialTransaction.create({
          data: {
            userId: user.id,
            financialBoxId: boxes.commitments.id,
            transactionType: "COMMITMENT_PAYMENT",
            amount: D(def.monthlyAmount),
            direction: "OUT",
            referenceType: "CommitmentPayment",
            referenceId: payment.id,
            description: `${def.name} payment`,
            transactionDate: new Date(month.date),
          },
        });
        debit("commitments", D(def.monthlyAmount));
      }
    }
  }

  // --- Debts (4: 2 I_OWE, 2 OWED_TO_ME), each with one payment ---
  interface DebtDef {
    name: string;
    direction: "I_OWE" | "OWED_TO_ME";
    personName: string;
    originalAmount: string;
    payment: { amount: string; date: string; box: BoxKey };
  }
  const debtDefs: DebtDef[] = [
    {
      name: "Personal loan",
      direction: "I_OWE",
      personName: "Ahmed",
      originalAmount: "2000.000",
      payment: { amount: "150.000", date: "2026-08-05", box: "commitments" },
    },
    {
      name: "Car loan",
      direction: "I_OWE",
      personName: "Gulf Bank",
      originalAmount: "5000.000",
      payment: { amount: "100.000", date: "2026-08-12", box: "commitments" },
    },
    {
      name: "Money lent to Sara",
      direction: "OWED_TO_ME",
      personName: "Sara",
      originalAmount: "500.000",
      payment: { amount: "100.000", date: "2026-08-18", box: "dailyExpenses" },
    },
    {
      name: "Money lent to Khalid",
      direction: "OWED_TO_ME",
      personName: "Khalid",
      originalAmount: "300.000",
      payment: { amount: "50.000", date: "2026-08-22", box: "savings" },
    },
  ];

  for (const def of debtDefs) {
    const remainingAfterPayment = D(def.originalAmount).sub(D(def.payment.amount));
    const debt = await prisma.debt.create({
      data: {
        userId: user.id,
        name: def.name,
        direction: def.direction,
        personName: def.personName,
        originalAmount: D(def.originalAmount),
        remainingAmount: remainingAfterPayment,
        startDate: new Date("2026-06-01"),
      },
    });
    const payment = await prisma.debtPayment.create({
      data: {
        debtId: debt.id,
        financialBoxId: boxes[def.payment.box].id,
        amount: D(def.payment.amount),
        paymentDate: new Date(def.payment.date),
      },
    });
    const isCredit = def.direction === "OWED_TO_ME";
    await prisma.financialTransaction.create({
      data: {
        userId: user.id,
        financialBoxId: boxes[def.payment.box].id,
        transactionType: "DEBT_PAYMENT",
        amount: D(def.payment.amount),
        direction: isCredit ? "IN" : "OUT",
        referenceType: "DebtPayment",
        referenceId: payment.id,
        description: `${def.name} payment`,
        transactionDate: new Date(def.payment.date),
      },
    });
    if (isCredit) {
      credit(def.payment.box, D(def.payment.amount));
    } else {
      debit(def.payment.box, D(def.payment.amount));
    }
  }

  // --- Write final computed balances to each box ---
  for (const [key, box] of Object.entries(boxes) as [BoxKey, { id: string }][]) {
    const l = ledger[key];
    if (l.balance.isNegative()) {
      throw new Error(`Seed data bug: box "${key}" would end up with a negative balance (${l.balance.toString()})`);
    }
    await prisma.financialBox.update({
      where: { id: box.id },
      data: { currentBalance: l.balance, totalIncome: l.totalIncome, totalExpenses: l.totalExpenses },
    });
  }

  await prisma.financialBox.update({
    where: { id: boxes.travel.id },
    data: { status: "ARCHIVED" },
  });

  console.log("Seed complete.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
```

- [ ] **Step 2: Run the seed against the dev database**

```bash
npm run db:seed
```

Expected: "Seed complete." with no thrown "negative balance" error. If the guard throws, do not adjust the guard — fix the underlying seed data (an amount or rule) so every box ends up non-negative, since that guard exists specifically to catch a real PRD Rule 4 violation in the seed data itself.

- [ ] **Step 3: Manually verify the seeded data looks right**

```bash
docker compose exec postgres psql -U personal_finance -d personal_finance -c \
  'SELECT name, status, "currentBalance", "totalIncome", "totalExpenses" FROM "FinancialBox" ORDER BY name;'
```

Expected: 6 rows, `Travel` shows `status = ARCHIVED`, every `currentBalance` is `>= 0`.

- [ ] **Step 4: Re-run the seed to confirm it's safe to re-run during development**

```bash
npx prisma migrate reset --skip-seed --force
npm run db:seed
```

Expected: succeeds again from a clean schema (this is a dev-only reset workflow, not applicable to the test database, which has its own lifecycle via `db:migrate:test`).

- [ ] **Step 5: Commit**

```bash
git add prisma/seed.ts
git commit -m "feat: add real seed script with computed, internally-consistent box balances"
```

---

### Task 8: Box Server Actions — create and update

**Files:**
- Create: `lib/boxes/actions.ts`
- Test: `lib/boxes/actions.test.ts`

**Interfaces:**
- Consumes: `prisma` from `lib/db.ts`, `auth` from `@/auth`.
- Produces: `BoxFormState = { error?: string } | undefined`; `createBoxAction(prevState, formData): Promise<BoxFormState>`; `updateBoxAction(boxId, prevState, formData): Promise<BoxFormState>`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/boxes/actions.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

// next/cache's revalidatePath throws "Invariant: static generation store missing"
// outside a real Next.js request context — mock it so these actions are testable
// in a plain Vitest environment. This mock covers the whole file, including the
// actions Task 9 appends here later.
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { auth } from "@/auth";
import { createBoxAction, updateBoxAction } from "./actions";

async function createTestUser() {
  return prisma.user.create({
    data: {
      name: "Test User",
      email: "boxes-test@example.com",
      passwordHash: await hashPassword("irrelevant"),
    },
  });
}

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createBoxAction", () => {
  afterEach(resetDb);

  it("creates a box owned by the authenticated user", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createBoxAction(undefined, formData({ name: "Travel", description: "Trip fund" }));

    expect(result).toBeUndefined();
    const box = await prisma.financialBox.findFirstOrThrow({ where: { userId: user.id } });
    expect(box).toMatchObject({ name: "Travel", description: "Trip fund" });
    expect(box.currentBalance.toString()).toBe("0");
  });

  it("rejects an empty name", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);

    const result = await createBoxAction(undefined, formData({ name: "  " }));

    expect(result?.error).toBeTruthy();
    await expect(prisma.financialBox.findFirst({ where: { userId: user.id } })).resolves.toBeNull();
  });
});

describe("updateBoxAction", () => {
  afterEach(resetDb);

  it("updates name and description for a box the user owns", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({ data: { userId: user.id, name: "Old name" } });

    const result = await updateBoxAction(
      box.id,
      undefined,
      formData({ name: "New name", description: "New description" }),
    );

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated).toMatchObject({ name: "New name", description: "New description" });
  });

  it("refuses to update a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({ data: { userId: owner.id, name: "Owner's box" } });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await updateBoxAction(box.id, undefined, formData({ name: "Hijacked" }));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.name).toBe("Owner's box");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/boxes/actions.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/boxes/actions.ts`** (create the file with just these two actions for now — Task 9 appends the rest)

```typescript
"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";

export type BoxFormState = { error?: string } | undefined;

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Unauthorized");
  return session.user.id;
}

const boxSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
});

export async function createBoxAction(
  _prevState: BoxFormState,
  formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const parsed = boxSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  await prisma.financialBox.create({
    data: { userId, name: parsed.data.name, description: parsed.data.description },
  });

  revalidatePath("/boxes");
  revalidatePath("/dashboard");
}

export async function updateBoxAction(
  boxId: string,
  _prevState: BoxFormState,
  formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const parsed = boxSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { name: parsed.data.name, description: parsed.data.description },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }

  revalidatePath("/boxes");
  revalidatePath(`/boxes/${boxId}`);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/boxes/actions.test.ts
```

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/boxes/actions.ts lib/boxes/actions.test.ts
git commit -m "feat: add createBoxAction and updateBoxAction"
```

---

### Task 9: Box Server Actions — archive, restore, manual adjustment

**Files:**
- Modify: `lib/boxes/actions.ts`
- Modify: `lib/boxes/actions.test.ts`

**Interfaces:**
- Produces (appended to the existing file): `archiveBoxAction(boxId, prevState, formData)`, `restoreBoxAction(boxId, prevState, formData)`, `recordManualAdjustmentAction(boxId, prevState, formData)`.

- [ ] **Step 1: Write the failing tests** (append to `lib/boxes/actions.test.ts`)

```typescript
import { archiveBoxAction, restoreBoxAction, recordManualAdjustmentAction } from "./actions";

describe("archiveBoxAction and restoreBoxAction", () => {
  afterEach(resetDb);

  it("archives a box without touching its balance", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Travel", currentBalance: "150.000" },
    });

    const result = await archiveBoxAction(box.id, undefined, new FormData());

    expect(result).toBeUndefined();
    const archived = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.currentBalance.toString()).toBe("150.000");
  });

  it("restores an archived box back to active", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Travel", status: "ARCHIVED" },
    });

    const result = await restoreBoxAction(box.id, undefined, new FormData());

    expect(result).toBeUndefined();
    const restored = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(restored.status).toBe("ACTIVE");
  });
});

describe("recordManualAdjustmentAction", () => {
  afterEach(resetDb);

  function adjustmentFormData(amount: string, description?: string) {
    const fd = new FormData();
    fd.set("amount", amount);
    if (description) fd.set("description", description);
    return fd;
  }

  it("credits the box and records a MANUAL_ADJUSTMENT transaction for a positive amount", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "100.000" },
    });

    const result = await recordManualAdjustmentAction(
      box.id,
      undefined,
      adjustmentFormData("50.000", "Found cash"),
    );

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated.currentBalance.toString()).toBe("150.000");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id },
    });
    expect(transaction).toMatchObject({ transactionType: "MANUAL_ADJUSTMENT", direction: "IN" });
    expect(transaction.amount.toString()).toBe("50.000");
  });

  it("debits the box for a negative amount", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "100.000" },
    });

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-30.000"));

    expect(result).toBeUndefined();
    const updated = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(updated.currentBalance.toString()).toBe("70.000");
    const transaction = await prisma.financialTransaction.findFirstOrThrow({
      where: { financialBoxId: box.id },
    });
    expect(transaction).toMatchObject({ transactionType: "MANUAL_ADJUSTMENT", direction: "OUT" });
    expect(transaction.amount.toString()).toBe("30.000");
  });

  it("rejects an adjustment that would push the balance negative", async () => {
    const user = await createTestUser();
    vi.mocked(auth).mockResolvedValue({ user: { id: user.id } } as never);
    const box = await prisma.financialBox.create({
      data: { userId: user.id, name: "Savings", currentBalance: "20.000" },
    });

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("-50.000"));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("20.000");
    await expect(
      prisma.financialTransaction.findFirst({ where: { financialBoxId: box.id } }),
    ).resolves.toBeNull();
  });

  it("refuses to adjust a box owned by a different user", async () => {
    const owner = await createTestUser();
    const attacker = await prisma.user.create({
      data: { name: "Attacker", email: "attacker@example.com", passwordHash: await hashPassword("x") },
    });
    const box = await prisma.financialBox.create({
      data: { userId: owner.id, name: "Owner's box", currentBalance: "100.000" },
    });
    vi.mocked(auth).mockResolvedValue({ user: { id: attacker.id } } as never);

    const result = await recordManualAdjustmentAction(box.id, undefined, adjustmentFormData("500.000"));

    expect(result?.error).toBeTruthy();
    const unchanged = await prisma.financialBox.findUniqueOrThrow({ where: { id: box.id } });
    expect(unchanged.currentBalance.toString()).toBe("100.000");
    await expect(
      prisma.financialTransaction.findFirst({ where: { financialBoxId: box.id } }),
    ).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/boxes/actions.test.ts
```

Expected: FAIL — `archiveBoxAction`, `restoreBoxAction`, `recordManualAdjustmentAction` not exported.

- [ ] **Step 3: Append the three actions to `lib/boxes/actions.ts`**

```typescript
import { Prisma } from "@prisma/client";
```

(add this import at the top, alongside the existing ones)

```typescript
export async function archiveBoxAction(
  boxId: string,
  _prevState: BoxFormState,
  _formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { status: "ARCHIVED" },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }
  revalidatePath("/boxes");
  revalidatePath(`/boxes/${boxId}`);
}

export async function restoreBoxAction(
  boxId: string,
  _prevState: BoxFormState,
  _formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const result = await prisma.financialBox.updateMany({
    where: { id: boxId, userId },
    data: { status: "ACTIVE" },
  });
  if (result.count === 0) {
    return { error: "Box not found" };
  }
  revalidatePath("/boxes");
  revalidatePath(`/boxes/${boxId}`);
}

const adjustmentSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Number(value)) && value !== "", "Enter a valid amount"),
  description: z.string().trim().optional(),
});

export async function recordManualAdjustmentAction(
  boxId: string,
  _prevState: BoxFormState,
  formData: FormData,
): Promise<BoxFormState> {
  const userId = await requireUserId();
  const parsed = adjustmentSchema.safeParse({
    amount: formData.get("amount"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const amount = new Prisma.Decimal(parsed.data.amount);

  try {
    await prisma.$transaction(async (tx) => {
      const box = await tx.financialBox.findFirst({ where: { id: boxId, userId } });
      if (!box) throw new Error("Box not found");

      const newBalance = box.currentBalance.add(amount);
      if (newBalance.isNegative()) {
        throw new Error("This adjustment would make the box balance negative");
      }

      await tx.financialBox.update({
        where: { id: boxId },
        data: { currentBalance: newBalance },
      });

      await tx.financialTransaction.create({
        data: {
          userId,
          financialBoxId: boxId,
          transactionType: "MANUAL_ADJUSTMENT",
          amount: amount.abs(),
          direction: amount.isNegative() ? "OUT" : "IN",
          referenceType: "ManualAdjustment",
          referenceId: boxId,
          description: parsed.data.description,
          transactionDate: new Date(),
        },
      });
    });
  } catch (error) {
    if (error instanceof Error) {
      return { error: error.message };
    }
    throw error;
  }

  revalidatePath("/boxes");
  revalidatePath(`/boxes/${boxId}`);
  revalidatePath("/dashboard");
}
```

- [ ] **Step 4: Run the full test file to verify everything passes**

```bash
npm test -- lib/boxes/actions.test.ts
```

Expected: PASS (10 tests: 4 from Task 8 + 6 new).

- [ ] **Step 5: Commit**

```bash
git add lib/boxes/actions.ts lib/boxes/actions.test.ts
git commit -m "feat: add archive, restore, and manual adjustment box actions"
```

---

### Task 10: Boxes list screen

**Files:**
- Create: `components/boxes/box-form-drawer.tsx`
- Create: `components/boxes/boxes-list-client.tsx`
- Modify: `app/(app)/boxes/page.tsx`

**Interfaces:**
- Consumes: `createBoxAction`/`restoreBoxAction` from `lib/boxes/actions.ts`, `Drawer`/`Button`/`EmptyState` from `components/ui/*`, `useToast` from `components/ui/toast.tsx`, `formatAmount` from `lib/money.ts`.
- Produces: the working `/boxes` route (list + create + restore; edit/archive/manual-adjustment live on the detail page, Task 11).

- [ ] **Step 1: Create `components/boxes/box-form-drawer.tsx`** (reused by both this task's "Create box" and Task 11's "Edit box")

```tsx
"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { createBoxAction, updateBoxAction, type BoxFormState } from "@/lib/boxes/actions";

interface BoxFormDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  box?: { id: string; name: string; description: string | null };
}

export function BoxFormDrawer({ open, onClose, mode, box }: BoxFormDrawerProps) {
  const action = mode === "edit" && box ? updateBoxAction.bind(null, box.id) : createBoxAction;
  const [state, formAction, pending] = useActionState<BoxFormState, FormData>(action, undefined);
  const { show } = useToast();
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

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "Create box" : "Edit box"}
      subtitle={mode === "create" ? "Add a new financial box" : "Update the box's name or description"}
    >
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Box name
          </span>
          <input
            name="name"
            type="text"
            required
            defaultValue={box?.name}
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
            defaultValue={box?.description ?? ""}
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
            {pending ? "Saving…" : mode === "create" ? "Create box" : "Save changes"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Create `components/boxes/boxes-list-client.tsx`**

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { formatAmount } from "@/lib/money";
import { restoreBoxAction, type BoxFormState } from "@/lib/boxes/actions";
import { BoxFormDrawer } from "./box-form-drawer";

export interface BoxListItem {
  id: string;
  name: string;
  currentBalance: string;
  totalIncome: string;
  totalExpenses: string;
  createdAt: string;
}

function RestoreButton({ boxId }: { boxId: string }) {
  const [, formAction, pending] = useActionState<BoxFormState, FormData>(
    restoreBoxAction.bind(null, boxId),
    undefined,
  );
  return (
    <form action={formAction}>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Restoring…" : "Restore"}
      </Button>
    </form>
  );
}

export function BoxesListClient({
  activeBoxes,
  archivedBoxes,
}: {
  activeBoxes: BoxListItem[];
  archivedBoxes: BoxListItem[];
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  useToast(); // ensures this tree is rendered inside a ToastProvider; throws early if not

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">
            Financial boxes
          </h1>
          <p className="mt-1 text-text-secondary">Organize your money by purpose.</p>
        </div>
        <Button onClick={() => setDrawerOpen(true)}>
          <Icon name="plus" size={16} />
          Create box
        </Button>
      </div>

      {activeBoxes.length === 0 ? (
        <EmptyState
          icon="package"
          message="No boxes yet — create your first one"
          action={<Button onClick={() => setDrawerOpen(true)}>Create box</Button>}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr_120px_40px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Box</span>
            <span>Balance</span>
            <span>Allocated in</span>
            <span>Spent out</span>
            <span>Created</span>
            <span />
          </div>
          {activeBoxes.map((box) => (
            <Link
              key={box.id}
              href={`/boxes/${box.id}`}
              className="grid grid-cols-[1.6fr_1fr_1fr_1fr_120px_40px] items-center gap-4 border-b border-border-subtle px-5 py-4 last:border-b-0 hover:bg-gray-50"
            >
              <span className="font-semibold text-text-strong">{box.name}</span>
              <span className="tabular-nums">{formatAmount(box.currentBalance)}</span>
              <span className="tabular-nums text-text-secondary">{formatAmount(box.totalIncome)}</span>
              <span className="tabular-nums text-text-secondary">{formatAmount(box.totalExpenses)}</span>
              <span className="text-text-muted">{new Date(box.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
              <Icon name="chevron-right" size={16} className="text-text-muted" />
            </Link>
          ))}
        </div>
      )}

      {archivedBoxes.length > 0 ? (
        <div>
          <h2 className="text-title font-semibold text-text-secondary">Archived</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-border-subtle bg-surface-sunken">
            {archivedBoxes.map((box) => (
              <div
                key={box.id}
                className="flex items-center justify-between border-b border-border-subtle px-5 py-4 last:border-b-0"
              >
                <div>
                  <span className="font-medium text-text-secondary">{box.name}</span>
                  <span className="ml-3 tabular-nums text-text-muted">{formatAmount(box.currentBalance)}</span>
                </div>
                <RestoreButton boxId={box.id} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <BoxFormDrawer mode="create" open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
```

- [ ] **Step 3: Update `app/(app)/boxes/page.tsx`** to query and render the client component

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { BoxesListClient, type BoxListItem } from "@/components/boxes/boxes-list-client";

function toListItem(box: {
  id: string;
  name: string;
  currentBalance: unknown;
  totalIncome: unknown;
  totalExpenses: unknown;
  createdAt: Date;
}): BoxListItem {
  return {
    id: box.id,
    name: box.name,
    currentBalance: String(box.currentBalance),
    totalIncome: String(box.totalIncome),
    totalExpenses: String(box.totalExpenses),
    createdAt: box.createdAt.toISOString(),
  };
}

export default async function BoxesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const boxes = await prisma.financialBox.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
  });

  const activeBoxes = boxes.filter((box) => box.status === "ACTIVE").map(toListItem);
  const archivedBoxes = boxes.filter((box) => box.status === "ARCHIVED").map(toListItem);

  return <BoxesListClient activeBoxes={activeBoxes} archivedBoxes={archivedBoxes} />;
}
```

- [ ] **Step 4: Manually verify** (no automated UI test for this task — its logic, the Server Actions, is already covered in Tasks 8-9; this is form/display wiring)

```bash
npm run db:up
npm run build
npm run dev
```

Sign in with the seeded account (`noura@example.com` / `password123`), visit `/boxes`, confirm the 5 active boxes and 1 archived box (Travel) render with correct balances, create a new box via the drawer and confirm it appears, restore the archived Travel box and confirm it moves to the active table.

- [ ] **Step 5: Commit**

```bash
git add components/boxes/box-form-drawer.tsx components/boxes/boxes-list-client.tsx "app/(app)/boxes/page.tsx"
git commit -m "feat: add Boxes list screen with create and restore"
```

---

### Task 11: Box detail screen

**Files:**
- Create: `components/boxes/manual-adjustment-drawer.tsx`
- Create: `components/boxes/box-detail-client.tsx`
- Create: `app/(app)/boxes/[boxId]/page.tsx`

**Interfaces:**
- Consumes: `archiveBoxAction`/`recordManualAdjustmentAction` from `lib/boxes/actions.ts`, `BoxFormDrawer` from Task 10, `formatAmount` from `lib/money.ts` (with `signed: true` for the transaction history's amount column).

- [ ] **Step 1: Create `components/boxes/manual-adjustment-drawer.tsx`**

```tsx
"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { useToast } from "@/components/ui/toast";
import { recordManualAdjustmentAction, type BoxFormState } from "@/lib/boxes/actions";

export function ManualAdjustmentDrawer({
  boxId,
  open,
  onClose,
}: {
  boxId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [state, formAction, pending] = useActionState<BoxFormState, FormData>(
    recordManualAdjustmentAction.bind(null, boxId),
    undefined,
  );
  const { show } = useToast();
  const wasPending = useRef(false);

  // Same pending -> !pending success-detection pattern as BoxFormDrawer (Task 10) — see the
  // comment there for why useActionState's dispatch can't just be awaited directly.
  useEffect(() => {
    if (wasPending.current && !pending && !state?.error) {
      show("Adjustment recorded");
      onClose();
    }
    wasPending.current = pending;
  }, [pending, state, show, onClose]);

  return (
    <Drawer open={open} onClose={onClose} title="Manual adjustment" subtitle="Positive to add, negative to subtract">
      <form action={formAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-label font-semibold uppercase tracking-label text-text-muted">
            Amount (KWD)
          </span>
          <input
            name="amount"
            type="number"
            step="0.001"
            required
            placeholder="e.g. 25 or -10.500"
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
            {pending ? "Saving…" : "Record adjustment"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
```

- [ ] **Step 2: Create `components/boxes/box-detail-client.tsx`**

```tsx
"use client";

import { useState } from "react";
import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatAmount } from "@/lib/money";
import { archiveBoxAction, type BoxFormState } from "@/lib/boxes/actions";
import { BoxFormDrawer } from "./box-form-drawer";
import { ManualAdjustmentDrawer } from "./manual-adjustment-drawer";

export interface BoxDetailData {
  id: string;
  name: string;
  description: string | null;
  status: "ACTIVE" | "ARCHIVED";
  currentBalance: string;
  totalIncome: string;
  totalExpenses: string;
  transactions: {
    id: string;
    date: string;
    type: string;
    description: string | null;
    amount: string;
    direction: "IN" | "OUT";
  }[];
  feedingIncomeTypes: { name: string; percentage: string }[];
  linkedCommitments: { name: string; monthlyAmount: string }[];
}

function ArchiveButton({ boxId }: { boxId: string }) {
  const [, formAction, pending] = useActionState<BoxFormState, FormData>(
    archiveBoxAction.bind(null, boxId),
    undefined,
  );
  return (
    <form action={formAction}>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Archiving…" : "Archive"}
      </Button>
    </form>
  );
}

export function BoxDetailClient({ box }: { box: BoxDetailData }) {
  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/boxes" className="text-sm text-text-link">
        ← All boxes
      </Link>

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-display font-extrabold tracking-tight text-text-strong">{box.name}</h1>
          {box.description ? <p className="mt-1 text-text-secondary">{box.description}</p> : null}
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            Edit box
          </Button>
          <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
            Manual adjustment
          </Button>
          {box.status === "ACTIVE" ? <ArchiveButton boxId={box.id} /> : null}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Balance</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.currentBalance)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total income</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.totalIncome)}</div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <div className="text-label uppercase tracking-label text-text-muted">Total expenses</div>
          <div className="mt-1 text-heading font-bold tabular-nums">{formatAmount(box.totalExpenses)}</div>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_320px] gap-4">
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="grid grid-cols-[110px_1.1fr_1.6fr_130px] gap-4 border-b border-border-subtle bg-surface-sunken px-5 py-3 text-label font-semibold uppercase tracking-label text-text-muted">
            <span>Date</span>
            <span>Type</span>
            <span>Description</span>
            <span className="text-right">Amount</span>
          </div>
          {box.transactions.map((tx) => (
            <div
              key={tx.id}
              className="grid grid-cols-[110px_1.1fr_1.6fr_130px] gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
            >
              <span className="text-text-muted">
                {new Date(tx.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
              <span>{tx.type}</span>
              <span className="text-text-secondary">{tx.description ?? "—"}</span>
              <span className="text-right tabular-nums">
                {formatAmount(tx.direction === "OUT" ? `-${tx.amount}` : tx.amount, { signed: true })}
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-5 rounded-2xl border border-border-subtle p-4">
          <div>
            <h3 className="text-sm font-semibold text-text-strong">Fed by income types</h3>
            <div className="mt-2 flex flex-col gap-2">
              {box.feedingIncomeTypes.length === 0 ? (
                <p className="text-sm text-text-muted">No income types allocate to this box yet.</p>
              ) : (
                box.feedingIncomeTypes.map((it) => (
                  <div key={it.name} className="flex justify-between text-sm">
                    <span>{it.name}</span>
                    <span className="tabular-nums text-text-secondary">{it.percentage}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="border-t border-border-subtle pt-4">
            <h3 className="text-sm font-semibold text-text-strong">Commitments on this box</h3>
            <div className="mt-2 flex flex-col gap-2">
              {box.linkedCommitments.length === 0 ? (
                <p className="text-sm text-text-muted">No commitments linked to this box.</p>
              ) : (
                box.linkedCommitments.map((c) => (
                  <div key={c.name} className="flex justify-between text-sm">
                    <span>{c.name}</span>
                    <span className="tabular-nums text-text-secondary">{formatAmount(c.monthlyAmount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <BoxFormDrawer
        mode="edit"
        box={{ id: box.id, name: box.name, description: box.description }}
        open={editOpen}
        onClose={() => setEditOpen(false)}
      />
      <ManualAdjustmentDrawer boxId={box.id} open={adjustOpen} onClose={() => setAdjustOpen(false)} />
    </div>
  );
}
```

- [ ] **Step 3: Create `app/(app)/boxes/[boxId]/page.tsx`**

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

export default async function BoxDetailPage({
  params,
}: {
  params: Promise<{ boxId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const { boxId } = await params;

  const box = await prisma.financialBox.findFirst({
    where: { id: boxId, userId: session.user.id },
  });
  if (!box) notFound();

  const [transactions, allocationRules, commitments] = await Promise.all([
    prisma.financialTransaction.findMany({
      where: { financialBoxId: box.id },
      orderBy: { transactionDate: "desc" },
      take: 50,
    }),
    prisma.incomeAllocationRule.findMany({
      where: { financialBoxId: box.id },
      include: { incomeType: true },
    }),
    prisma.commitment.findMany({ where: { financialBoxId: box.id } }),
  ]);

  const data: BoxDetailData = {
    id: box.id,
    name: box.name,
    description: box.description,
    status: box.status,
    currentBalance: String(box.currentBalance),
    totalIncome: String(box.totalIncome),
    totalExpenses: String(box.totalExpenses),
    transactions: transactions.map((tx) => ({
      id: tx.id,
      date: tx.transactionDate.toISOString(),
      type: TRANSACTION_TYPE_LABELS[tx.transactionType] ?? tx.transactionType,
      description: tx.description,
      amount: String(tx.amount),
      direction: tx.direction,
    })),
    feedingIncomeTypes: allocationRules.map((rule) => ({
      name: rule.incomeType.name,
      percentage: String(rule.percentage),
    })),
    linkedCommitments: commitments.map((c) => ({
      name: c.name,
      monthlyAmount: String(c.monthlyAmount),
    })),
  };

  return <BoxDetailClient box={data} />;
}
```

- [ ] **Step 4: Manually verify**

```bash
npm run dev
```

Visit `/boxes/[id]` for the seeded "Daily Expenses" box (find its id via the boxes list), confirm stats, transaction history (expenses + income allocations + debt payment, all with correct signed amounts), and the sidebar (feeding income types: Salary 35%, Freelance 50%, Business 40%). Test Edit box, Manual adjustment (try both a credit and an over-debit that should be rejected with an error), and Archive (confirm it navigates back showing the box in the Archived section on `/boxes`).

- [ ] **Step 5: Commit**

```bash
git add components/boxes/manual-adjustment-drawer.tsx components/boxes/box-detail-client.tsx "app/(app)/boxes/[boxId]/page.tsx"
git commit -m "feat: add Box detail screen with edit, archive, and manual adjustment"
```

---

### Task 12: Dashboard — data and layout

**Files:**
- Modify: `app/(app)/dashboard/page.tsx`
- Create: `components/dashboard/stat-tile.tsx`

**Interfaces:**
- Produces: `StatTile({ label, value, hint? })`; the working `/dashboard` route minus the two chart components (Task 13 adds those into the space this task reserves).

- [ ] **Step 1: Create `components/dashboard/stat-tile.tsx`**

```tsx
export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border-subtle p-4">
      <div className="text-label uppercase tracking-label text-text-muted">{label}</div>
      <div className="mt-1 text-heading font-bold tabular-nums text-text-strong">{value}</div>
      {hint ? <div className="mt-1 text-sm text-text-muted">{hint}</div> : null}
    </div>
  );
}
```

- [ ] **Step 2: Replace `app/(app)/dashboard/page.tsx`'s stub with the real data-driven page** (this task leaves two empty placeholder `<div>`s where Task 13's chart components will go, so the page compiles and is fully navigable before the charts exist)

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { formatAmount } from "@/lib/money";
import { StatTile } from "@/components/dashboard/stat-tile";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const userId = session.user.id;

  const [
    boxes,
    totalBalanceAgg,
    totalIncomeAgg,
    totalExpensesAgg,
    activeBoxCount,
    recentIncome,
    recentExpenses,
    upcomingCommitmentPayments,
    debtsIOwe,
    debtsOwedToMe,
  ] = await Promise.all([
    prisma.financialBox.findMany({ where: { userId, status: "ACTIVE" }, orderBy: { createdAt: "asc" } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { currentBalance: true } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { totalIncome: true } }),
    prisma.financialBox.aggregate({ where: { userId, status: "ACTIVE" }, _sum: { totalExpenses: true } }),
    prisma.financialBox.count({ where: { userId, status: "ACTIVE" } }),
    prisma.incomeTransaction.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 5,
      include: { incomeType: true },
    }),
    prisma.expense.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 5,
      include: { category: true, financialBox: true },
    }),
    prisma.commitmentPayment.findMany({
      where: { commitment: { userId }, status: "PENDING" },
      orderBy: { dueDate: "asc" },
      take: 5,
      include: { commitment: true },
    }),
    prisma.debt.aggregate({ where: { userId, direction: "I_OWE" }, _sum: { remainingAmount: true } }),
    prisma.debt.aggregate({ where: { userId, direction: "OWED_TO_ME" }, _sum: { remainingAmount: true } }),
  ]);

  const today = new Date();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-label uppercase tracking-label text-text-muted">Total financial balance</div>
          <div className="text-[44px] font-extrabold tabular-nums text-text-strong">
            {formatAmount(totalBalanceAgg._sum.currentBalance?.toString() ?? "0")}
          </div>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary">Add expense</Button>
          <Button>Add income</Button>
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
        <StatTile label="Active boxes" value={String(activeBoxCount)} />
        <StatTile
          label="Total allocated"
          value={formatAmount(totalIncomeAgg._sum.totalIncome?.toString() ?? "0")}
        />
        <StatTile
          label="Total spent"
          value={formatAmount(totalExpensesAgg._sum.totalExpenses?.toString() ?? "0")}
        />
        <StatTile
          label="Debt owed to me"
          value={formatAmount(debtsOwedToMe._sum.remainingAmount?.toString() ?? "0")}
        />
      </div>

      <div className="grid grid-cols-[1.35fr_1fr] gap-4">
        <div id="allocation-chart-slot" className="rounded-2xl border border-border-subtle p-4" />
        <div id="box-balance-breakdown-slot" className="rounded-2xl border border-border-subtle p-4" />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h2 className="text-title font-semibold text-text-strong">Financial boxes</h2>
          <Link href="/boxes" className="text-sm text-text-link">
            View all
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3.5">
          {boxes.map((box) => (
            <Link
              key={box.id}
              href={`/boxes/${box.id}`}
              className="rounded-2xl border border-border-subtle p-4 hover:bg-gray-50"
            >
              <div className="flex items-center justify-between font-semibold text-text-strong">
                {box.name}
              </div>
              <div className="mt-2 text-heading font-bold tabular-nums">
                {formatAmount(String(box.currentBalance))}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <h2 className="text-title font-semibold text-text-strong">Recent income</h2>
          <div className="mt-3 flex flex-col gap-2">
            {recentIncome.map((tx) => (
              <div key={tx.id} className="flex justify-between rounded-xl bg-surface-sunken px-4 py-3">
                <div>
                  <div className="font-medium text-text-strong">{tx.incomeType.name}</div>
                  <div className="text-sm text-text-muted">
                    {tx.date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </div>
                </div>
                <div className="tabular-nums font-semibold">{formatAmount(String(tx.amount))}</div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="text-title font-semibold text-text-strong">Recent expenses</h2>
          <div className="mt-3 flex flex-col gap-2">
            {recentExpenses.map((exp) => (
              <div key={exp.id} className="flex justify-between rounded-xl bg-surface-sunken px-4 py-3">
                <div>
                  <div className="font-medium text-text-strong">{exp.category.name}</div>
                  <div className="text-sm text-text-muted">{exp.financialBox.name}</div>
                </div>
                <div className="tabular-nums font-semibold">{formatAmount(String(exp.amount))}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[1.5fr_1fr] gap-4">
        <div>
          <h2 className="text-title font-semibold text-text-strong">Upcoming commitments</h2>
          <div className="mt-3 flex flex-col gap-2">
            {upcomingCommitmentPayments.map((payment) => {
              const isOverdue = payment.dueDate < today;
              return (
                <div key={payment.id} className="flex items-center justify-between rounded-xl bg-surface-sunken px-4 py-3">
                  <div>
                    <div className="font-medium text-text-strong">{payment.commitment.name}</div>
                    <div className="text-sm text-text-muted">
                      Due {payment.dueDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={isOverdue ? "font-bold text-red-600" : "text-text-body"}>
                      {isOverdue ? "Overdue" : "Pending"}
                    </span>
                    <span className="tabular-nums font-semibold">{formatAmount(String(payment.amount))}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <h2 className="text-title font-semibold text-text-strong">Debt overview</h2>
          <div className="mt-3 flex flex-col divide-y divide-border-subtle">
            <div className="flex justify-between py-2">
              <span className="text-text-secondary">Total I owe</span>
              <span className="tabular-nums font-semibold">
                {formatAmount(debtsIOwe._sum.remainingAmount?.toString() ?? "0")}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-text-secondary">Total owed to me</span>
              <span className="tabular-nums font-semibold">
                {formatAmount(debtsOwedToMe._sum.remainingAmount?.toString() ?? "0")}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Visit `/dashboard`, confirm the total balance matches the header's figure, all 4 stat tiles show sensible numbers, the boxes grid shows all 5 active boxes, recent income/expenses lists show seeded data, upcoming commitments shows the September (pending) and the deliberately-overdue August Internet payment marked "Overdue" in red, and the debt overview totals match the seeded debts' remaining amounts.

- [ ] **Step 4: Commit**

```bash
git add "app/(app)/dashboard/page.tsx" components/dashboard/stat-tile.tsx
git commit -m "feat: add Dashboard data queries and layout"
```

---

### Task 13: Dashboard — allocation chart and balance breakdown

**Files:**
- Create: `components/dashboard/allocation-chart.tsx`
- Create: `components/dashboard/box-balance-breakdown.tsx`
- Modify: `app/(app)/dashboard/page.tsx`

**Interfaces:**
- Consumes: `formatAmount` from `lib/money.ts`.
- Produces: `AllocationChart({ months })` where `months: { label: string; in: number; out: number }[]`; `BoxBalanceBreakdown({ boxes, total })` where `boxes: { name: string; balance: number }[]`.

- [ ] **Step 1: Create `components/dashboard/allocation-chart.tsx`** — a plain CSS bar chart, 6 months of IN (income allocated) vs. OUT (expenses + commitment/debt payments), scaled to the largest single bar in the dataset

```tsx
import { formatAmount } from "@/lib/money";

export interface MonthBar {
  label: string;
  in: number;
  out: number;
}

export function AllocationChart({ months }: { months: MonthBar[] }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.in, m.out]));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-strong">Allocated vs. spent</h3>
        <div className="flex items-center gap-4 text-sm text-text-secondary">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> In
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-gray-300" /> Out
          </span>
        </div>
      </div>
      <div className="mt-4 flex flex-1 items-end justify-between gap-3">
        {months.map((month) => (
          <div key={month.label} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex h-32 w-full items-end justify-center gap-1">
              <div
                className="w-3 rounded-t bg-blue-500"
                style={{ height: `${(month.in / max) * 100}%` }}
                title={formatAmount(month.in)}
              />
              <div
                className="w-3 rounded-t bg-gray-300"
                style={{ height: `${(month.out / max) * 100}%` }}
                title={formatAmount(month.out)}
              />
            </div>
            <span className="text-xs text-text-muted">{month.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create `components/dashboard/box-balance-breakdown.tsx`** — horizontal progress-bar breakdown, one row per box, proportion of the total

```tsx
import { formatAmount } from "@/lib/money";

export interface BoxBalanceItem {
  name: string;
  balance: number;
}

const DOT_COLORS = ["bg-blue-500", "bg-green-600", "bg-amber-600", "bg-red-600", "bg-gray-500", "bg-black"];

export function BoxBalanceBreakdown({ boxes, total }: { boxes: BoxBalanceItem[]; total: number }) {
  return (
    <div className="flex h-full flex-col">
      <h3 className="text-sm font-semibold text-text-strong">Balance by box</h3>
      <div className="mt-4 flex flex-col gap-3">
        {boxes.map((box, index) => {
          const pct = total > 0 ? (box.balance / total) * 100 : 0;
          return (
            <div key={box.name} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${DOT_COLORS[index % DOT_COLORS.length]}`} />
                  {box.name}
                </span>
                <span className="text-text-muted">{pct.toFixed(0)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-150">
                <div
                  className={`h-full rounded-full ${DOT_COLORS[index % DOT_COLORS.length]}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-right text-xs tabular-nums text-text-muted">
                {formatAmount(box.balance)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Wire both into `app/(app)/dashboard/page.tsx`**

Add the data computation before the `return` statement — a 6-month window ending at the current month, aggregating `FinancialTransaction` rows by month and direction:

```typescript
  const sixMonthsAgo = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  const monthlyTransactions = await prisma.financialTransaction.findMany({
    where: { userId, transactionDate: { gte: sixMonthsAgo } },
    select: { transactionDate: true, amount: true, direction: true },
  });

  const monthBuckets = new Map<string, { in: number; out: number }>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    monthBuckets.set(`${d.getFullYear()}-${d.getMonth()}`, { in: 0, out: 0 });
  }
  for (const tx of monthlyTransactions) {
    const key = `${tx.transactionDate.getFullYear()}-${tx.transactionDate.getMonth()}`;
    const bucket = monthBuckets.get(key);
    if (!bucket) continue;
    if (tx.direction === "IN") bucket.in += Number(tx.amount);
    else bucket.out += Number(tx.amount);
  }
  const monthLabels = Array.from(monthBuckets.keys()).map((key) => {
    const [year, month] = key.split("-").map(Number);
    return {
      label: new Date(year, month, 1).toLocaleDateString("en-US", { month: "short" }),
      ...monthBuckets.get(key)!,
    };
  });

  const totalBalanceNumber = Number(totalBalanceAgg._sum.currentBalance ?? 0);
  const boxBalanceItems = boxes.map((box) => ({ name: box.name, balance: Number(box.currentBalance) }));
```

Then replace the two placeholder `<div id="...">` elements from Task 12 with:

```tsx
        <div className="rounded-2xl border border-border-subtle p-4">
          <AllocationChart months={monthLabels} />
        </div>
        <div className="rounded-2xl border border-border-subtle p-4">
          <BoxBalanceBreakdown boxes={boxBalanceItems} total={totalBalanceNumber} />
        </div>
```

Add the two imports at the top of the file:

```typescript
import { AllocationChart } from "@/components/dashboard/allocation-chart";
import { BoxBalanceBreakdown } from "@/components/dashboard/box-balance-breakdown";
```

- [ ] **Step 4: Manually verify**

```bash
npm run build
npm run dev
```

Visit `/dashboard`, confirm the "Allocated vs. spent" chart renders 6 month bars (most recent 6 months from today, 2026-08-30 — so Mar-Aug 2026) with visibly different bar heights for July and August (which have seeded data) versus earlier empty months, and the "Balance by box" breakdown shows all 5 active boxes with proportional bars summing to roughly 100%.

- [ ] **Step 5: Commit**

```bash
git add components/dashboard/allocation-chart.tsx components/dashboard/box-balance-breakdown.tsx "app/(app)/dashboard/page.tsx"
git commit -m "feat: add Dashboard allocation chart and balance breakdown"
```

---

## Notes for Phase 2 onward

- `Select` and `SearchInput` primitives remain deferred — Phase 3 (Expenses) is their first real consumer.
- The `BoxFormDrawer`/`ManualAdjustmentDrawer` pattern (a small client component owning its own `useActionState` + wrapping the action to show a toast and close on success) is the template every future phase's create/edit/pay Drawer should follow.
- The `Prisma.Decimal`-based arithmetic pattern in `recordManualAdjustmentAction` (read within `$transaction`, `.add()`/`.sub()`, check `.isNegative()` before committing) is the template for Phase 2's income allocation and every later phase's balance-affecting mutation.
