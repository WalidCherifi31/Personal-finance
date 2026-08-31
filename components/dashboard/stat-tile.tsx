export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border-subtle p-4">
      <div className="text-label uppercase tracking-label text-text-muted">{label}</div>
      <div className="mt-1 text-heading font-bold tabular-nums text-text-strong">{value}</div>
      {hint ? <div className="mt-1 text-sm text-text-muted">{hint}</div> : null}
    </div>
  );
}
