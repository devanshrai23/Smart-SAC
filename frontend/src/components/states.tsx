import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** An empty list: say what would be here and what to do about it */
export const EmptyState = ({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) => (
  <div className={cn("rounded-lg border border-dashed border-input p-6", className)}>
    <p className="font-semibold">{title}</p>
    {children && <div className="mt-1 max-w-[60ch] text-muted-foreground">{children}</div>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

/** A failed load: what went wrong and a way to retry */
export const ErrorState = ({
  title = "Couldn’t load this",
  error,
  onRetry,
  className,
}: {
  title?: string;
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}) => (
  <div className={cn("max-w-xl rounded-lg border border-destructive bg-card p-6", className)} role="alert">
    <p className="text-lg font-semibold">{title}</p>
    <p className="mt-1 text-muted-foreground">
      {error instanceof Error ? error.message : "Check that you’re online, then try again."}
    </p>
    {onRetry && (
      <Button className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    )}
  </div>
);

/** What went wrong with a form as a whole, above its fields */
export const FormError = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-destructive bg-destructive/10 px-3 py-2 text-sm font-medium" role="alert">
    {children}
  </p>
);

export const ListSkeleton = ({ rows = 4, className, rowClassName = "h-12" }: { rows?: number; className?: string; rowClassName?: string }) => (
  <div className={cn("space-y-3", className)} aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <Skeleton key={i} className={cn("w-full", rowClassName)} />
    ))}
  </div>
);

/** The button under a list that comes a page at a time; nothing once it's all shown */
export const LoadMore = ({ list }: { list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) =>
  list.hasNextPage && (
    <div className="p-4 text-center">
      <Button variant="outline" size="sm" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
        {list.isFetchingNextPage ? "Loading…" : "Load more"}
      </Button>
    </div>
  );

/** Shown while a page's code loads: the bar, the court and a few placeholder rows */
export const PageSkeleton = () => (
  <div className="min-h-screen bg-background" aria-busy="true" aria-label="Loading page">
    <div className="h-16 bg-court-deep" />
    <div className="h-40 border-b-4 border-line bg-court" />
    <div className="shell pt-10">
      <ListSkeleton rows={5} />
    </div>
  </div>
);
