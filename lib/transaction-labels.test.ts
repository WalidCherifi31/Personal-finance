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
