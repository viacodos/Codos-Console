import { ArrowRight } from "lucide-react";

type Props = { label: string; count: number; onClick: () => void };

export function ViewAllButton({ label, count, onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--cc-brand)] transition-colors hover:bg-[var(--cc-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
    >
      {label}
      {count > 0 && (
        <span className="rounded-full bg-[var(--cc-raised)] px-2 py-0.5 text-xs tabular-nums text-[var(--cc-muted)]">
          {count}
        </span>
      )}
      <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
    </button>
  );
}
