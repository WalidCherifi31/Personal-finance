import { type HTMLAttributes } from "react";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const classes = [
    "rounded-3xl bg-surface-card shadow-panel",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return <div className={classes} {...props} />;
}
