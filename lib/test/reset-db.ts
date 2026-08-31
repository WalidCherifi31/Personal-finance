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

// Guard rail, not exhaustive URL parsing: this project's convention is that
// every test database name ends in `_test` (see `.env.test`'s
// `personal_finance_test`). This only checks the DATABASE_URL string read
// fresh from process.env at call time — it can't verify what the already-
// constructed `prisma` client in `lib/db.ts` is actually connected to, since
// that client captures its connection string once at module load. In normal
// test runs this is moot: `vitest.setup.ts` sets DATABASE_URL from
// `.env.test` before any test file imports `lib/db`, so the two always agree.
function assertTestDatabaseUrl(url: string | undefined): asserts url is string {
  if (!url) {
    throw new Error(
      "resetDb() refused to run: DATABASE_URL is not set. Refusing to guess which database to truncate.",
    );
  }
  if (!/_test(\?.*)?$/.test(url)) {
    throw new Error(
      `resetDb() refused to run: DATABASE_URL does not look like a test database (expected it to end in "_test"). Got: ${url}`,
    );
  }
}

export async function resetDb() {
  assertTestDatabaseUrl(process.env.DATABASE_URL);

  await prisma.$transaction(
    TABLES.map((table) =>
      prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE`),
    ),
  );
}
