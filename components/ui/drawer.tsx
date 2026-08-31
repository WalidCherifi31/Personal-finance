import { type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}

export function Drawer({ open, onClose, title, subtitle, children, className }: DrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} aria-hidden="true" />
      <div
        className={cn(
          "absolute right-0 top-0 flex h-full w-[460px] flex-col bg-surface-card shadow-panel",
          "animate-[drawer-in_380ms_var(--ease-out,cubic-bezier(.16,1,.3,1))_forwards]",
          className,
        )}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between border-b border-border-subtle px-8 py-7">
          <div>
            <h2 className="text-heading font-extrabold tracking-tight text-text-strong">
              {title}
            </h2>
            {subtitle ? <p className="mt-1 text-sm text-text-secondary">{subtitle}</p> : null}
          </div>
          <IconButton icon="x" aria-label="Close" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-auto px-8 py-6">{children}</div>
      </div>
    </div>
  );
}
