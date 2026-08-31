# Personal Finance — Phase 0: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the data layer, real authentication, the design-system token theme, core UI primitives, and the authenticated app shell — so Phases 1–6 can build each module's screens against a working, tested foundation instead of scaffolding it themselves.

**Architecture:** Next.js 16 App Router + Prisma/Postgres + Auth.js v5 (Credentials, JWT sessions) + Tailwind v4 theme tokens ported from the Claude Design system. Route protection via `proxy.ts` (Next 16's renamed `middleware.ts`). All business logic in later phases will be Server Actions; this phase only needs auth's own actions (sign-up, sign-in, sign-out).

**Tech Stack:** Next.js 16 (App Router), React 19.2, TypeScript, Tailwind v4, Prisma + PostgreSQL (docker-compose for local dev), Auth.js v5 (`next-auth`), `bcryptjs`, `zod`, `lucide-react`, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-08-31-personal-finance-mvp-design.md`

## Global Constraints

- Money fields are `Decimal(14,3)` in Postgres (KWD's 3-decimal-fils convention) — never `Float`. Percentages are `Decimal(5,2)`.
- Currency display format: `1,000.000 KWD`, negatives use the real minus glyph `−` (U+2212), not a hyphen. Centralized in `lib/money.ts` — no ad-hoc formatting elsewhere.
- Nothing is ever hard-deleted from `FinancialTransaction` or any historical ledger/payment table (PRD Rule 8).
- Next.js 16 specifics: route-protection file is `proxy.ts` exporting `proxy` (not `middleware.ts`/`middleware`); `params`/`searchParams`/`cookies()`/`headers()` are async everywhere; Server Actions use `revalidatePath` for cache invalidation.
- Design tokens (colors/type/spacing/radii/elevation/motion) come from the Claude Design system at `_ds/walid-01-design-system-f4c265d8-c59e-4114-9c83-9ab6dea69650/tokens/` (values are transcribed into this plan directly — no need to re-fetch them) — only its Button/IconButton/Icon/TabNav/Avatar/Card token values and component shapes are relevant; its scheduling/commerce components are out of scope.
- Sentence case everywhere, no emoji, `font-variant-numeric: tabular-nums` on all money/date figures.
- Desktop-only — no responsive breakpoints in this MVP.

---

### Task 1: Tooling & dependencies

**Files:**
- Modify: `package.json`
- Create: `docker-compose.yml`
- Create: `.env.example`
- Modify: `.gitignore`
- Create: `vitest.config.ts`
- Create: `vitest.setup.ts`

**Interfaces:**
- Produces: `npm test` (Vitest), `npm run db:up` (start Postgres), `npm run db:migrate` (dev migration), `npm run db:migrate:test` (test-DB migration), `npm run db:seed`.

- [ ] **Step 1: Install runtime dependencies**

```bash
npm install @prisma/client bcryptjs zod lucide-react
npm view next-auth dist-tags --json
```

Check the output of the `dist-tags` command: Auth.js v5 is distributed as a pre-`latest` tag (historically `beta`) until it's promoted. Install whichever tag/version is `>=5.0.0`:

```bash
npm install next-auth@beta   # or next-auth@latest if that already resolves to >=5.0.0
```

- [ ] **Step 2: Install dev dependencies**

```bash
npm install -D prisma tsx dotenv-cli vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event vite-tsconfig-paths @vitejs/plugin-react
```

- [ ] **Step 3: Add npm scripts**

Edit `package.json`, adding to `"scripts"`:

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "test": "vitest run",
    "test:watch": "vitest",
    "db:up": "docker compose up -d",
    "db:migrate": "prisma migrate dev",
    "db:migrate:test": "dotenv -e .env.test -- prisma migrate deploy",
    "db:seed": "prisma db seed"
  },
  "prisma": {
    "seed": "tsx prisma/seed.ts"
  }
}
```

> **Deviation from this sample (added during the Phase 0 final-review fix wave):** the shipped
> `package.json` does NOT keep the `"prisma": { "seed": ... }` block shown above — Prisma 7's
> `prisma db seed` CLI silently ignores it and instead requires a `migrations.seed` string in
> `prisma.config.ts` (see Task 4's `prisma.config.ts` deviation note above). The seed command
> configuration lives there instead; the `db:seed` npm script itself is unchanged.

- [ ] **Step 4: Create `docker-compose.yml`**

```yaml
services:
  postgres:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_USER: personal_finance
      POSTGRES_PASSWORD: personal_finance
      POSTGRES_DB: personal_finance
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

volumes:
  postgres_data:
```

- [ ] **Step 5: Create `.env.example`**

```bash
DATABASE_URL="postgresql://personal_finance:personal_finance@localhost:5432/personal_finance"
AUTH_SECRET="run: openssl rand -base64 32"
```

- [ ] **Step 6: Create local env files (not committed)**

```bash
cp .env.example .env
```

Generate a real secret and put it in `.env`:

```bash
openssl rand -base64 32
```

Replace the `AUTH_SECRET` value in `.env` with the generated string.

Create `.env.test` with the same `AUTH_SECRET` but a different database name:

```bash
cat > .env.test <<'EOF'
DATABASE_URL="postgresql://personal_finance:personal_finance@localhost:5432/personal_finance_test"
AUTH_SECRET="test-secret-not-for-production-00000000000000000000000000"
EOF
```

- [ ] **Step 7: Allow `.env.example` past the `.env*` gitignore rule**

The existing `.gitignore` has a blanket `.env*` rule. Add an exception right after it:

```gitignore
# env files (can opt-in for committing if needed)
.env*
!.env.example
```

- [ ] **Step 8: Start Postgres and create both databases**

```bash
npm run db:up
sleep 2
docker compose exec postgres createdb -U personal_finance personal_finance_test
```

Expected: no errors (if `personal_finance_test` already exists, `createdb` will error harmlessly — that's fine, skip).

- [ ] **Step 9: Create `vitest.config.ts`**

```typescript
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
    fileParallelism: false,
  },
});
```

`fileParallelism: false` is required here, not optional: every integration test in this plan shares one physical Postgres test database and truncates it in `afterEach`, so running test files concurrently races those truncations against each other's assertions.

- [ ] **Step 10: Create `vitest.setup.ts`**

```typescript
import "@testing-library/jest-dom/vitest";
import { config } from "dotenv";

config({ path: ".env.test" });
```

- [ ] **Step 11: Verify the test runner works with zero tests**

```bash
npm test
```

Expected: Vitest starts, reports "No test files found" (or passes with 0 tests) — no configuration errors.

- [ ] **Step 12: Commit**

```bash
git add package.json package-lock.json docker-compose.yml .env.example .gitignore vitest.config.ts vitest.setup.ts
git commit -m "chore: add data layer, auth, and test tooling dependencies"
```

---

### Task 2: Design-token theme and global styles

**Files:**
- Modify: `app/globals.css`
- Modify: `app/layout.tsx`

**Interfaces:**
- Produces: Tailwind utility classes for every design token (e.g. `bg-surface-card`, `text-text-muted`, `rounded-xl`, `shadow-panel`) usable by every component task from here on.

- [ ] **Step 1: Replace `app/globals.css` with the ported design-token theme**

```css
@import url("https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap");
@import "tailwindcss";
/* The Google Fonts @import MUST come first: @import "tailwindcss" gets inlined into a large
   ruleset in place, and CSS requires every @import to precede all non-import rules — an
   @import after Tailwind's expanded output violates that and 500s under Turbopack's dev
   server (even though `next build` tolerated it). */

@theme {
  /* Grays */
  --color-gray-0: #ffffff;
  --color-gray-50: #f9f9f9;
  --color-gray-75: #f5f5f5;
  --color-gray-100: #f0f0f0;
  --color-gray-150: #ebebeb;
  --color-gray-200: #e5e5e5;
  --color-gray-250: #dedede;
  --color-gray-300: #d4d4d4;
  --color-gray-400: #a3a3a3;
  --color-gray-500: #737373;
  --color-gray-600: #565656;
  --color-gray-700: #404040;
  --color-gray-800: #262626;
  --color-gray-900: #171717;
  --color-gray-950: #0d0d0d;
  --color-black: #111111;

  /* Accent */
  --color-blue-50: #eff5fe;
  --color-blue-100: #dbe8fc;
  --color-blue-300: #8fb6f5;
  --color-blue-500: #2c7be5;
  --color-blue-600: #1668e3;
  --color-blue-700: #0f51b4;

  /* Status */
  --color-green-50: #edf7f0;
  --color-green-600: #1e8e4e;
  --color-amber-50: #fdf5e6;
  --color-amber-600: #b37400;
  --color-red-50: #fdefef;
  --color-red-600: #c4342b;

  /* Semantic aliases */
  --color-text-strong: var(--color-black);
  --color-text-body: var(--color-gray-900);
  --color-text-secondary: var(--color-gray-600);
  --color-text-muted: var(--color-gray-500);
  --color-text-link: var(--color-blue-600);
  --color-surface-page: var(--color-gray-150);
  --color-surface-app: var(--color-gray-75);
  --color-surface-card: var(--color-gray-0);
  --color-surface-sunken: var(--color-gray-75);
  --color-surface-inverse: var(--color-black);
  --color-border-subtle: var(--color-gray-200);
  --color-border-default: var(--color-gray-250);
  --color-focus-ring: var(--color-blue-600);

  /* Typography */
  --font-core:
    "Plus Jakarta Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --font-mono-ds: "JetBrains Mono", monospace;

  /* Radii */
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 10px;
  --radius-xl: 12px;
  --radius-2xl: 16px;
  --radius-3xl: 20px;

  /* Shadows */
  --shadow-xs: 0 1px 2px rgba(17, 17, 17, 0.04);
  --shadow-sm: 0 1px 3px rgba(17, 17, 17, 0.06);
  --shadow-card: 0 2px 8px rgba(17, 17, 17, 0.06);
  --shadow-raised: 0 6px 18px rgba(17, 17, 17, 0.08);
  --shadow-panel: 0 8px 40px rgba(17, 17, 17, 0.1);
  --shadow-shell: 0 24px 80px rgba(17, 17, 17, 0.1);
  --shadow-focus: 0 0 0 3px rgba(22, 104, 227, 0.18);
}

body {
  background: var(--color-surface-page);
  color: var(--color-text-body);
  font-family: var(--font-core);
  font-size: 15px;
  line-height: 1.45;
}

:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.tabular-nums {
  font-variant-numeric: tabular-nums;
}
```

- [ ] **Step 2: Simplify `app/layout.tsx`** (drop the Geist font/`create-next-app` boilerplate — the font is now loaded via the Google Fonts `@import` in `globals.css`)

```tsx
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal Finance",
  description: "Personal finance management with independent financial boxes",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
```

- [ ] **Step 3: Verify the app still builds**

```bash
npm run build
```

Expected: build succeeds with no CSS/theme errors. (It will still render the default `app/page.tsx` boilerplate — that's replaced in Task 14.)

- [ ] **Step 4: Commit**

```bash
git add app/globals.css app/layout.tsx
git commit -m "feat: port design-system tokens into Tailwind theme"
```

---

### Task 3: Core UI primitives — Icon, Button, Card

**Files:**
- Create: `components/ui/icon.tsx`
- Create: `components/ui/button.tsx`
- Create: `components/ui/card.tsx`
- Test: `components/ui/button.test.tsx`
- Test: `components/ui/card.test.tsx`

**Interfaces:**
- Produces: `Icon({ name, size, className })`, `Button({ variant, size, fullWidth, ...props })` (a real `<button>` wrapping all native button props), `Card({ className, children, ...props })` (a real `<div>`).

- [ ] **Step 1: Create `components/ui/icon.tsx`**

```tsx
import {
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  CreditCard,
  Ellipsis,
  FileText,
  MapPin,
  Menu,
  Minus,
  Package,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Timer,
  Trash2,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  "arrow-left": ArrowLeft,
  bell: Bell,
  calendar: Calendar,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "circle-dollar-sign": CircleDollarSign,
  clock: Clock,
  "credit-card": CreditCard,
  ellipsis: Ellipsis,
  "file-text": FileText,
  "map-pin": MapPin,
  menu: Menu,
  minus: Minus,
  package: Package,
  pencil: Pencil,
  plus: Plus,
  receipt: Receipt,
  "refresh-cw": RefreshCw,
  scissors: Scissors,
  search: Search,
  settings: Settings,
  timer: Timer,
  "trash-2": Trash2,
  "user-plus": UserPlus,
  users: Users,
  x: X,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const LucideIconComponent = ICONS[name];
  return <LucideIconComponent size={size} className={className} aria-hidden="true" />;
}
```

- [ ] **Step 2: Write the failing test for Button**

```tsx
// components/ui/button.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("renders its children and responds to clicks", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Add expense</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Add expense" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("applies the secondary variant class", () => {
    render(<Button variant="secondary">Cancel</Button>);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass(
      "border-border-default",
    );
  });

  it("is disabled when the disabled prop is set", () => {
    render(<Button disabled>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

```bash
npm test -- button.test.tsx
```

Expected: FAIL — `./button` has no exported member `Button`.

- [ ] **Step 4: Implement `components/ui/button.tsx`**

```tsx
import { type ButtonHTMLAttributes, forwardRef } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "link";
type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-black text-white hover:bg-gray-800",
  secondary:
    "bg-surface-card text-text-body border border-border-default hover:bg-gray-50",
  ghost: "bg-transparent text-text-body hover:bg-gray-100",
  link: "bg-transparent text-text-link hover:underline p-0",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "text-sm px-3 py-2",
  md: "text-[15px] px-5 py-3.5",
  lg: "text-base px-5 py-4",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { variant = "primary", size = "md", fullWidth, className, ...props },
    ref,
  ) => {
    const classes = [
      "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
      VARIANT_CLASSES[variant],
      variant !== "link" ? SIZE_CLASSES[size] : "",
      fullWidth ? "w-full" : "",
      className ?? "",
    ]
      .filter(Boolean)
      .join(" ");

    return <button ref={ref} className={classes} {...props} />;
  },
);
Button.displayName = "Button";
```

- [ ] **Step 5: Run the test to verify it passes**

```bash
npm test -- button.test.tsx
```

Expected: PASS (3 tests).

- [ ] **Step 6: Write the failing test for Card**

```tsx
// components/ui/card.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./card";

describe("Card", () => {
  it("renders children inside a rounded, bordered container", () => {
    render(<Card data-testid="card">Sign in</Card>);
    const card = screen.getByTestId("card");
    expect(card).toHaveTextContent("Sign in");
    expect(card).toHaveClass("rounded-3xl");
  });
});
```

- [ ] **Step 7: Run it to verify it fails, then implement `components/ui/card.tsx`**

```bash
npm test -- card.test.tsx
```

Expected: FAIL — no exported member `Card`.

```tsx
import { type HTMLAttributes } from "react";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const classes = [
    "rounded-3xl bg-surface-card shadow-panel",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return <div className={classes} {...props} />;
}
```

- [ ] **Step 8: Run tests to verify everything passes**

```bash
npm test -- button.test.tsx card.test.tsx
```

Expected: PASS (4 tests total).

- [ ] **Step 9: Commit**

```bash
git add components/ui/icon.tsx components/ui/button.tsx components/ui/button.test.tsx components/ui/card.tsx components/ui/card.test.tsx
git commit -m "feat: add Icon, Button, and Card primitives"
```

---

### Task 4: Prisma schema and initial migration

**Files:**
- Create: `prisma/schema.prisma`
- Create: `lib/db.ts`
- Test: `lib/db.test.ts`

**Interfaces:**
- Produces: `prisma` (a `PrismaClient` singleton) exported from `lib/db.ts`, and every Prisma model listed below, ready for Task 5 onward.

- [ ] **Step 1: Create `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id           String   @id @default(cuid())
  name         String
  email        String   @unique
  passwordHash String
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  financialBoxes        FinancialBox[]
  incomeTypes           IncomeType[]
  incomeTransactions    IncomeTransaction[]
  expenseCategories     ExpenseCategory[]
  expenses              Expense[]
  commitments           Commitment[]
  debts                 Debt[]
  financialTransactions FinancialTransaction[]
}

enum BoxStatus {
  ACTIVE
  ARCHIVED
}

model FinancialBox {
  id             String    @id @default(cuid())
  userId         String
  user           User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  name           String
  description    String?
  currentBalance Decimal   @default(0) @db.Decimal(14, 3)
  totalIncome    Decimal   @default(0) @db.Decimal(14, 3)
  totalExpenses  Decimal   @default(0) @db.Decimal(14, 3)
  status         BoxStatus @default(ACTIVE)
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  incomeAllocationRules IncomeAllocationRule[]
  incomeAllocations     IncomeAllocation[]
  expenses              Expense[]
  commitments           Commitment[]
  commitmentPayments    CommitmentPayment[]
  debtPayments          DebtPayment[]
  financialTransactions FinancialTransaction[]

  @@index([userId])
}

model IncomeType {
  id          String   @id @default(cuid())
  userId      String
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  name        String
  description String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  allocationRules IncomeAllocationRule[]
  transactions    IncomeTransaction[]

  @@index([userId])
}

model IncomeAllocationRule {
  id             String       @id @default(cuid())
  incomeTypeId   String
  incomeType     IncomeType   @relation(fields: [incomeTypeId], references: [id], onDelete: Cascade)
  financialBoxId String
  financialBox   FinancialBox @relation(fields: [financialBoxId], references: [id], onDelete: Cascade)
  percentage     Decimal      @db.Decimal(5, 2)
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@unique([incomeTypeId, financialBoxId])
}

model IncomeTransaction {
  id           String     @id @default(cuid())
  userId       String
  user         User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  incomeTypeId String
  incomeType   IncomeType @relation(fields: [incomeTypeId], references: [id], onDelete: Restrict)
  amount       Decimal    @db.Decimal(14, 3)
  date         DateTime
  description  String?
  createdAt    DateTime   @default(now())

  allocations IncomeAllocation[]

  @@index([userId])
  @@index([incomeTypeId])
}

model IncomeAllocation {
  id                  String            @id @default(cuid())
  incomeTransactionId String
  incomeTransaction   IncomeTransaction @relation(fields: [incomeTransactionId], references: [id], onDelete: Cascade)
  financialBoxId      String
  financialBox        FinancialBox      @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  percentage          Decimal           @db.Decimal(5, 2)
  amount              Decimal           @db.Decimal(14, 3)
  createdAt           DateTime          @default(now())

  @@index([incomeTransactionId])
  @@index([financialBoxId])
}

model ExpenseCategory {
  id        String   @id @default(cuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  name      String
  createdAt DateTime @default(now())

  expenses Expense[]

  @@unique([userId, name])
}

model Expense {
  id             String          @id @default(cuid())
  userId         String
  user           User            @relation(fields: [userId], references: [id], onDelete: Cascade)
  financialBoxId String
  financialBox   FinancialBox    @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  categoryId     String
  category       ExpenseCategory @relation(fields: [categoryId], references: [id], onDelete: Restrict)
  amount         Decimal         @db.Decimal(14, 3)
  date           DateTime
  description    String?
  createdAt      DateTime        @default(now())

  @@index([userId])
  @@index([financialBoxId])
}

model Commitment {
  id             String       @id @default(cuid())
  userId         String
  user           User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  financialBoxId String
  financialBox   FinancialBox @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  name           String
  monthlyAmount  Decimal      @db.Decimal(14, 3)
  startDate      DateTime
  endDate        DateTime
  dueDay         Int
  description    String?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  payments CommitmentPayment[]

  @@index([userId])
}

enum CommitmentPaymentStatus {
  PENDING
  PAID
}

model CommitmentPayment {
  id             String                  @id @default(cuid())
  commitmentId   String
  commitment     Commitment              @relation(fields: [commitmentId], references: [id], onDelete: Restrict)
  financialBoxId String
  financialBox   FinancialBox            @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  amount         Decimal                 @db.Decimal(14, 3)
  dueDate        DateTime
  paymentDate    DateTime?
  status         CommitmentPaymentStatus @default(PENDING)
  createdAt      DateTime                @default(now())

  @@unique([commitmentId, dueDate])
  @@index([commitmentId])
}

enum DebtDirection {
  I_OWE
  OWED_TO_ME
}

model Debt {
  id                String        @id @default(cuid())
  userId            String
  user              User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  name              String
  direction         DebtDirection
  personName        String
  originalAmount    Decimal       @db.Decimal(14, 3)
  remainingAmount   Decimal       @db.Decimal(14, 3)
  installmentAmount Decimal?      @db.Decimal(14, 3)
  startDate         DateTime
  dueDate           DateTime?
  description       String?
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt

  payments DebtPayment[]

  @@index([userId])
}

model DebtPayment {
  id             String       @id @default(cuid())
  debtId         String
  debt           Debt         @relation(fields: [debtId], references: [id], onDelete: Restrict)
  financialBoxId String
  financialBox   FinancialBox @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  amount         Decimal      @db.Decimal(14, 3)
  paymentDate    DateTime
  description    String?
  createdAt      DateTime     @default(now())

  @@index([debtId])
}

enum FinancialTransactionType {
  INCOME_ALLOCATION
  EXPENSE
  COMMITMENT_PAYMENT
  DEBT_PAYMENT
  MANUAL_ADJUSTMENT
}

enum TransactionDirection {
  IN
  OUT
}

model FinancialTransaction {
  id              String                   @id @default(cuid())
  userId          String
  user            User                     @relation(fields: [userId], references: [id], onDelete: Cascade)
  financialBoxId  String
  financialBox    FinancialBox             @relation(fields: [financialBoxId], references: [id], onDelete: Restrict)
  transactionType FinancialTransactionType
  amount          Decimal                  @db.Decimal(14, 3)
  direction       TransactionDirection
  referenceType   String
  referenceId     String
  description     String?
  transactionDate DateTime
  createdAt       DateTime                 @default(now())

  @@index([userId])
  @@index([financialBoxId])
  @@index([transactionDate])
}
```

> **Deviation from this sample:** the shipped `prisma/schema.prisma` does NOT include a
> `url = env("DATABASE_URL")` line in the `datasource` block above. Prisma 7.10.0 (pinned in
> Task 1) rejects `datasource.url` in `schema.prisma` when a driver adapter is in use for
> Migrate, so the datasource URL instead lives in `prisma.config.ts` (see Step 4 below for the
> matching `lib/db.ts` deviation). The public interface is unchanged — see
> `.superpowers/sdd/2026-08-31-foundation/progress.md` for the full "why" and cost-if-wrong
> analysis.

- [ ] **Step 2: Generate the initial migration against the dev database**

```bash
npm run db:migrate -- --name init
```

Expected: Prisma creates `prisma/migrations/<timestamp>_init/migration.sql`, applies it to `personal_finance`, and generates the Prisma Client.

- [ ] **Step 3: Apply the same migration to the test database**

```bash
npm run db:migrate:test
```

Expected: `personal_finance_test` now has the same schema.

- [ ] **Step 4: Create `lib/db.ts`** (standard Next.js Prisma singleton, avoids exhausting connections from hot-reload in dev)

```typescript
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
```

> **Deviation from this sample:** the shipped `lib/db.ts` does NOT call a bare
> `new PrismaClient()`. Prisma 7.10.0 requires a driver adapter at runtime, so the shipped code
> constructs `new PrismaPg({ connectionString: process.env.DATABASE_URL })` from
> `@prisma/adapter-pg` and passes it as `new PrismaClient({ adapter })`. Combined with the
> `datasource.url` removal noted above, these are the two Prisma-7-forced deviations from this
> plan's code samples — both confined to `lib/db.ts` + `prisma.config.ts`, with the exported
> `prisma` singleton's public interface unchanged. See
> `.superpowers/sdd/2026-08-31-foundation/progress.md` for the full "why".

- [ ] **Step 5: Write the failing connectivity test**

```typescript
// lib/db.test.ts
import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "./db";

describe("prisma client", () => {
  afterEach(async () => {
    await prisma.user.deleteMany();
  });

  it("round-trips a Decimal(14,3) value without precision loss", async () => {
    const user = await prisma.user.create({
      data: {
        name: "Test User",
        email: "decimal-test@example.com",
        passwordHash: "not-a-real-hash",
      },
    });
    const box = await prisma.financialBox.create({
      data: {
        userId: user.id,
        name: "Daily Expenses",
        currentBalance: "1234.567",
      },
    });
    expect(box.currentBalance.toString()).toBe("1234.567");
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

```bash
npm test -- lib/db.test.ts
```

Expected: FAIL — table `User` does not exist (if migrations weren't applied yet) or the module can't be resolved. Confirm Step 2/3 ran successfully, then re-run.

- [ ] **Step 7: Run it again to verify it passes**

```bash
npm test -- lib/db.test.ts
```

Expected: PASS (1 test).

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations lib/db.ts lib/db.test.ts
git commit -m "feat: add Prisma schema for all PRD entities and DB client singleton"
```

---

### Task 5: Test database reset helper

**Files:**
- Create: `lib/test/reset-db.ts`
- Test: `lib/test/reset-db.test.ts`

**Interfaces:**
- Consumes: `prisma` from `lib/db.ts`.
- Produces: `resetDb(): Promise<void>` — truncates every domain table. Used by every future integration test's `afterEach`.

- [ ] **Step 1: Write the failing test**

```typescript
// lib/test/reset-db.test.ts
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "./reset-db";

describe("resetDb", () => {
  it("removes all rows from every domain table", async () => {
    await prisma.user.create({
      data: {
        name: "Test User",
        email: "reset-test@example.com",
        passwordHash: "not-a-real-hash",
      },
    });

    await resetDb();

    const count = await prisma.user.count();
    expect(count).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/test/reset-db.test.ts
```

Expected: FAIL — `./reset-db` has no exported member `resetDb`.

- [ ] **Step 3: Implement `lib/test/reset-db.ts`**

```typescript
import { prisma } from "@/lib/db";

const TABLES = [
  "FinancialTransaction",
  "DebtPayment",
  "Debt",
  "CommitmentPayment",
  "Commitment",
  "Expense",
  "ExpenseCategory",
  "IncomeAllocation",
  "IncomeTransaction",
  "IncomeAllocationRule",
  "IncomeType",
  "FinancialBox",
  "User",
];

export async function resetDb() {
  await prisma.$transaction(
    TABLES.map((table) =>
      prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE`),
    ),
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- lib/test/reset-db.test.ts
```

Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add lib/test/reset-db.ts lib/test/reset-db.test.ts
git commit -m "test: add integration test database reset helper"
```

---

### Task 6: Money formatting helper

**Files:**
- Create: `lib/money.ts`
- Test: `lib/money.test.ts`

**Interfaces:**
- Produces: `formatAmount(value: number | string, options?: { decimals?: number }): string`, `formatSigned(value: number | string, options?: { decimals?: number }): string`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/money.test.ts
import { describe, expect, it } from "vitest";
import { formatAmount, formatSigned } from "./money";

describe("formatAmount", () => {
  it("formats with 3 decimals and a KWD suffix by default", () => {
    expect(formatAmount(1000)).toBe("1,000.000 KWD");
  });

  it("rounds to the requested decimal count", () => {
    expect(formatAmount(25.6, { decimals: 0 })).toBe("26 KWD");
  });

  it("formats zero", () => {
    expect(formatAmount(0)).toBe("0.000 KWD");
  });

  it("takes the absolute value (sign is not shown)", () => {
    expect(formatAmount(-42.5)).toBe("42.500 KWD");
  });
});

describe("formatSigned", () => {
  it("prefixes positive values with +", () => {
    expect(formatSigned(400)).toBe("+400.000");
  });

  it("prefixes negative values with a real minus glyph, not a hyphen", () => {
    expect(formatSigned(-25)).toBe("−25.000");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/money.test.ts
```

Expected: FAIL — `./money` module not found.

- [ ] **Step 3: Implement `lib/money.ts`**

```typescript
const MINUS_SIGN = "−";

function toNumber(value: number | string): number {
  return typeof value === "number" ? value : Number(value);
}

export function formatAmount(
  value: number | string,
  options: { decimals?: number } = {},
): string {
  const decimals = options.decimals ?? 3;
  const magnitude = Math.abs(toNumber(value));
  const formatted = magnitude.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${formatted} KWD`;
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

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/money.test.ts
```

Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/money.ts lib/money.test.ts
git commit -m "feat: add centralized KWD money formatting helper"
```

---

### Task 7: Password hashing helper

**Files:**
- Create: `lib/auth/password.ts`
- Test: `lib/auth/password.test.ts`

**Interfaces:**
- Produces: `hashPassword(plain: string): Promise<string>`, `verifyPassword(plain: string, hash: string): Promise<boolean>`.

- [ ] **Step 1: Write the failing tests**

```typescript
// lib/auth/password.test.ts
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("produces a hash that is not the plaintext password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).not.toBe("correct horse battery staple");
  });

  it("verifies a correct password against its hash", async () => {
    const hash = await hashPassword("correct horse battery staple");
    await expect(verifyPassword("correct horse battery staple", hash)).resolves.toBe(
      true,
    );
  });

  it("rejects an incorrect password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    await expect(verifyPassword("wrong password", hash)).resolves.toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/auth/password.test.ts
```

Expected: FAIL — `./password` module not found.

- [ ] **Step 3: Implement `lib/auth/password.ts`**

```typescript
import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- lib/auth/password.test.ts
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/auth/password.ts lib/auth/password.test.ts
git commit -m "feat: add bcrypt password hashing helper"
```

---

### Task 8: Credential verification and sign-up

**Files:**
- Create: `lib/auth/verify-credentials.ts`
- Create: `lib/auth/sign-up.ts`
- Test: `lib/auth/verify-credentials.test.ts`
- Test: `lib/auth/sign-up.test.ts`

**Interfaces:**
- Consumes: `prisma` from `lib/db.ts`, `hashPassword`/`verifyPassword` from `lib/auth/password.ts`.
- Produces: `verifyCredentials(email: string, password: string): Promise<{ id: string; email: string; name: string } | null>`; `createUser(input: { name: string; email: string; password: string }): Promise<{ id: string; name: string; email: string }>`; `EmailAlreadyRegisteredError` (class extends `Error`).

- [ ] **Step 1: Write the failing test for credential verification**

```typescript
// lib/auth/verify-credentials.test.ts
import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { hashPassword } from "./password";
import { verifyCredentials } from "./verify-credentials";

describe("verifyCredentials", () => {
  afterEach(resetDb);

  it("returns the user when email and password match", async () => {
    const passwordHash = await hashPassword("s3cret-password");
    await prisma.user.create({
      data: { name: "Noura Al-Sabah", email: "noura@example.com", passwordHash },
    });

    const result = await verifyCredentials("noura@example.com", "s3cret-password");

    expect(result).toMatchObject({ email: "noura@example.com", name: "Noura Al-Sabah" });
  });

  it("returns null for an unknown email", async () => {
    const result = await verifyCredentials("nobody@example.com", "anything");
    expect(result).toBeNull();
  });

  it("returns null for a wrong password", async () => {
    const passwordHash = await hashPassword("s3cret-password");
    await prisma.user.create({
      data: { name: "Noura Al-Sabah", email: "noura@example.com", passwordHash },
    });

    const result = await verifyCredentials("noura@example.com", "wrong-password");

    expect(result).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- lib/auth/verify-credentials.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `lib/auth/verify-credentials.ts`**

```typescript
import { prisma } from "@/lib/db";
import { verifyPassword } from "./password";

export async function verifyCredentials(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return null;

  const isValid = await verifyPassword(password, user.passwordHash);
  if (!isValid) return null;

  return { id: user.id, email: user.email, name: user.name };
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- lib/auth/verify-credentials.test.ts
```

Expected: PASS (3 tests).

- [ ] **Step 5: Write the failing test for sign-up**

```typescript
// lib/auth/sign-up.test.ts
import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetDb } from "@/lib/test/reset-db";
import { createUser, EmailAlreadyRegisteredError } from "./sign-up";

describe("createUser", () => {
  afterEach(resetDb);

  it("creates a user with a hashed password", async () => {
    const user = await createUser({
      name: "Noura Al-Sabah",
      email: "noura@example.com",
      password: "s3cret-password",
    });

    expect(user).toMatchObject({ name: "Noura Al-Sabah", email: "noura@example.com" });

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toBe("s3cret-password");
  });

  it("rejects a duplicate email", async () => {
    await createUser({
      name: "Noura Al-Sabah",
      email: "noura@example.com",
      password: "s3cret-password",
    });

    await expect(
      createUser({
        name: "Someone Else",
        email: "noura@example.com",
        password: "another-password",
      }),
    ).rejects.toThrow(EmailAlreadyRegisteredError);
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

```bash
npm test -- lib/auth/sign-up.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 7: Implement `lib/auth/sign-up.ts`**

```typescript
import { prisma } from "@/lib/db";
import { hashPassword } from "./password";

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super("Email already registered");
    this.name = "EmailAlreadyRegisteredError";
  }
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
}) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new EmailAlreadyRegisteredError();

  const passwordHash = await hashPassword(input.password);
  return prisma.user.create({
    data: { name: input.name, email: input.email, passwordHash },
    select: { id: true, name: true, email: true },
  });
}
```

- [ ] **Step 8: Run the tests to verify they pass**

```bash
npm test -- lib/auth/sign-up.test.ts
```

Expected: PASS (2 tests).

- [ ] **Step 9: Commit**

```bash
git add lib/auth/verify-credentials.ts lib/auth/verify-credentials.test.ts lib/auth/sign-up.ts lib/auth/sign-up.test.ts
git commit -m "feat: add credential verification and user sign-up"
```

---

### Task 9: Auth.js configuration and route handler

**Files:**
- Create: `auth.ts`
- Create: `app/api/auth/[...nextauth]/route.ts`
- Create: `types/next-auth.d.ts`

**Interfaces:**
- Consumes: `verifyCredentials` from `lib/auth/verify-credentials.ts`.
- Produces: `auth()`, `signIn()`, `signOut()`, `handlers` exported from `@/auth`, importable by every later task that needs the current session or needs to sign a user in/out.

- [ ] **Step 1: Create `types/next-auth.d.ts`** (adds `id` to the session's `user`, matching what the `jwt`/`session` callbacks below attach)

```typescript
import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}
```

- [ ] **Step 2: Create `auth.ts`** at the project root

```typescript
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { verifyCredentials } from "@/lib/auth/verify-credentials";

export const { handlers, signIn, signOut, auth } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/sign-in" },
  // Required for any non-Vercel deployment — Auth.js only auto-trusts the request
  // Host header on Vercel or in `next dev`; without this, credentials sign-in
  // fails with "UntrustedHost" under `npm start` and in any real deployment.
  trustHost: true,
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      authorize: async (credentials) => {
        const email = credentials?.email;
        const password = credentials?.password;
        if (typeof email !== "string" || typeof password !== "string") return null;
        return verifyCredentials(email, password);
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.id = user.id;
      return token;
    },
    session({ session, token }) {
      if (typeof token.id === "string") session.user.id = token.id;
      return session;
    },
  },
});
```

- [ ] **Step 3: Create the route handler**

```typescript
// app/api/auth/[...nextauth]/route.ts
import { handlers } from "@/auth";

export const { GET, POST } = handlers;
```

- [ ] **Step 4: Verify the app builds with the new auth config**

```bash
npm run build
```

Expected: build succeeds. (No automated test here — Auth.js's internal session/JWT handling is exercised indirectly through `verifyCredentials`, already tested in Task 8, and end-to-end through the manual verification in Task 15. Testing `auth()`/`signIn()` directly would require mocking Next.js request internals that aren't part of our own code.)

- [ ] **Step 5: Commit**

```bash
git add auth.ts app/api/auth types/next-auth.d.ts
git commit -m "feat: configure Auth.js credentials provider with JWT sessions"
```

---

### Task 10: Sign-up page

**Files:**
- Create: `app/(auth)/layout.tsx`
- Create: `app/(auth)/sign-up/actions.ts`
- Create: `app/(auth)/sign-up/page.tsx`

**Interfaces:**
- Consumes: `createUser`/`EmailAlreadyRegisteredError` from `lib/auth/sign-up.ts`, `signIn` from `@/auth`, `Button`/`Card` from `components/ui/*`.
- Produces: the `/sign-up` route.

- [ ] **Step 1: Create the auth layout** (centered, no app shell — matches the design's 420px centered card)

```tsx
// app/(auth)/layout.tsx
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-page p-5">
      {children}
    </div>
  );
}
```

- [ ] **Step 2: Create `app/(auth)/sign-up/actions.ts`**

```typescript
"use server";

import { z } from "zod";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { createUser, EmailAlreadyRegisteredError } from "@/lib/auth/sign-up";

const signUpSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export type SignUpState = { error?: string } | undefined;

export async function signUpAction(
  _prevState: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const parsed = signUpSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    await createUser(parsed.data);
  } catch (error) {
    if (error instanceof EmailAlreadyRegisteredError) {
      return { error: "An account with that email already exists" };
    }
    throw error;
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Account created, but sign-in failed — try signing in manually" };
    }
    throw error;
  }
}
```

- [ ] **Step 3: Create `app/(auth)/sign-up/page.tsx`**

```tsx
"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { signUpAction } from "./actions";

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState(signUpAction, undefined);

  return (
    <Card className="w-[420px] p-9">
      <h1 className="text-[26px] font-extrabold tracking-tight text-text-strong">
        Create your account
      </h1>
      <p className="mt-1 text-sm text-text-secondary">
        Start organizing your money into financial boxes.
      </p>

      <form action={formAction} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Name
          </span>
          <input
            name="name"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Email
          </span>
          <input
            name="email"
            type="email"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Password
          </span>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-text-secondary">
        Already have an account?{" "}
        <Link href="/sign-in" className="text-text-link">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
```

- [ ] **Step 4: Manually verify** (no automated UI test for this page — its only real logic, `createUser`/`EmailAlreadyRegisteredError`, is already covered in Task 8; the rest is form wiring)

```bash
npm run db:up
npm run dev
```

Visit `http://localhost:3000/sign-up`, submit the form with a new email, confirm it redirects to `/dashboard` (a 404 is expected until Task 14 — that's fine, it proves the redirect fired). Submit the same email again and confirm the "already exists" error renders.

- [ ] **Step 5: Commit**

```bash
git add "app/(auth)"
git commit -m "feat: add sign-up page and server action"
```

---

### Task 11: Sign-in page

**Files:**
- Create: `app/(auth)/sign-in/actions.ts`
- Create: `app/(auth)/sign-in/page.tsx`
- Modify: `app/(auth)/sign-up/page.tsx` (fix the sign-in link, already present — no change expected, verify only)

**Interfaces:**
- Consumes: `signIn` from `@/auth`, `Button`/`Card` from `components/ui/*`.
- Produces: the `/sign-in` route.

- [ ] **Step 1: Create `app/(auth)/sign-in/actions.ts`**

```typescript
"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";

export type SignInState = { error?: string } | undefined;

export async function signInAction(
  _prevState: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  try {
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Invalid email or password" };
    }
    throw error;
  }
}
```

- [ ] **Step 2: Create `app/(auth)/sign-in/page.tsx`**

```tsx
"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { signInAction } from "./actions";

export default function SignInPage() {
  const [state, formAction, pending] = useActionState(signInAction, undefined);

  return (
    <Card className="w-[420px] p-9">
      <h1 className="text-[26px] font-extrabold tracking-tight text-text-strong">
        Sign in
      </h1>
      <p className="mt-1 text-sm text-text-secondary">
        Welcome back to your financial boxes.
      </p>

      <form action={formAction} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Email
          </span>
          <input
            name="email"
            type="email"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Password
          </span>
          <input
            name="password"
            type="password"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-text-secondary">
        Don&apos;t have an account?{" "}
        <Link href="/sign-up" className="text-text-link">
          Create one
        </Link>
      </p>
    </Card>
  );
}
```

- [ ] **Step 3: Manually verify**

```bash
npm run dev
```

Visit `http://localhost:3000/sign-in`, sign in with the account created in Task 10, confirm the "Invalid email or password" error shows for a wrong password.

- [ ] **Step 4: Commit**

```bash
git add "app/(auth)/sign-in"
git commit -m "feat: add sign-in page and server action"
```

---

### Task 12: Route protection via `proxy.ts`

**Files:**
- Create: `proxy.ts`

**Interfaces:**
- Consumes: `auth` from `@/auth`.

- [ ] **Step 1: Create `proxy.ts`** at the project root (Next.js 16 renamed `middleware.ts`/`middleware` to `proxy.ts`/`proxy` — see `node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md`)

```typescript
import { NextResponse } from "next/server";
import { auth } from "@/auth";

const PUBLIC_PATHS = ["/sign-in", "/sign-up"];

export const proxy = auth((req) => {
  const isPublicPath = PUBLIC_PATHS.some((path) =>
    req.nextUrl.pathname.startsWith(path),
  );

  if (!req.auth && !isPublicPath) {
    return NextResponse.redirect(new URL("/sign-in", req.nextUrl.origin));
  }

  if (req.auth && isPublicPath) {
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl.origin));
  }
});

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
```

- [ ] **Step 2: Manually verify** (this file wraps Next.js's own request augmentation from `auth()`, which isn't something to re-mock in a unit test without risking testing Auth.js's internals instead of our code — verified live instead)

```bash
npm run build
npm start &
sleep 3
curl -s -o /dev/null -w "%{http_code} -> %{redirect_url}\n" http://localhost:3000/dashboard
```

Expected: `307 -> http://localhost:3000/sign-in` (unauthenticated request to a protected route redirects to sign-in). Stop the server afterward:

```bash
kill %1
```

- [ ] **Step 3: Commit**

```bash
git add proxy.ts
git commit -m "feat: protect authenticated routes with proxy.ts"
```

---

### Task 13: Core UI primitives — Avatar, TabNav, IconButton

**Files:**
- Create: `components/ui/avatar.tsx`
- Create: `components/ui/tab-nav.tsx`
- Create: `components/ui/icon-button.tsx`
- Test: `components/ui/avatar.test.tsx`
- Test: `components/ui/tab-nav.test.tsx`

**Interfaces:**
- Consumes: `Icon`/`IconName` from `components/ui/icon.tsx`.
- Produces: `Avatar({ name, size })`, `TabNav({ tabs, className })` (tabs: `{ label: string; href: string }[]`, active tab derived from the current pathname), `IconButton({ icon, "aria-label": ariaLabel, ...props })`.

- [ ] **Step 1: Write the failing test for Avatar**

```tsx
// components/ui/avatar.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "./avatar";

describe("Avatar", () => {
  it("renders initials from a two-word name", () => {
    render(<Avatar name="Noura Al-Sabah" />);
    expect(screen.getByText("NA")).toBeInTheDocument();
  });

  it("renders a single initial for a one-word name", () => {
    render(<Avatar name="Noura" />);
    expect(screen.getByText("N")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- avatar.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/ui/avatar.tsx`**

```tsx
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.charAt(0).toUpperCase();
  return (parts[0]!.charAt(0) + parts[parts.length - 1]!.charAt(0)).toUpperCase();
}

export function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-black font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- avatar.test.tsx
```

Expected: PASS (2 tests).

- [ ] **Step 5: Write the failing test for TabNav**

```tsx
// components/ui/tab-nav.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/boxes",
}));

import { TabNav } from "./tab-nav";

describe("TabNav", () => {
  it("renders a link for every tab and marks the current one active", () => {
    render(
      <TabNav
        tabs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Boxes", href: "/boxes" },
        ]}
      />,
    );

    const dashboardLink = screen.getByRole("link", { name: "Dashboard" });
    const boxesLink = screen.getByRole("link", { name: "Boxes" });

    expect(dashboardLink).toHaveAttribute("aria-current", "false");
    expect(boxesLink).toHaveAttribute("aria-current", "page");
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

```bash
npm test -- tab-nav.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 7: Implement `components/ui/tab-nav.tsx`**

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface Tab {
  label: string;
  href: string;
}

export function TabNav({ tabs, className }: { tabs: Tab[]; className?: string }) {
  const pathname = usePathname();

  return (
    <nav className={["flex items-center gap-1", className ?? ""].join(" ")}>
      {tabs.map((tab) => {
        const isActive = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={isActive ? "page" : "false"}
            className={[
              "rounded-lg px-3 py-2 text-[15px] font-medium transition-colors",
              isActive
                ? "bg-black text-white"
                : "text-text-secondary hover:bg-gray-100",
            ].join(" ")}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
```

- [ ] **Step 8: Run the test to verify it passes**

```bash
npm test -- tab-nav.test.tsx
```

Expected: PASS (1 test).

- [ ] **Step 9: Implement `components/ui/icon-button.tsx`** (no separate test — it's a thin composition of `Icon` inside a `<button>`, already covered transitively by `Button`'s tests plus the AppHeader test in Task 14)

```tsx
import { type ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./icon";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  "aria-label": string;
}

export function IconButton({ icon, className, ...props }: IconButtonProps) {
  const classes = [
    "flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button className={classes} {...props}>
      <Icon name={icon} />
    </button>
  );
}
```

- [ ] **Step 10: Commit**

```bash
git add components/ui/avatar.tsx components/ui/avatar.test.tsx components/ui/tab-nav.tsx components/ui/tab-nav.test.tsx components/ui/icon-button.tsx
git commit -m "feat: add Avatar, TabNav, and IconButton primitives"
```

---

### Task 14: App shell (header + layout) and sign-out

**Files:**
- Create: `components/shell/app-header.tsx`
- Create: `components/shell/sign-out-button.tsx`
- Create: `app/(app)/layout.tsx`
- Test: `components/shell/app-header.test.tsx`

**Interfaces:**
- Consumes: `TabNav` from `components/ui/tab-nav.tsx`, `Avatar`/`IconButton`/`Icon` from `components/ui/*`, `formatAmount` from `lib/money.ts`, `auth`/`signOut` from `@/auth`, `prisma` from `lib/db.ts`.
- Produces: `AppHeader({ userName, totalBalance })`, the `(app)` route group's shared layout (session-gated, renders `AppHeader` + tab nav + `{children}`).

- [ ] **Step 1: Write the failing test for AppHeader**

```tsx
// components/shell/app-header.test.tsx
/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

import { AppHeader } from "./app-header";

describe("AppHeader", () => {
  it("shows the wordmark, every tab, the formatted total balance, and the user's initials", () => {
    render(<AppHeader userName="Noura Al-Sabah" totalBalance={1234.5} />);

    expect(screen.getByText("boxes")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("1,234.500 KWD")).toBeInTheDocument();
    expect(screen.getByText("NA")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npm test -- app-header.test.tsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `components/shell/app-header.tsx`**

```tsx
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { TabNav, type Tab } from "@/components/ui/tab-nav";
import { formatAmount } from "@/lib/money";

const NAV_TABS: Tab[] = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Boxes", href: "/boxes" },
  { label: "Income", href: "/income" },
  { label: "Expenses", href: "/expenses" },
  { label: "Commitments", href: "/commitments" },
  { label: "Debts", href: "/debts" },
  { label: "History", href: "/history" },
  { label: "Settings", href: "/settings" },
];

export function AppHeader({
  userName,
  totalBalance,
}: {
  userName: string;
  totalBalance: number | string;
}) {
  return (
    <header className="flex items-center gap-6 border-b border-border-subtle bg-surface-card px-7 pt-4 pb-4">
      <div className="flex items-center gap-2.5">
        <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-black">
          <Icon name="package" className="text-white" />
        </div>
        <span className="text-[19px] font-extrabold tracking-tight">boxes</span>
      </div>

      <TabNav tabs={NAV_TABS} className="flex-1" />

      <div className="flex items-center gap-4">
        <div className="text-right">
          <div className="text-xs uppercase tracking-wide text-text-muted">
            Total balance
          </div>
          <div className="tabular-nums text-[15px] font-semibold">
            {formatAmount(totalBalance)}
          </div>
        </div>
        <div className="h-6 w-px bg-border-subtle" />
        <IconButton icon="bell" aria-label="Notifications" disabled />
        <Avatar name={userName} />
      </div>
    </header>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npm test -- app-header.test.tsx
```

Expected: PASS (1 test).

- [ ] **Step 5: Implement `components/shell/sign-out-button.tsx`** (a Server Component with an inline Server Action — no `SessionProvider`/client-side `next-auth/react` needed anywhere in this app)

```tsx
import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/sign-in" });
      }}
    >
      <Button type="submit" variant="ghost" size="sm">
        Sign out
      </Button>
    </form>
  );
}
```

- [ ] **Step 6: Implement `app/(app)/layout.tsx`** — the session gate and total-balance query for every authenticated screen

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/shell/app-header";

export default async function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/sign-in");

  const { _sum } = await prisma.financialBox.aggregate({
    where: { userId: session.user.id, status: "ACTIVE" },
    _sum: { currentBalance: true },
  });

  return (
    <div className="flex min-h-screen flex-col bg-surface-page p-5">
      <div className="flex flex-1 flex-col overflow-hidden rounded-[20px] bg-surface-card shadow-shell">
        <AppHeader
          userName={session.user.name ?? session.user.email ?? "Account"}
          totalBalance={_sum.currentBalance?.toString() ?? "0"}
        />
        <div className="flex-1 overflow-auto px-7 py-6">{children}</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Commit**

```bash
git add components/shell app-header.test.tsx "app/(app)/layout.tsx"
git commit -m "feat: add authenticated app shell with header and total balance"
```

---

### Task 15: Stub routes, root redirect, and end-to-end verification

**Files:**
- Create: `app/(app)/dashboard/page.tsx`
- Create: `app/(app)/boxes/page.tsx`
- Create: `app/(app)/income/page.tsx`
- Create: `app/(app)/expenses/page.tsx`
- Create: `app/(app)/commitments/page.tsx`
- Create: `app/(app)/debts/page.tsx`
- Create: `app/(app)/history/page.tsx`
- Create: `app/(app)/settings/page.tsx`
- Modify: `app/page.tsx`
- Delete: `public/next.svg`, `public/vercel.svg`, `public/globe.svg`, `public/file.svg`, `public/window.svg` (unused `create-next-app` boilerplate assets)

**Interfaces:**
- Consumes: `SignOutButton` from `components/shell/sign-out-button.tsx` (used on the Settings stub only, matching the design's account card).

- [ ] **Step 1: Create the 7 simple stub pages** (Dashboard, Boxes, Income, Expenses, Commitments, Debts, History — each is a one-line placeholder; a later phase replaces it)

```tsx
// app/(app)/dashboard/page.tsx
export default function DashboardPage() {
  return <p className="text-text-secondary">Dashboard — coming in Phase 1.</p>;
}
```

```tsx
// app/(app)/boxes/page.tsx
export default function BoxesPage() {
  return <p className="text-text-secondary">Financial boxes — coming in Phase 1.</p>;
}
```

```tsx
// app/(app)/income/page.tsx
export default function IncomePage() {
  return <p className="text-text-secondary">Income — coming in Phase 2.</p>;
}
```

```tsx
// app/(app)/expenses/page.tsx
export default function ExpensesPage() {
  return <p className="text-text-secondary">Expenses — coming in Phase 3.</p>;
}
```

```tsx
// app/(app)/commitments/page.tsx
export default function CommitmentsPage() {
  return <p className="text-text-secondary">Commitments — coming in Phase 4.</p>;
}
```

```tsx
// app/(app)/debts/page.tsx
export default function DebtsPage() {
  return <p className="text-text-secondary">Debts — coming in Phase 5.</p>;
}
```

```tsx
// app/(app)/history/page.tsx
export default function HistoryPage() {
  return <p className="text-text-secondary">Financial history — coming in Phase 6.</p>;
}
```

- [ ] **Step 2: Create the Settings stub with the account card** (this piece of Settings — account info + sign-out — is genuinely foundation-level since it's the only working control the app has right now)

```tsx
// app/(app)/settings/page.tsx
import { auth } from "@/auth";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { SignOutButton } from "@/components/shell/sign-out-button";

export default async function SettingsPage() {
  const session = await auth();
  const name = session?.user?.name ?? session?.user?.email ?? "Account";

  return (
    <div className="max-w-[820px]">
      <Card className="flex items-center justify-between p-5 shadow-card">
        <div className="flex items-center gap-3.5">
          <Avatar name={name} size={52} />
          <div>
            <div className="font-semibold text-text-strong">{name}</div>
            <div className="text-sm text-text-muted">{session?.user?.email}</div>
          </div>
        </div>
        <SignOutButton />
      </Card>
      <p className="mt-4 text-sm text-text-secondary">
        Currency, reference data, and business rules settings arrive in Phase 6.
      </p>
    </div>
  );
}
```

- [ ] **Step 3: Replace `app/page.tsx`** with a session-based redirect (the `create-next-app` splash page is no longer needed)

```tsx
import { redirect } from "next/navigation";
import { auth } from "@/auth";

export default async function RootPage() {
  const session = await auth();
  redirect(session?.user ? "/dashboard" : "/sign-in");
}
```

- [ ] **Step 4: Remove the unused boilerplate SVGs**

```bash
rm public/next.svg public/vercel.svg public/globe.svg public/file.svg public/window.svg
```

- [ ] **Step 5: Full end-to-end manual verification**

```bash
npm run db:up
npm run db:migrate
npm run db:seed 2>/dev/null || echo "seed script arrives in Task 16 of a later phase — skip for now"
npm run build
npm run dev
```

Walk through in a browser:
1. Visit `http://localhost:3000/` while signed out → redirected to `/sign-in`.
2. Visit `/sign-up`, create an account → redirected to `/dashboard`, header shows the shell with all 8 tabs, your initials in the avatar, and "0.000 KWD" total balance (no boxes exist yet).
3. Click through every tab in the header — each renders its stub text, no 404s, the active tab is visually highlighted.
4. Go to `/settings`, confirm your name/email and the Sign out button render; click it → redirected to `/sign-in`.
5. Try visiting `/dashboard` directly while signed out → redirected to `/sign-in` (proxy protection working).

- [ ] **Step 6: Run the full test suite once more before closing out the phase**

```bash
npm test
npm run build
```

Expected: all tests pass, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add "app/(app)" app/page.tsx public
git commit -m "feat: add stub routes for all modules and root session redirect"
```

---

## Notes for Phase 1 onward

- The seed script (mirroring the mock's data: user "Noura Al-Sabah", 6 boxes, 4 income types, 5 income transactions, 8 expenses, 4 commitments, 4 debts) was **deliberately deferred out of this plan** — it has no consumer until Phase 1 needs real box data to display, and writing it now against a schema no screen yet reads from would be untested scaffolding. Add it as the first task of the Phase 1 plan, once the Boxes list/detail screens exist to verify it against.
- `Select`, `SearchInput`, `Drawer`, and `Toast` primitives are likewise deferred to the phase that first consumes them (Drawer/Toast in Phase 1's create-box flow; Select/SearchInput in Phase 3's expense filters) rather than built speculatively here.
