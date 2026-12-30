import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatDate } from "@/lib/format";
import type { Announcement, Paged } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";

/** Public: anyone can read announcements, signed in or not */
const AllAnnouncements = () => {
  const { authType } = useAuth();
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...qk.announcements, page],
    queryFn: () => api.get<Paged & { announcements: Announcement[] }>(`/users/get-announcements${qs({ page })}`),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  return (
    <div className="min-h-screen bg-background">
      {authType ? (
        <Navbar role={authType} />
      ) : (
        <header className="fixed inset-x-0 top-0 z-50 bg-court-deep text-court-foreground">
          <div className="shell flex h-16 items-center">
            <a href="/" className="type-display text-[1.875rem] leading-none focus-visible:outline-line">
              Smart SAC
            </a>
          </div>
        </header>
      )}
      <PageHeader title="Announcements" description="News from the SAC office, newest first." />

      <main id="main" tabIndex={-1} className="shell pb-20 pt-4 focus:outline-none sm:pt-6">
        {query.error ? (
          <ErrorState title="Couldn’t load announcements" error={query.error} onRetry={() => query.refetch()} />
        ) : !data ? (
          <ListSkeleton rows={3} rowClassName="h-24" />
        ) : data.announcements.length === 0 ? (
          <EmptyState title="No announcements yet">The SAC office posts closures, new equipment and tournaments here.</EmptyState>
        ) : (
          <>
            <ol className="divide-y divide-border">
              {data.announcements.map((ann) => (
                <li key={ann.id}>
                  <article className="grid grid-cols-1 gap-x-10 gap-y-2 py-8 lg:grid-cols-[9rem_minmax(0,26rem)_minmax(0,1fr)]">
                    <time dateTime={ann.createdAt} className="tabular text-sm font-semibold text-muted-foreground lg:pt-1.5">
                      {formatDate(ann.createdAt)}
                    </time>
                    <h2 className="type-heading text-3xl">{ann.heading}</h2>
                    <div className="lg:pt-0.5">
                      <p className="max-w-[62ch] whitespace-pre-line break-words">{ann.content}</p>
                      {ann.footer && <p className="mt-2 text-sm text-muted-foreground">{ann.footer}</p>}
                    </div>
                  </article>
                </li>
              ))}
            </ol>
            {data.totalPages > 1 && (
              <nav className="mt-6 flex items-center gap-3" aria-label="Pages">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Newer
                </Button>
                <span className="text-sm text-muted-foreground tabular">
                  Page {data.page} of {data.totalPages}
                </span>
                <Button variant="outline" size="sm" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Older
                </Button>
              </nav>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default AllAnnouncements;
