import { cn } from "@/lib/utils";

/** Yellow count for the court band. Decorative: the control it sits on says the number in its own label. */
export const UnreadBadge = ({ count, className }: { count: number; className?: string }) =>
  count > 0 ? (
    <span
      className={cn("shrink-0 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-line text-warning-foreground text-[0.6875rem] font-bold leading-none tabular grid place-items-center", className)}
      aria-hidden
    >
      {count > 9 ? "9+" : count}
    </span>
  ) : null;
