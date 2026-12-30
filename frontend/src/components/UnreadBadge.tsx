import { cn } from "@/lib/utils";

/** Yellow count for the bar. Decorative: the control it sits on says the number in its own label. */
export const UnreadBadge = ({ count, className }: { count: number; className?: string }) =>
  count > 0 ? (
    <span
      className={cn("tabular grid h-[1.125rem] min-w-[1.125rem] shrink-0 place-items-center rounded-full bg-line px-1 text-[0.6875rem] font-bold leading-none text-line-foreground", className)}
      aria-hidden
    >
      {count > 9 ? "9+" : count}
    </span>
  ) : null;
