import type { ReactNode } from "react";
import { STATUS_WORD, TICKET_STATUS_LABEL } from "@/lib/format";
import type { EquipmentStatus, TicketStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const tones = {
  /** On the rack, nothing to do */
  free: "border border-input bg-card text-foreground",
  /** With someone, or being worked on */
  out: "bg-court text-court-foreground",
  /** Held, yours, or waiting for someone */
  held: "bg-line text-line-foreground",
  /** Taped off */
  broken: "border border-dashed border-destructive text-destructive",
  /** Past its time */
  late: "bg-destructive text-destructive-foreground",
  /** Over and done with */
  quiet: "bg-muted text-muted-foreground",
};

/** A state as a word on a tag. The word says it; the fill only makes it quick to find. */
export const StatusTag = ({ tone, children, className }: { tone: keyof typeof tones; children: ReactNode; className?: string }) => (
  <span className={cn("inline-flex h-6 w-fit shrink-0 items-center whitespace-nowrap rounded-md px-2 text-[0.8125rem] font-semibold leading-none", tones[tone], className)}>
    {children}
  </span>
);

const equipmentTone = { available: "free", in_use: "out", broken: "broken" } as const;
const ticketTone = { open: "held", in_process: "out", closed: "quiet" } as const;

/** "Free", "Out" or "Broken"; "Reserved" when a free item is held */
export const EquipmentStatusLabel = ({ status, reserved = false }: { status: EquipmentStatus; reserved?: boolean }) => (
  <StatusTag tone={reserved ? "held" : equipmentTone[status]}>{reserved ? "Reserved" : STATUS_WORD[status]}</StatusTag>
);

export const TicketStatusLabel = ({ status }: { status: TicketStatus }) => <StatusTag tone={ticketTone[status]}>{TICKET_STATUS_LABEL[status]}</StatusTag>;
