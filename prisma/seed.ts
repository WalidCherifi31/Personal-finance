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
