import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qs } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { dateKey as toDateKey, formatClock, formatDay, formatDayClock, formatHour, localHour } from "@/lib/format";
import { upcomingDateKeys, parseDateKey, zonedTimeToDate } from "@/lib/time";
import { bookableHours, buildSlots, type Slot } from "@/lib/rooms";
import { ROOM_MAX_UPCOMING_BOOKINGS } from "@/lib/policy";
import type { Room, RoomBookingSummary, RoomsDay } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Field, fieldProps } from "@/components/Field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

const DAYS_SHOWN = 8;

const dayLabel = (key: string, index: number) => {
  if (index === 0) return "Today";
  if (index === 1) return "Tomorrow";
  return formatDay(zonedTimeToDate({ ...parseDateKey(key), hour: 12 }));
};

interface Pick {
  room: Room;
  slots: Slot[];
  index: number;
}

/** Free is chalk, taken is court green, yours is court-line yellow, and hours that are over or closed recede */
const slotClass: Record<Slot["state"], string> = {
  free: "border border-input bg-card",
  mine: "bg-line text-line-foreground",
  taken: "bg-court text-court-foreground",
  past: "bg-muted text-muted-foreground",
  closed: "border border-dashed border-input text-muted-foreground",
};

const slotLabel: Record<Slot["state"], string> = { free: "free", mine: "booked by you", taken: "booked", past: "over", closed: "closed" };
const slotWord: Record<Slot["state"], string> = { free: "", mine: "Yours", taken: "Booked", past: "Over", closed: "Closed" };

/** Neighbouring hours that say the same thing are one block: a two-hour booking, or a morning that's over. Each free hour is its own button. */
const blocksOf = (slots: Slot[]) => {
  const blocks: { slot: Slot; index: number; span: number }[] = [];
  slots.forEach((slot, index) => {
    const last = blocks[blocks.length - 1];
    if (last && slot.state !== "free" && slot.state === last.slot.state && slot.booking?.id === last.slot.booking?.id) last.span += 1;
    else blocks.push({ slot, index, span: 1 });
  });
  return blocks;
};

