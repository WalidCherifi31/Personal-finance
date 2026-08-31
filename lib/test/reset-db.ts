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
