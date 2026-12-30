import type { ReactNode } from "react";
import { TicketStatusLabel } from "@/components/StatusTag";
import { timeAgo } from "@/lib/format";
import type { Ticket } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TicketRowProps {
  ticket: Ticket;
  detail?: ReactNode;
  selected: boolean;
  /** One line per ticket, while no ticket is open beside the list */
  wide: boolean;
  onOpen: () => void;
}

/** A ticket in a list, for students and for the desk */
export const TicketRow = ({ ticket, detail, selected, wide, onOpen }: TicketRowProps) => (
  <li>
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "w-full px-3 py-3.5 text-left transition-colors focus-visible:outline-offset-[-2px]",
        selected ? "bg-card" : "hover:bg-accent active:bg-muted",
        wide && "md:grid md:grid-cols-[7rem_minmax(0,1fr)_auto] md:items-center md:gap-4"
      )}
    >
      <span className={cn("mb-2 block", wide && "md:mb-0")}>
        <TicketStatusLabel status={ticket.status} />
      </span>
      <span className="block min-w-0">
        <span className="block break-words font-semibold leading-snug">{ticket.heading}</span>
        {detail && <span className="block break-words text-sm text-muted-foreground">{detail}</span>}
      </span>
      <span className={cn("tabular mt-1 block text-sm text-muted-foreground", wide && "md:mt-0 md:text-right")}>
        {ticket.replies ? `${ticket.replies} ${ticket.replies === 1 ? "reply" : "replies"}, ` : ""}
        {timeAgo(ticket.updatedAt)}
      </span>
    </button>
  </li>
);
