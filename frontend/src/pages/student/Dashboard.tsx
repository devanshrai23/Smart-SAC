import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatClock, formatDayClock, formatDue, formatHour } from "@/lib/format";
import { RESERVATION_MINUTES, SAC_CLOSE_HOUR, SAC_OPEN_HOUR } from "@/lib/policy";
import { closesAt, untilClosing } from "@/lib/time";
import type { CurrentStudent, Player, StudentDashboard as DashboardData, StudentEquipmentItem } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EquipmentRack } from "@/components/EquipmentRegister";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Filter = "available" | "all";

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

const TextLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-link whitespace-nowrap text-sm">
    {children}
  </Link>
);

/** Something about this student that matters before anything else, on the court band */
const Standing = ({ tone, title, children }: { tone: "yours" | "stop" | "closed"; title: string; children: ReactNode }) => (
  <div
    role="status"
    className={cn(
      "max-w-xl rounded-lg px-4 py-3",
      tone === "yours" && "bg-line text-line-foreground",
      tone === "stop" && "bg-destructive text-destructive-foreground",
      tone === "closed" && "bg-court-deep text-court-foreground"
    )}
  >
    <p className="text-lg font-semibold leading-snug sentence">{title}</p>
    <p className="tabular text-sm">{children}</p>
  </div>
);

