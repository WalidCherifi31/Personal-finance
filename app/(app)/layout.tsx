import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { AppHeader } from "@/components/shell/app-header";
import { ToastProvider } from "@/components/ui/toast";

export default async function AppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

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
        <div className="flex-1 overflow-auto px-7 py-6">
          <ToastProvider>{children}</ToastProvider>
        </div>
      </div>
    </div>
  );
}
