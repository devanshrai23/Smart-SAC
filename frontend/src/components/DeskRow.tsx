import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const tones = {
  out: "bg-court text-court-foreground",
  held: "bg-line text-line-foreground",
  late: "bg-destructive text-destructive-foreground",
};

interface DeskRowProps {
  tone: keyof typeof tones;
  /** What the time means: "Due", "Overdue by", "Held until" */
  word: string;
  /** The time itself, set large: "6:30 PM", "45 min" */
  time: string;
  name: string;
  /** Who has it, and anything the desk needs to reach them */
  children: ReactNode;
  actions: ReactNode;
}

/** Something waiting on the desk, cut like a tag from the rack: the time on the stub, then the item, the student and what to do */
export const DeskRow = ({ tone, word, time, name, children, actions }: DeskRowProps) => (
  <li className="grid grid-cols-[7.5rem_minmax(0,1fr)] overflow-hidden rounded-lg bg-card shadow-sm sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]">
    <p className={cn("tabular row-span-2 flex flex-col justify-center gap-1 px-3 py-3 sm:row-span-1", tones[tone])}>
      <span className="text-[0.8125rem] font-semibold leading-none">{word}</span> <span className="type-display text-2xl leading-none">{time}</span>
    </p>
    <div className="min-w-0 self-center px-4 py-3">
      <p className="break-words text-lg font-semibold leading-snug sentence">{name}</p>
      <div className="break-words text-sm text-muted-foreground">{children}</div>
    </div>
    <div className="col-start-2 flex items-center gap-1 px-4 pb-3 sm:col-start-auto sm:py-3 sm:pl-0">{actions}</div>
  </li>
);