const RoomsPage = () => {
  const queryClient = useQueryClient();
  const days = useMemo(() => upcomingDateKeys(DAYS_SHOWN), []);
  const [date, setDate] = useState(days[0]);
  const [pick, setPick] = useState<Pick | null>(null);
  const [hours, setHours] = useState(1);
  const [purpose, setPurpose] = useState("");

  const roomsQuery = useQuery({
    queryKey: [...qk.rooms, date],
    queryFn: () => api.get<RoomsDay>(`/users/get-rooms${qs({ date })}`),
  });
  const mine = useQuery({ queryKey: qk.myRoomBookings, queryFn: () => api.get<RoomBookingSummary[]>("/users/get-my-room-bookings") });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: qk.rooms });
    queryClient.invalidateQueries({ queryKey: qk.myRoomBookings });
    queryClient.invalidateQueries({ queryKey: qk.me });
  };

  const book = useMutation({
    mutationFn: (body: { roomId: string; startsAt: string; hours: number; purpose?: string }) => api.post("/users/book-room", body),
    onSuccess: () => {
      toast.success("Room booked", { description: "You’ll get a reminder 15 minutes before it starts." });
      setPick(null);
    },
    onSettled: refresh,
  });

  const cancel = useMutation({
    mutationFn: (bookingId: string) => api.post(`/users/cancel-room-booking/${bookingId}`),
    onSuccess: () => toast.success("Booking cancelled"),
    onSettled: refresh,
  });

  const data = roomsQuery.data;
  const upcoming = mine.data ?? [];
  const atLimit = upcoming.length >= ROOM_MAX_UPCOMING_BOOKINGS;

  const openPicker = (room: Room, slots: Slot[], index: number) => {
    if (atLimit) {
      toast.error(`You can have ${ROOM_MAX_UPCOMING_BOOKINGS} upcoming bookings at a time. Cancel one first.`);
      return;
    }
    setPick({ room, slots, index });
    setHours(1);
    setPurpose("");
  };

  const hourNow = data && data.date === data.today ? localHour(new Date()) : null;

  // On a narrow screen the day scrolls sideways: start at the hour it is now, next to the room names
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const now = box?.querySelector<HTMLElement>("[aria-current=time]");
    const names = box?.querySelector<HTMLElement>("th");
    if (box) box.scrollLeft = now && names ? now.offsetLeft - names.offsetWidth - 4 : 0;
  }, [data?.date, hourNow]);

  const maxHours = pick && data ? bookableHours(pick.slots, pick.index, data.maxHours) : 1;
  const chosen = pick?.slots[pick.index];

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <PageHeader
        title="Rooms"
        description={`Book a room in whole hours, up to ${data?.maxHours ?? 2} hours at a time and up to a week ahead.`}
      >
        <Segmented
          label="Choose a day"
          tone="band"
          value={date}
          onChange={setDate}
          options={days.map((key, i) => ({ value: key, label: dayLabel(key, i) }))}
        />
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        <section aria-labelledby="mine-heading" className="mb-12">
          <h2 id="mine-heading" className="type-heading mb-4 text-3xl">
            Your bookings
          </h2>
          {mine.isLoading ? (
            <ListSkeleton rows={1} />
          ) : upcoming.length === 0 ? (
            <p className="text-muted-foreground">No upcoming bookings. Pick a free slot below.</p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {upcoming.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-4 rounded-lg bg-line px-5 py-4 text-line-foreground">
                  <div className="min-w-0 break-words">
                    <p className="text-lg font-semibold leading-snug">{b.room.name}</p>
                    <p className="tabular text-sm">
                      {formatDayClock(b.startsAt)} to {formatClock(b.endsAt)}
                      {b.purpose && <span>, {b.purpose}</span>}
                    </p>
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="link" size="sm" className="px-0 text-line-foreground underline" disabled={cancel.isPending && cancel.variables === b.id}>
                        Cancel
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
                        <AlertDialogDescription>
                          {b.room.name}, {formatDayClock(b.startsAt)}. The slot becomes free for others straight away.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Keep it</AlertDialogCancel>
                        <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => cancel.mutate(b.id)}>
                          Cancel booking
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </li>
              ))}
            </ul>
          )}
          {atLimit && (
            <p className="mt-3 text-sm text-muted-foreground">You have {ROOM_MAX_UPCOMING_BOOKINGS} upcoming bookings, the most allowed at once.</p>
          )}
        </section>

        <section aria-labelledby="slots-heading">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2 id="slots-heading" className="type-heading text-3xl">
              {date === days[0] ? "Today" : formatDay(zonedTimeToDate({ ...parseDateKey(date), hour: 12 }))}
            </h2>
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
              {([["free", "Free"], ["taken", "Booked"], ["mine", "Yours"]] as const).map(([state, word]) => (
                <li key={state} className="flex items-center gap-2">
                  <span className={cn("h-4 w-6 rounded-md", slotClass[state])} aria-hidden />
                  {word}
                </li>
              ))}
            </ul>
          </div>

          {roomsQuery.error ? (
            <ErrorState title="Couldn’t load rooms" error={roomsQuery.error} onRetry={() => roomsQuery.refetch()} />
          ) : roomsQuery.isLoading || !data ? (
            <ListSkeleton rows={4} rowClassName="h-16" />
          ) : data.rooms.length === 0 ? (
            <EmptyState title="No rooms to book yet">The SAC office adds bookable rooms. Check back later.</EmptyState>
          ) : (
            <div ref={scroller} className="-mx-4 overflow-x-auto pb-2 sm:-mx-1">
              <table className="w-full min-w-[68rem] table-fixed border-separate border-spacing-x-1 border-spacing-y-1.5 text-sm">
                <caption className="sr-only">Rooms and hourly slots for {date}</caption>
                <colgroup>
                  <col className="w-32 sm:w-44" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 bg-background p-0 pl-4 text-left font-semibold sm:pl-0">
                      Room
                    </th>
                    {Array.from({ length: data.closeHour - data.openHour }, (_, i) => data.openHour + i).map((h) => (
                      <th
                        key={h}
                        scope="col"
                        aria-current={h === hourNow ? "time" : undefined}
                        className={cn("tabular whitespace-nowrap rounded-md py-1 text-[0.8125rem] font-semibold", h === hourNow ? "bg-foreground text-background" : "text-muted-foreground")}
                      >
                        {formatHour(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rooms.map((room) => {
                    const slots = buildSlots(room, data.date, data.openHour, data.closeHour);
                    return (
                      <tr key={room.id}>
                        <th scope="row" className="sticky left-0 z-10 bg-background p-0 pl-4 pr-3 text-left align-middle font-normal sm:pl-0">
                          <span className="block break-words font-semibold leading-snug">{room.name}</span>
                          <span className="block text-[0.8125rem] text-muted-foreground">
                            {room.status === "maintenance" ? "Closed for now" : `Up to ${room.capacity} people`}
                          </span>
                        </th>
                        {blocksOf(slots).map(({ slot, index, span }) => (
                          <td key={slot.hour} colSpan={span} className="p-0">
                            {slot.state === "free" ? (
                              <button
                                type="button"
                                onClick={() => openPicker(room, slots, index)}
                                className={cn(
                                  "group h-14 w-full rounded-lg text-[0.8125rem] font-semibold transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground active:translate-y-px",
                                  slotClass.free
                                )}
                                aria-label={`${room.name}, ${formatHour(slot.hour)}, free. Book`}
                              >
                                <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden>
                                  Book
                                </span>
                              </button>
                            ) : (
                              <div
                                className={cn("flex h-14 w-full items-center overflow-hidden rounded-lg text-[0.8125rem] font-semibold", span > 1 ? "px-3" : "justify-center", slotClass[slot.state])}
                                title={slot.booking?.purpose ?? undefined}
                                aria-label={`${room.name}, ${formatHour(slot.hour)}${span > 1 ? ` to ${formatHour(slot.hour + span)}` : ""}, ${slotLabel[slot.state]}`}
                                role="img"
                              >
                                <span className="truncate">{slotWord[slot.state]}</span>
                              </div>
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data && date === data.today && (
            <p className="mt-3 text-sm text-muted-foreground">Times are SAC time. Slots that have already ended are greyed out.</p>
          )}
        </section>
      </main>

      <Dialog open={Boolean(pick)} onOpenChange={(open) => !open && setPick(null)}>
        <DialogContent className="max-w-md">
          {pick && chosen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                book.mutate({ roomId: pick.room.id, startsAt: chosen.startsAt.toISOString(), hours, purpose: purpose.trim() || undefined });
              }}
              className="space-y-5"
            >
              <DialogHeader>
                <DialogTitle>Book the {pick.room.name}</DialogTitle>
                <DialogDescription>
                  {toDateKey(chosen.startsAt) === toDateKey() ? "Today" : formatDay(chosen.startsAt)}, from {formatClock(chosen.startsAt)} to{" "}
                  {formatClock(new Date(chosen.startsAt.getTime() + hours * 3_600_000))}
                </DialogDescription>
              </DialogHeader>

              <fieldset>
                <legend className="mb-2 text-sm font-semibold">How long</legend>
                <Segmented
                  label="How long"
                  value={hours}
                  onChange={setHours}
                  options={Array.from({ length: data?.maxHours ?? 2 }, (_, i) => i + 1).map((h) => ({
                    value: h,
                    label: `${h} ${h === 1 ? "hour" : "hours"}`,
                    disabled: h > maxHours,
                  }))}
                />
                {maxHours < (data?.maxHours ?? 2) && <p className="mt-2 text-sm text-muted-foreground">The next hour is taken or past closing.</p>}
              </fieldset>

              <Field id="purpose" label="What it’s for (optional)" hint="Only you and SAC staff see this.">
                <Input {...fieldProps("purpose", undefined, true)} value={purpose} maxLength={120} onChange={(e) => setPurpose(e.target.value)} placeholder="Band practice" />
              </Field>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPick(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={book.isPending}>
                  {book.isPending ? "Booking…" : "Book room"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RoomsPage;
