import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { EquipmentStatusLabel } from "@/components/StatusTag";
import { formatClock, formatDue, STATUS_WORD } from "@/lib/format";
import type { EquipmentItem, StaffEquipmentItem, StudentEquipmentItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const DueText = ({ item, className }: { item: EquipmentItem; className?: string }) =>
  item.dueAt ? (
    <span className={cn("tabular", item.overdue ? "font-semibold text-destructive" : "text-muted-foreground", className)}>{formatDue(item.dueAt)}</span>
  ) : null;

const HolderText = ({ item }: { item: StaffEquipmentItem }) => {
  if (item.status === "in_use" && item.holder) {
    return (
      <span className="flex min-w-0 flex-col break-words">
        <span>
          {item.holder.name ?? item.holder.rollNo ?? "Not recorded"}
          {item.holder.name && item.holder.rollNo && <span className="text-muted-foreground"> ({item.holder.rollNo})</span>}
        </span>
        {item.holder.phone && (
          <a href={`tel:${item.holder.phone}`} className="hit tabular w-fit text-sm text-muted-foreground underline underline-offset-4 hover:text-primary">
            {item.holder.phone}
          </a>
        )}
      </span>
    );
  }
  if (item.reservation) {
    return (
      <span className="flex min-w-0 flex-col break-words">
        <span>Held for {item.reservation.name ?? item.reservation.rollNo}</span>
        <span className="text-sm text-muted-foreground tabular">until {formatClock(item.reservation.until)}</span>
      </span>
    );
  }
  return <span className="sr-only">None</span>;
};

/** The staff view of every item as a table (stacked rows on narrow screens) */
const EquipmentRegister = ({ items }: { items: StaffEquipmentItem[] }) => (
  <>
    <ul className="divide-y divide-border border-y border-border md:hidden">
      {items.map((item) => (
        <li key={item.id} className="py-3">
          <div className="flex items-start justify-between gap-4">
            <span className="min-w-0 break-words font-semibold sentence">{item.name}</span>
            <EquipmentStatusLabel status={item.status} reserved={Boolean(item.reservation)} />
          </div>
          {(item.status === "in_use" || item.reservation) && (
            <div className="mt-1 flex items-start justify-between gap-4 text-sm">
              <HolderText item={item} />
              <DueText item={item} className="shrink-0" />
            </div>
          )}
        </li>
      ))}
    </ul>

    <table className="hidden w-full border-collapse text-left md:table">
      <caption className="sr-only">Equipment, status, who has it and when it’s due</caption>
      <thead>
        <tr className="border-b-2 border-foreground text-sm">
          <th scope="col" className="py-2 pr-4 font-semibold">Equipment</th>
          <th scope="col" className="w-28 py-2 pr-4 font-semibold">Status</th>
          <th scope="col" className="py-2 pr-4 font-semibold">With</th>
          <th scope="col" className="w-40 py-2 text-right font-semibold">Due</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="border-b border-border align-baseline">
            <td className="py-2.5 pr-4 font-semibold">
              <span className="block break-words sentence">{item.name}</span>
            </td>
            <td className="py-2.5 pr-4">
              <EquipmentStatusLabel status={item.status} reserved={Boolean(item.reservation)} />
            </td>
            <td className="py-2.5 pr-4">
              <HolderText item={item} />
            </td>
            <td className="py-2.5 text-right">
              <DueText item={item} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </>
);

export default EquipmentRegister;

/** One sentence describing a tag, read by screen readers in place of the visual layout */
const describeTag = (item: StudentEquipmentItem, hold: StudentEquipmentItem["reservation"]) => {
  if (hold?.mine) return `${item.name}: held for you until ${formatClock(hold.until)}.`;
  if (hold) return `${item.name}: reserved until ${formatClock(hold.until)}.`;
  if (item.status === "available") return `${item.name}: free.`;
  if (item.status === "broken") return `${item.name}: broken.`;
  return `${item.name}: ${item.borrowedByMe ? "you have it" : "out"}. ${item.dueAt ? formatDue(item.dueAt) : ""}`;
};

/** "badminton racket 2" is number 2 on the badminton racket rail. An item with no number has a rail of its own. */
const railOf = (name: string) => {
  const [, kind, number] = /^(.*\S)\s+(\d+)$/.exec(name) ?? [null, name, null];
  return { kind, number };
};

interface RackProps {
  items: StudentEquipmentItem[];
  onReserve?: (id: string) => void;
  onCancel?: (id: string) => void;
  /** Item whose reserve/cancel request is in flight */
  pendingId?: string | null;
  /** Whether this student already holds something (only one hold at a time) */
  holdingSomething?: boolean;
  /** Borrowing is blocked: Reserve buttons are disabled with this reason */
  blockedReason?: string | null;
}

/** A rail is as wide as its tags, up to four on a phone and seven on a wide screen, and never wider than the page. A single piece gets a tag two wide. */
const railWidth = (pieces: number) => {
  const width = (most: number, tag: number) => {
    const tags = Math.min(Math.max(pieces, 2), most);
    return `${tags * tag + (tags - 1) * 0.5}rem`;
  };
  return { "--phone": width(4, 5.125), "--wide": width(7, 6.75) } as CSSProperties;
};

/**
 * The desk's rack: one rail for each kind of item, with a numbered tag for each piece. Free tags are chalk,
 * tags that are out are court green with the time they're due, your own are court-line yellow, and broken
 * ones are taped off with a dashed clay edge.
 */
export const EquipmentRack = ({ items, ...props }: RackProps) => {
  const rails = new Map<string, StudentEquipmentItem[]>();
  for (const item of items) {
    const { kind } = railOf(item.name);
    rails.set(kind, [...(rails.get(kind) ?? []), item]);
  }
  return (
    <div className="flex flex-wrap items-end gap-x-3.5 gap-y-8 sm:gap-x-7 sm:gap-y-9">
      {[...rails].map(([kind, pieces]) => {
        const free = pieces.filter((p) => p.status === "available" && !p.reservation).length;
        return (
          <section key={kind} aria-label={kind} className="w-[var(--phone)] max-w-full sm:w-[var(--wide)]" style={railWidth(pieces.length)}>
            <div className="flex flex-col pb-2 sm:flex-row sm:items-baseline sm:gap-2">
              <h3 className="font-semibold leading-tight sentence">{kind}</h3>
              {pieces.length > 1 && (
                <span className="tabular whitespace-nowrap text-sm text-muted-foreground">
                  {free} of {pieces.length} free
                </span>
              )}
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2 border-t-2 border-foreground sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]">
              {pieces.map((item) => (
                <RackTag key={item.id} item={item} {...props} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

const RackTag = ({ item, onReserve, onCancel, pendingId, holdingSomething, blockedReason }: Omit<RackProps, "items"> & { item: StudentEquipmentItem }) => {
  const hold = item.status === "available" ? item.reservation : null;
  const free = item.status === "available" && !hold;
  const mine = Boolean(hold?.mine) || item.borrowedByMe;
  const pending = pendingId === item.id;
  const reserveDisabledReason = blockedReason ?? (holdingSomething ? "You can hold one item at a time" : null);
  const { number } = railOf(item.name);
  const state = hold?.mine
    ? "Held for you"
    : hold
      ? "Reserved"
      : item.borrowedByMe
        ? "You have it"
        : STATUS_WORD[item.status];

  return (
    <li
      aria-label={describeTag(item, hold)}
      className={cn(
        "flex min-h-[8.25rem] min-w-0 flex-col rounded-b-lg p-2 text-[0.8125rem] leading-snug only:col-span-2 sm:p-2.5",
        free && "bg-card shadow-sm",
        mine && "bg-line text-line-foreground",
        hold && !mine && "bg-muted text-muted-foreground",
        item.status === "in_use" && !mine && "bg-court text-court-foreground",
        item.status === "broken" && "border-2 border-t-0 border-dashed border-destructive text-destructive"
      )}
    >
      <span className="flex flex-col gap-x-2 gap-y-1.5 sm:flex-row sm:items-start sm:justify-between" aria-hidden>
        {number && <span className="type-display tabular text-[2.5rem] leading-[0.82] sm:text-[2.75rem]">{number}</span>}
        <span className="text-balance font-semibold sm:text-right">{state}</span>
      </span>

      <span className="mt-auto pt-2">
        {free && onReserve && (
          <Button
            size="sm"
            variant="outline"
            className="w-full px-0"
            disabled={pending || Boolean(reserveDisabledReason)}
            title={reserveDisabledReason ?? undefined}
            onClick={() => onReserve(item.id)}
            aria-label={`Reserve ${item.name}`}
          >
            {pending ? "Reserving…" : "Reserve"}
          </Button>
        )}

        {hold && (
          <span className="tabular block text-balance" aria-hidden>
            {hold.mine ? "Collect by" : "Until"} {formatClock(hold.until)}
          </span>
        )}
        {hold?.mine && onCancel && (
          <Button
            size="sm"
            variant="link"
            className="mt-1 h-7 px-0 text-line-foreground underline"
            disabled={pending}
            onClick={() => onCancel(item.id)}
            aria-label={`Cancel reservation for ${item.name}`}
          >
            {pending ? "Cancelling…" : "Cancel"}
          </Button>
        )}

        {item.status === "in_use" && item.dueAt && (
          <span className={cn("tabular block text-balance", item.overdue && "font-semibold", item.overdue && !mine && "text-court-line")} aria-hidden>
            {formatDue(item.dueAt)}
          </span>
        )}
      </span>
    </li>
  );
};
