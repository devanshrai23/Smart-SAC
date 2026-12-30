import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatDayClock, formatMinutes, normalizeStatus } from "@/lib/format";
import type { HistoryEntry, StaffDashboard, StaffEquipmentItem } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import EquipmentRegister from "@/components/EquipmentRegister";
import { EquipmentStatusLabel } from "@/components/StatusTag";
import { DeskRow } from "@/components/DeskRow";
import { HoldQueue } from "@/components/HoldQueue";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const SectionHeading = ({ id, children, to, linkText, small }: { id: string; children: string; to?: string; linkText?: string; small?: boolean }) => (
  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
    <h2 id={id} className={cn("type-heading", small ? "text-2xl" : "text-3xl")}>
      {children}
    </h2>
    {to && (
      <Link to={to} className="text-link text-sm">
        {linkText}
      </Link>
    )}
  </div>
);

// Items that need the desk come first: overdue, out, held, broken, then free
const attentionOrder = (item: StaffEquipmentItem) =>
  item.overdue ? 0 : item.status === "in_use" ? 1 : item.reservation ? 2 : item.status === "broken" ? 3 : 4;

const AdminDashboard = () => {
  const queryClient = useQueryClient();
  const dashboard = useQuery({ queryKey: qk.staffDashboard, queryFn: () => api.get<StaffDashboard>("/admin/dashboard") });
  const equipment = useQuery({ queryKey: qk.staffEquipment, queryFn: () => api.get<StaffEquipmentItem[]>("/admin/get-equipment") });
  const history = useQuery({ queryKey: qk.recentHistory, queryFn: () => api.get<HistoryEntry[]>("/admin/get-recent-equipment-history") });

  const markReturned = useMutation({
    mutationFn: (equipmentId: string) => api.post<{ late: boolean }>("/admin/return-equipment", { equipmentId }),
    onSuccess: (result) => toast.success(result.late ? "Marked returned (late)" : "Marked returned"),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
      queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
    },
  });

  const counts = dashboard.data?.counts;
  const overdue = dashboard.data?.overdue ?? [];
  const announcements = dashboard.data?.announcements ?? [];
  const items = [...(equipment.data ?? [])].sort((a, b) => attentionOrder(a) - attentionOrder(b));
  const tally = [
    { label: "Out now", value: counts?.out },
    { label: "Overdue", value: counts?.overdue, to: overdue.length > 0 ? "#overdue" : undefined, alert: (counts?.overdue ?? 0) > 0 },
    { label: "Held", value: counts?.reserved, to: "#holds" },
    { label: "Free", value: counts?.free },
    { label: "Broken", value: counts?.broken, to: "/admin/equipment" },
    { label: "Open tickets", value: counts?.openTickets, to: "/admin/tickets" },
  ];

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <PageHeader
        title="SAC desk"
        description={new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
        actions={
          <Button asChild variant="line">
            <Link to="/admin/lend">Lend equipment</Link>
          </Button>
        }
      >
        <dl className="grid grid-cols-3 gap-1 rounded-lg bg-court-deep p-1 lg:grid-cols-6">
          {tally.map((t) => (
            <div key={t.label} className={cn("relative flex flex-col-reverse justify-end rounded-md px-3 py-3 sm:px-4", t.alert && "bg-destructive text-destructive-foreground")}>
              <dt className="text-sm font-semibold leading-tight">
                {t.to?.startsWith("#") ? (
                  <a href={t.to} className="underline underline-offset-4 after:absolute after:inset-0 focus-visible:outline-line">
                    {t.label}
                  </a>
                ) : t.to ? (
                  <Link to={t.to} className="underline underline-offset-4 after:absolute after:inset-0 focus-visible:outline-line">
                    {t.label}
                  </Link>
                ) : (
                  t.label
                )}
              </dt>
              <dd className="type-display tabular mb-1.5 min-h-[1em] text-5xl sm:text-6xl">{t.value ?? <span className="sr-only">Loading</span>}</dd>
            </div>
          ))}
        </dl>
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        {dashboard.error && <ErrorState title="Couldn’t load the desk" error={dashboard.error} onRetry={() => dashboard.refetch()} className="mb-10" />}

        <div className="mb-16 grid grid-cols-1 gap-x-14 gap-y-12 lg:grid-cols-2">
          <section id="overdue" aria-labelledby="overdue-heading" className="min-w-0">
            <SectionHeading id="overdue-heading">Overdue</SectionHeading>
            {dashboard.isLoading ? (
              <ListSkeleton rows={2} rowClassName="h-[5.5rem]" />
            ) : !dashboard.data ? (
              <p className="text-muted-foreground">Not loaded yet.</p>
            ) : overdue.length === 0 ? (
              <p className="text-muted-foreground">Nothing is overdue.</p>
            ) : (
              <ul className="space-y-2">
                {overdue.map((loan) => (
                  <DeskRow
                    key={loan.loanId}
                    tone="late"
                    word="Overdue by"
                    time={formatMinutes(loan.minutesOverdue)}
                    name={loan.equipmentName}
                    actions={
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={markReturned.isPending && markReturned.variables === loan.equipmentId}
                        onClick={() => markReturned.mutate(loan.equipmentId)}
                      >
                        Mark returned
                      </Button>
                    }
                  >
                    {loan.name ? `${loan.name} (${loan.rollNo})` : loan.rollNo}
                    {loan.phone && (
                      <>
                        {", "}
                        <a href={`tel:${loan.phone}`} className="hit tabular whitespace-nowrap underline underline-offset-4 hover:text-primary">
                          {loan.phone}
                        </a>
                      </>
                    )}
                    <span className="tabular block">Due {formatDayClock(loan.dueAt)}</span>
                  </DeskRow>
                ))}
              </ul>
            )}
          </section>

          <section id="holds" aria-labelledby="holds-heading" className="min-w-0">
            <SectionHeading id="holds-heading">Waiting to collect</SectionHeading>
            {equipment.isLoading ? (
              <ListSkeleton rows={2} rowClassName="h-[4.75rem]" />
            ) : !equipment.data ? (
              <p className="text-muted-foreground">Not loaded yet.</p>
            ) : (
              <HoldQueue items={items} empty="No one is on their way to collect anything." />
            )}
            <p className="mt-3 text-sm text-muted-foreground">Students who reserved online. When they arrive, check their ID and lend it.</p>
          </section>
        </div>

        <div className="grid grid-cols-1 gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-labelledby="equipment-heading" className="min-w-0">
            <SectionHeading id="equipment-heading" to="/admin/equipment" linkText="Manage equipment">
              Equipment
            </SectionHeading>
            {equipment.error ? (
              <ErrorState title="Couldn’t load equipment" error={equipment.error} onRetry={() => equipment.refetch()} />
            ) : equipment.isLoading ? (
              <ListSkeleton rows={6} rowClassName="h-10" />
            ) : items.length === 0 ? (
              <EmptyState
                title="No equipment yet"
                action={
                  <Button asChild size="sm">
                    <Link to="/admin/equipment">Add equipment</Link>
                  </Button>
                }
              >
                Add games and their equipment so students can see what’s free.
              </EmptyState>
            ) : (
              <EquipmentRegister items={items} />
            )}
          </section>

          <aside className="space-y-12" aria-label="Activity">
            <section aria-labelledby="history-heading">
              <SectionHeading small id="history-heading" to="/admin/history" linkText="Full history">
                Recent changes
              </SectionHeading>
              {history.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (history.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing has changed hands yet.</p>
              ) : (
                <ol className="divide-y divide-border border-y border-border">
                  {(history.data ?? []).map((item) => (
                    <li key={item.id} className="py-3 text-sm">
                      <div className="mb-1 flex items-start justify-between gap-3">
                        <span className="block min-w-0 break-words text-base font-semibold leading-snug sentence">{item.equipment?.name}</span>
                        <EquipmentStatusLabel status={normalizeStatus(item.status)} />
                      </div>
                      <p className="text-muted-foreground">
                        {item.student ? `${item.student.name} (${item.student.rollNo}), ` : item.rollNo ? `${item.rollNo}, ` : ""}
                        <time dateTime={item.changedAt} className="tabular">
                          {formatDayClock(item.changedAt)}
                        </time>
                        {item.staff && <span>, by {item.staff}</span>}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section aria-labelledby="announcements-heading">
              <SectionHeading small id="announcements-heading" to="/admin/announcements" linkText="Post or remove">
                Announcements
              </SectionHeading>
              {dashboard.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : announcements.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing posted right now.</p>
              ) : (
                <ul className="divide-y divide-border border-y border-border">
                  {announcements.map((item) => (
                    <li key={item.id} className="py-4">
                      <p className="break-words font-semibold leading-snug">{item.heading}</p>
                      <p className="mt-1 line-clamp-3 break-words text-sm text-muted-foreground">{item.content}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
};

export default AdminDashboard;
