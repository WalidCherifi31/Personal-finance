-- DropForeignKey
ALTER TABLE "CommitmentPayment" DROP CONSTRAINT "CommitmentPayment_commitmentId_fkey";

-- DropForeignKey
ALTER TABLE "DebtPayment" DROP CONSTRAINT "DebtPayment_debtId_fkey";

-- AddForeignKey
ALTER TABLE "CommitmentPayment" ADD CONSTRAINT "CommitmentPayment_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "Commitment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebtPayment" ADD CONSTRAINT "DebtPayment_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "Debt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
