import { type HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const classes = cn("rounded-3xl bg-surface-card shadow-panel", className);
  return <div className={classes} {...props} />;
}
