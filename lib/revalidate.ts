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
  revalidatePath("/history");
  revalidatePath("/settings");
  for (const debtId of debtIds) {
    revalidatePath(`/debts/${debtId}`);
  }
}
