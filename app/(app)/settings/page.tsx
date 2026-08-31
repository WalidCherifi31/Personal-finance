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
