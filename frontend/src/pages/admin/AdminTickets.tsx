import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { api, qs } from "@/lib/api";
import { useDebounced } from "@/lib/useDebounced";
import { qk } from "@/lib/queryKeys";
import { formatDayClock, TICKET_STATUS_LABEL } from "@/lib/format";
import type { StaffTicketList, Ticket, TicketStatus } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { TicketRow } from "@/components/TicketRow";
import { TicketStatusLabel } from "@/components/StatusTag";
import { TicketReplyForm, TicketTimeline } from "@/components/TicketTimeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

type Filter = "all" | TicketStatus;
const FILTERS: Filter[] = ["open", "in_process", "closed", "all"];

const TicketDetail = ({ ticketId }: { ticketId: string }) => {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const ticket = useQuery({ queryKey: qk.ticket(ticketId), queryFn: () => api.get<Ticket>(`/admin/get-ticket/${ticketId}`) });

  const update = (fresh: Ticket) => {
    queryClient.setQueryData(qk.ticket(fresh.id), fresh);
    queryClient.invalidateQueries({ queryKey: qk.staffTickets });
    queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
  };

  const setStatus = useMutation({
    mutationFn: (newStatus: TicketStatus) => api.post<Ticket>("/admin/update-ticket", { ticketId, newStatus, note: note.trim() || undefined }),
    onSuccess: (fresh, status) => {
      update(fresh);
      setNote("");
      toast.success(`Marked ${TICKET_STATUS_LABEL[status].toLowerCase()}`, { description: "The student has been notified." });
    },
  });
  const reply = useMutation({
    mutationFn: (body: string) => api.post<Ticket>(`/admin/add-ticket-comment/${ticketId}`, { body }),
    onSuccess: (fresh) => {
      update(fresh);
      toast.success("Reply sent", { description: "The student gets a notification." });
    },
  });

  if (ticket.isLoading) return <ListSkeleton rows={4} />;
  if (ticket.error || !ticket.data) return <ErrorState title="Couldn’t open that ticket" error={ticket.error} onRetry={() => ticket.refetch()} />;
  const t = ticket.data;

  return (
    <article className="space-y-6">
      <header>
        <h2 className="type-heading break-words text-4xl">{t.heading}</h2>
        <p className="mt-3">
          <span className="inline-block font-semibold sentence">
            {t.kind === "broken" ? `Broken: ${t.equipment?.name ?? "removed item"}` : `Request: ${t.requestedItem} for ${t.requestedGame}`}
          </span>
          <span className="text-muted-foreground">, opened {formatDayClock(t.createdAt)}</span>
        </p>
        <p className="break-words text-muted-foreground">
          {t.sender?.fullname} ({t.sender?.roll_no}),{" "}
          <a href={`mailto:${t.sender?.email}`} className="hit break-all underline underline-offset-4 hover:text-primary">
            {t.sender?.email}
          </a>
        </p>
      </header>

      <TicketTimeline ticket={t} viewer="staff" />

      <section aria-labelledby="status-heading" className="max-w-[65ch] space-y-3">
        <h3 id="status-heading" className="flex items-center gap-2 text-sm font-semibold">
          Status <TicketStatusLabel status={t.status} />
        </h3>
        <label htmlFor="status-note" className="sr-only">
          Note to the student
        </label>
        <Input id="status-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note sent with the status change" maxLength={1000} />
        <div className="flex flex-wrap gap-2">
          {(["open", "in_process", "closed"] as const)
            .filter((s) => s !== t.status)
            .map((s) => (
              <Button key={s} variant={s === "closed" ? "default" : "outline"} disabled={setStatus.isPending} onClick={() => setStatus.mutate(s)}>
                {s === "open" ? "Reopen" : s === "in_process" ? "Start work" : "Close ticket"}
              </Button>
            ))}
        </div>
      </section>

      {t.status !== "closed" && (
        <TicketReplyForm onSubmit={(body) => reply.mutateAsync(body)} pending={reply.isPending} placeholder="Ask a question or say what’s being done" />
      )}
    </article>
  );
};

const AdminTickets = () => {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("ticket");
  const [filter, setFilter] = useState<Filter>("open");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());

  useEffect(() => setPage(1), [filter, q]);

  const list = useQuery({
    queryKey: [...qk.staffTickets, filter, page, q],
    queryFn: () => api.get<StaffTicketList>(`/admin/get-tickets${qs({ status: filter, page, q })}`),
    placeholderData: keepPreviousData,
  });

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("ticket", id);
    else next.delete("ticket");
    setParams(next, { replace: true });
  };

  const data = list.data;

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <PageHeader
        title="Tickets"
        description="Broken equipment reports and requests for new equipment from students."
        actions={
          <SearchInput
            placeholder="Search heading, item or student"
            aria-label="Search tickets by heading, item or student"
            className="w-full md:w-80"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        }
      >
        <Segmented
          label="Filter by status"
          tone="band"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((value) => ({
            value,
            label: `${value === "all" ? "All" : TICKET_STATUS_LABEL[value]}${data ? ` (${data.counts[value]})` : ""}`,
          }))}
        />
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        <div className={cn("grid grid-cols-1 gap-x-14 gap-y-8", selectedId && "lg:grid-cols-[22rem_minmax(0,1fr)]")}>
          <div className={cn("min-w-0 self-start", selectedId && "hidden lg:block")}>
            {!selectedId && Boolean(data?.tickets.length) && <p className="mb-4 text-muted-foreground">Pick a ticket to see its history, reply or change its status.</p>}
            {list.error ? (
              <ErrorState title="Couldn’t load tickets" error={list.error} onRetry={() => list.refetch()} />
            ) : !data ? (
              <ListSkeleton rows={5} rowClassName="h-16" />
            ) : data.tickets.length === 0 ? (
              <EmptyState title={q ? `No tickets match “${q}”` : filter === "open" ? "No open tickets" : "No tickets here"}>
                {filter === "open" && !q ? "Nothing is waiting on the desk." : "Try another status or search."}
              </EmptyState>
            ) : (
              <>
                <ul className={cn("divide-y divide-border border-y border-border transition-opacity", list.isFetching && "opacity-70")} aria-label="Tickets">
                  {data.tickets.map((t) => (
                    <TicketRow
                      key={t.id}
                      ticket={t}
                      detail={
                        <span className="inline-block sentence">
                          {t.equipment?.name ?? "New equipment request"}, {t.sender?.fullname}
                        </span>
                      }
                      selected={selectedId === t.id}
                      wide={!selectedId}
                      onOpen={() => open(t.id)}
                    />
                  ))}
                </ul>
                {data.totalPages > 1 && (
                  <nav className="mt-4 flex items-center gap-3" aria-label="Pages">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <span className="text-sm text-muted-foreground tabular">
                      Page {data.page} of {data.totalPages}
                    </span>
                    <Button variant="outline" size="sm" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
                      Next
                    </Button>
                  </nav>
                )}
              </>
            )}
          </div>

          <section aria-live="polite" className={cn("min-w-0", !selectedId && "hidden")}>
            <Button variant="link" className="mb-4 px-0 lg:hidden" onClick={() => open(null)}>
              <ArrowLeft />
              All tickets
            </Button>
            {selectedId && <TicketDetail key={selectedId} ticketId={selectedId} />}
          </section>
        </div>
      </main>
    </div>
  );
};

export default AdminTickets;
