import { type ReactNode } from "react";
import { Icon, type IconName } from "./icon";

export function EmptyState({
  icon,
  message,
  action,
}: {
  icon: IconName;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-default py-16 text-center">
      <Icon name={icon} size={28} className="text-text-muted" />
      <p className="text-text-secondary">{message}</p>
      {action}
    </div>
  );
}
