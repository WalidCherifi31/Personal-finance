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
