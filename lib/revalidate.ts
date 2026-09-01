import { revalidatePath } from "next/cache";

export function revalidateFinancialViews(boxIds: string[]) {
  revalidatePath("/boxes");
  for (const boxId of boxIds) {
    revalidatePath(`/boxes/${boxId}`);
  }
  revalidatePath("/dashboard");
  revalidatePath("/income");
  revalidatePath("/expenses");
  revalidatePath("/commitments");
}