const StudentDashboard = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const dashboard = useQuery({
    queryKey: qk.studentDashboard,
    queryFn: () => api.get<DashboardData>("/users/dashboard"),
  });
  const me = useQuery({ queryKey: qk.me, queryFn: () => api.get<CurrentStudent>("/users/current-user") });
  const players = useQuery({ queryKey: [...qk.players, "first"], queryFn: () => api.get<Player[]>("/users/get-all-players?limit=5") });

  // Reserve and cancel update the rack straight away and roll back if the server says no
  const updateRack = (fn: (items: StudentEquipmentItem[]) => StudentEquipmentItem[]) => {
    const previous = queryClient.getQueryData<DashboardData>(qk.studentDashboard);
    if (previous) queryClient.setQueryData<DashboardData>(qk.studentDashboard, { ...previous, equipment: fn(previous.equipment) });
    return { previous };
  };
  const rollback = (context?: { previous?: DashboardData }) => {
    if (context?.previous) queryClient.setQueryData(qk.studentDashboard, context.previous);
  };

  const reserve = useMutation({
    mutationFn: (equipmentId: string) => api.post<{ reservedUntil: string }>("/users/reserve-equipment", { equipmentId }),
    onMutate: async (equipmentId) => {
      await queryClient.cancelQueries({ queryKey: qk.studentDashboard });
      const until = untilClosing(RESERVATION_MINUTES).toISOString();
      return updateRack((items) => items.map((i) => (i.id === equipmentId ? { ...i, reservation: { mine: true, until } } : i)));
    },
    onSuccess: ({ reservedUntil }) => toast.success(`Held until ${formatClock(reservedUntil)}`, { description: "Collect it from the SAC desk with your ID." }),
    onError: (_e, _id, context) => rollback(context),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.studentDashboard });
      queryClient.invalidateQueries({ queryKey: qk.me });
    },
  });

  const cancel = useMutation({
    mutationFn: (equipmentId: string) => api.post("/users/cancel-reservation", { equipmentId }),
    onMutate: async (equipmentId) => {
      await queryClient.cancelQueries({ queryKey: qk.studentDashboard });
      return updateRack((items) => items.map((i) => (i.id === equipmentId ? { ...i, reservation: null } : i)));
    },
    onSuccess: () => toast.success("Reservation cancelled"),
    onError: (_e, _id, context) => rollback(context),
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.studentDashboard }),
  });

  const sendMessage = useMutation({
    mutationFn: (variables: { receiverId: string; content: string }) => api.post("/users/send-message", variables),
    onSuccess: () => toast.success("Request sent", { description: "It’s in your chat with them." }),
  });

  const data = dashboard.data;
  const firstName = user?.fullname.split(" ")[0];
  const equipment = data?.equipment ?? [];
  const isFree = (e: StudentEquipmentItem) => e.status === "available" && (!e.reservation || e.reservation.mine);
  const availableCount = equipment.filter(isFree).length;
  const holdingSomething = equipment.some((e) => e.reservation?.mine);
  const pendingId = (reserve.isPending && reserve.variables) || (cancel.isPending && cancel.variables) || null;
  const search = query.trim().toLowerCase();
  const visibleEquipment = equipment
    .filter((e) => filter === "all" || isFree(e))
    .filter((e) => !search || e.name.toLowerCase().includes(search))
    // Every piece keeps its place on the rack, whatever its state
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const yours = equipment.filter((e) => e.borrowedByMe || e.reservation?.mine);
  const standing = data?.standing;
  const closed = !closesAt();
  const bookings = me.data?.roomBookings ?? [];
  const announcements = data?.announcements ?? [];
  const openTickets = data?.openTickets ?? 0;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <PageHeader
        title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
        description={
          data
            ? equipment.length === 0
              ? "The desk hasn’t added any equipment yet."
              : availableCount === 0
                ? "Everything at the SAC is out right now."
                : `${availableCount} of ${equipment.length} items are free at the SAC right now.`
            : dashboard.isLoading
              ? "Checking what’s free…"
              : undefined
        }
      >
        {(standing?.blocked || closed || yours.length > 0) && (
          <div className="flex flex-wrap gap-3">
            {yours.map((e) => (
              <Standing key={e.id} tone={e.overdue ? "stop" : "yours"} title={e.name}>
                {e.reservation?.mine
                  ? `Held for you. Collect it by ${formatClock(e.reservation.until)}.`
                  : `You have it.${e.dueAt ? ` ${formatDue(e.dueAt)}.` : ""}`}
              </Standing>
            ))}
            {standing?.blocked && (
              <Standing tone="stop" title="You can’t reserve or borrow right now">
                {standing.message}
              </Standing>
            )}
            {closed && (
              <Standing tone="closed" title="The SAC is closed">
                You can reserve between {formatHour(SAC_OPEN_HOUR)} and {formatHour(SAC_CLOSE_HOUR)}.
              </Standing>
            )}
          </div>
        )}
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        {dashboard.error ? (
          <ErrorState title="Couldn’t load your dashboard" error={dashboard.error} onRetry={() => dashboard.refetch()} />
        ) : (
          <div className="grid grid-cols-1 gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="min-w-0 space-y-16">
              <section aria-labelledby="equipment-heading">
                <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <h2 id="equipment-heading" className="type-heading text-3xl">
                    Equipment
                  </h2>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <SearchInput
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search equipment"
                      aria-label="Search equipment"
                      className="sm:w-52"
                    />
                    <Segmented
                      label="Show"
                      value={filter}
                      onChange={setFilter}
                      options={[
                        { value: "all", label: data ? `All (${equipment.length})` : "All" },
                        { value: "available", label: data ? `Free only (${availableCount})` : "Free only" },
                      ]}
                    />
                  </div>
                </div>

                {dashboard.isLoading ? (
                  <div className="flex flex-wrap gap-x-7 gap-y-9" aria-busy="true" aria-label="Loading equipment">
                    {[4, 2, 2, 3, 2, 2, 2, 2].map((pieces, i) => (
                      <Skeleton key={i} className="h-[10.4rem] max-w-full" style={{ width: `${pieces * 7.25 - 0.5}rem` }} />
                    ))}
                  </div>
                ) : equipment.length === 0 ? (
                  <EmptyState title="No equipment yet">The SAC desk adds equipment as it arrives. Check back soon.</EmptyState>
                ) : visibleEquipment.length > 0 ? (
                  <EquipmentRack
                    items={visibleEquipment}
                    onReserve={(id) => reserve.mutate(id)}
                    onCancel={(id) => cancel.mutate(id)}
                    pendingId={pendingId}
                    holdingSomething={holdingSomething}
                    blockedReason={standing?.blocked ? standing.message : closed ? "The SAC is closed" : null}
                  />
                ) : search ? (
                  <EmptyState
                    title={`No equipment matches “${query.trim()}”`}
                    action={
                      <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    title="Nothing is free right now"
                    action={
                      <Button variant="outline" size="sm" onClick={() => setFilter("all")}>
                        Show all equipment
                      </Button>
                    }
                  >
                    <Link to="/student/busy-times" className="text-link">
                      Busy times
                    </Link>{" "}
                    shows when items usually come back.
                  </EmptyState>
                )}

                <p className="mt-8 max-w-[70ch] text-sm text-muted-foreground">
                  Reserve a free item to hold it for {RESERVATION_MINUTES} minutes, then collect it from the SAC desk. You can hold one item at a
                  time, and the same item again after an hour if you didn’t collect it.
                </p>
              </section>

              <section aria-labelledby="players-heading">
                <div className="mb-4 flex items-baseline justify-between gap-4">
                  <h2 id="players-heading" className="type-heading text-2xl">
                    Find someone to play with
                  </h2>
                  <TextLink to="/student/players">All players</TextLink>
                </div>
                {players.isLoading ? (
                  <ListSkeleton rows={3} />
                ) : (players.data ?? []).length === 0 ? (
                  <p className="text-muted-foreground">
                    No other players yet. Add your games on your{" "}
                    <Link to="/student/profile" className="text-link">
                      profile
                    </Link>{" "}
                    so people can find you.
                  </p>
                ) : (
                  <ul className="divide-y divide-border border-y border-border">
                    {(players.data ?? []).map((player) => {
                      const games = player.games.map((g) => g.game.name);
                      const sending = sendMessage.isPending && sendMessage.variables?.receiverId === player.id;
                      return (
                        <li key={player.id} className="flex items-center gap-4 py-3">
                          <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-baseline sm:gap-4">
                            <p className="truncate font-semibold">{player.fullname}</p>
                            <p className={cn("truncate text-sm text-muted-foreground", games.length > 0 && "sentence")}>
                              {games.length > 0 ? games.join(", ") : "No games added yet"}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={sending}
                            onClick={() =>
                              sendMessage.mutate({
                                receiverId: player.id,
                                content: games[0] ? `Hey! Would you like to play ${games[0]} sometime?` : "Hey! Would you like to play sometime?",
                              })
                            }
                          >
                            {sending ? "Sending…" : "Ask to play"}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <aside className="space-y-12" aria-label="Your SAC">
              <section aria-labelledby="bookings-heading">
                <div className="mb-4 flex items-baseline justify-between gap-4">
                  <h2 id="bookings-heading" className="type-heading text-2xl">
                    Your rooms
                  </h2>
                  <TextLink to="/student/rooms">Book a room</TextLink>
                </div>
                {me.isLoading ? (
                  <Skeleton className="h-16 w-full" />
                ) : bookings.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No upcoming bookings.</p>
                ) : (
                  <ul className="space-y-3">
                    {bookings.map((b) => (
                      <li key={b.id} className="rounded-lg bg-line px-4 py-3 text-line-foreground">
                        <p className="font-semibold leading-snug">{b.room.name}</p>
                        <p className="tabular text-sm">
                          {formatDayClock(b.startsAt)} to {formatClock(b.endsAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-labelledby="announcements-heading">
                <div className="mb-4 flex items-baseline justify-between gap-4">
                  <h2 id="announcements-heading" className="type-heading text-2xl">
                    Announcements
                  </h2>
                  <TextLink to="/announcements">All</TextLink>
                </div>
                {dashboard.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : announcements.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No announcements right now.</p>
                ) : (
                  <ul className="divide-y divide-border border-t border-border">
                    {announcements.map((ann) => (
                      <li key={ann.id} className="py-4">
                        <p className="break-words font-semibold leading-snug">{ann.heading}</p>
                        <p className="mt-1 line-clamp-6 break-words text-sm text-muted-foreground">{ann.content}</p>
                        {ann.footer && <p className="mt-1 break-words text-sm text-muted-foreground">{ann.footer}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-labelledby="tickets-heading">
                <div className="mb-4 flex items-baseline justify-between gap-4">
                  <h2 id="tickets-heading" className="type-heading text-2xl">
                    Tickets
                  </h2>
                </div>
                {dashboard.isLoading ? (
                  <Skeleton className="h-16 w-full" />
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {openTickets === 0 ? "You have no open tickets." : `You have ${openTickets} open ${openTickets === 1 ? "ticket" : "tickets"}.`}
                    </p>
                    <Button asChild variant="outline" size="sm" className="mt-3">
                      <Link to="/student/tickets">{openTickets > 0 ? "See your tickets" : "Report broken equipment"}</Link>
                    </Button>
                  </>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
};

export default StudentDashboard;
