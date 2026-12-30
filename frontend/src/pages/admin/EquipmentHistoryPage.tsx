import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatClock, formatDayClock, normalizeStatus } from "@/lib/format";
import type { EquipmentStatus, HistoryEntry, Paged } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EquipmentStatusLabel } from "@/components/StatusTag";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface OverviewItem {
  id: string;
  name: string;
  status: EquipmentStatus;
  total: number;
  history: HistoryEntry[];
}

const HistoryRow = ({ entry }: { entry: HistoryEntry }) => {
  const status = normalizeStatus(entry.status);
  const who = entry.student ? `${entry.student.name} (${entry.student.rollNo})` : entry.rollNo;
  return (
    <li className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[5rem_10rem_minmax(0,1fr)]">
      <EquipmentStatusLabel status={status} />
      <time dateTime={entry.changedAt} className="tabular text-sm text-muted-foreground">
        {formatDayClock(entry.changedAt)}
      </time>
      <span className="col-start-2 min-w-0 break-words sm:col-start-auto">
        {status === "in_use" ? (
          <>
            {who ?? "Unknown student"}
            {entry.dueAt && <span className="text-muted-foreground tabular">, due {formatClock(entry.dueAt)}</span>}
          </>
        ) : (
          <span className="text-muted-foreground">{status === "available" ? "Back at the desk" : "Taken out of use"}</span>
        )}
        {entry.staff && <span className="text-muted-foreground">, by {entry.staff}</span>}
      </span>
    </li>
  );
};

const FullHistory = ({ item, onClose }: { item: OverviewItem; onClose: () => void }) => {
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: [...qk.itemHistory, item.id, page],
    queryFn: () => api.get<Paged & { history: HistoryEntry[] }>(`/admin/get-equipment-history/${item.id}${qs({ page })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="sentence">{item.name}</DialogTitle>
          <DialogDescription>Every status change, newest first. History is kept for 90 days.</DialogDescription>
        </DialogHeader>
        {history.error ? (
          <ErrorState error={history.error} onRetry={() => history.refetch()} />
        ) : !history.data ? (
          <ListSkeleton rows={5} rowClassName="h-8" />
        ) : (
          <>
            <ol className="max-h-[60vh] divide-y divide-border overflow-y-auto border-y border-border">
              {history.data.history.map((entry) => (
                <HistoryRow key={entry.id} entry={entry} />
              ))}
            </ol>
            {history.data.totalPages > 1 && (
              <nav className="flex items-center gap-3" aria-label="Pages">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Newer
                </Button>
                <span className="text-sm text-muted-foreground tabular">
                  Page {history.data.page} of {history.data.totalPages}
                </span>
                <Button variant="outline" size="sm" disabled={page >= history.data.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Older
                </Button>
              </nav>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

const EquipmentHistoryPage = () => {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<OverviewItem | null>(null);
  const overview = useQuery({ queryKey: qk.historyOverview, queryFn: () => api.get<OverviewItem[]>("/admin/get-equipment-history-overview") });

  const term = search.trim().toLowerCase();
  const items = (overview.data ?? []).filter((i) => !term || i.name.toLowerCase().includes(term));

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <PageHeader
        title="History"
        description="Every status change for each item, who had it, and which staff member made the change."
        actions={<SearchInput placeholder="Search equipment" aria-label="Search equipment" className="w-full md:w-72" value={search} onChange={(e) => setSearch(e.target.value)} />}
      />

      <main id="main" tabIndex={-1} className="shell pb-20 focus:outline-none">
        {overview.error ? (
          <ErrorState className="mt-10" title="Couldn’t load history" error={overview.error} onRetry={() => overview.refetch()} />
        ) : overview.isLoading ? (
          <ListSkeleton rows={4} rowClassName="h-28" className="pt-10" />
        ) : items.length === 0 ? (
          <EmptyState className="mt-10" title={term ? `No equipment matches “${search.trim()}”` : "No equipment yet"}>
            {term ? "Check the spelling or clear the search." : "History appears here once items are added and lent."}
          </EmptyState>
        ) : (
          <div>
            {items.map((item) => (
              <section key={item.id} aria-labelledby={`history-${item.id}`} className="part">
                <div className="flex items-baseline justify-between gap-4 lg:flex-col lg:justify-start lg:gap-2">
                  <h2 id={`history-${item.id}`} className="type-heading text-3xl sentence">
                    {item.name}
                  </h2>
                  {item.total > item.history.length && (
                    <Button variant="link" size="sm" className="h-auto p-0 underline" onClick={() => setOpen(item)}>
                      All {item.total} changes
                    </Button>
                  )}
                </div>
                {item.history.length === 0 ? (
                  <p className="text-muted-foreground lg:pt-1">No changes recorded yet.</p>
                ) : (
                  <ol className="min-w-0 divide-y divide-border lg:-mt-2">
                    {item.history.map((entry) => (
                      <HistoryRow key={entry.id} entry={entry} />
                    ))}
                  </ol>
                )}
              </section>
            ))}
          </div>
        )}
      </main>

      {open && <FullHistory item={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

export default EquipmentHistoryPage;
