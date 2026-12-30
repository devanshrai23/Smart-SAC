import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SegmentedProps<T> {
  /** Names the group for screen readers, unless `labelledBy` points at a visible label */
  label?: string;
  labelledBy?: string;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  /** "band" sits on the court-green header, "floor" on the page */
  tone?: "floor" | "band";
  className?: string;
  /** Extra classes for each button, such as `sentence` */
  itemClassName?: string;
}

/** Browsers leave a half-hidden button where it is in a scrolling row */
const reveal = (button: HTMLElement) => button.scrollIntoView({ block: "nearest", inline: "nearest" });

/** A short list of choices where one is on: filters, days, durations. The chosen one is yellow on the court and green on the floor. */
export const Segmented = <T extends string | number | null>({
  label,
  labelledBy,
  options,
  value,
  onChange,
  tone = "floor",
  className,
  itemClassName,
}: SegmentedProps<T>) => (
  <div
    role="group"
    aria-label={label}
    aria-labelledby={labelledBy}
    className={cn(
      "flex w-fit max-w-full gap-1 rounded-lg p-1",
      // On a phone the band keeps one line that scrolls, so the page below doesn't jump when the choices arrive
      tone === "band" ? "overflow-x-auto bg-court-deep [scrollbar-width:none] sm:flex-wrap sm:overflow-visible" : "flex-wrap bg-muted",
      className
    )}
  >
    {options.map((option) => {
      const on = option.value === value;
      return (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={on}
          disabled={option.disabled}
          onClick={(e) => {
            reveal(e.currentTarget);
            onChange(option.value);
          }}
          // Keyboard only: a press focuses too, and the row must not move before the finger lifts
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && reveal(e.currentTarget)}
          className={cn(
            "tabular relative min-h-9 max-w-full shrink-0 scroll-mx-6 whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors can:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55",
            tone === "band"
              ? on
                ? "bg-line text-line-foreground focus-visible:outline-line"
                : "text-court-muted can:hover:bg-court-rule can:hover:text-court-foreground focus-visible:outline-line"
              : on
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground can:hover:bg-card can:hover:text-foreground",
            itemClassName
          )}
        >
          {option.label}
        </button>
      );
    })}
  </div>
);
