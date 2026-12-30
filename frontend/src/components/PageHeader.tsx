import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Buttons on the band; use variant="line" for the primary one */
  actions?: ReactNode;
  /** What the page is worked with: a day picker, filters, today's figures */
  children?: ReactNode;
  /** Shorter band for pages that need the vertical space, like Chat */
  compact?: boolean;
}

/**
 * The court: a green band below the fixed bar that holds the page's title and controls, and ends in the yellow line.
 */
const PageHeader = ({ title, description, actions, children, compact = false }: PageHeaderProps) => (
  <div className="border-b-4 border-line bg-court pt-16 text-court-foreground">
    <div className={cn("shell", compact ? "py-4" : "pb-7 pt-8 sm:pb-8 sm:pt-10")}>
      <div className="flex flex-col gap-x-10 gap-y-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className={cn("type-title", compact ? "text-4xl" : "text-5xl sm:text-6xl")}>{title}</h1>
          {description && <p className="mt-3 max-w-[62ch] text-court-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-7">{children}</div>}
    </div>
  </div>
);

export default PageHeader;
