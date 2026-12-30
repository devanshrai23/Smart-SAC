import { useState, type FormEvent } from "react";
import { formatDayClock } from "@/lib/format";
import type { Ticket, TicketEvent } from "@/lib/types";
import { TicketStatusLabel } from "@/components/StatusTag";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const describe = (event: TicketEvent, viewer: "student" | "staff") => {
  const who = event.author ? (event.author.kind === "student" && viewer === "student" ? "You" : event.author.name) : "Someone";
  if (event.type === "created") return `${who} opened this ticket`;
  if (event.type === "status_changed") return `${who} marked it`;
  return who;
};

/** The ticket's history, oldest first: opened, status changes and replies */
export const TicketTimeline = ({ ticket, viewer }: { ticket: Ticket; viewer: "student" | "staff" }) => (
  <ol className="divide-y divide-border border-y border-border" aria-label="Ticket history">
    {(ticket.events ?? []).map((event) => {
      const fromDesk = event.author?.kind === "staff";
      const text = event.type === "created" ? ticket.content : event.body;
      return (
        <li key={event.id} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
          <time dateTime={event.createdAt} className="tabular text-sm text-muted-foreground sm:pt-0.5">
            {formatDayClock(event.createdAt)}
          </time>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">{describe(event, viewer)}</span>
              {fromDesk && event.type === "comment" && <span className="text-muted-foreground">(SAC desk)</span>}
              {event.type === "status_changed" && <TicketStatusLabel status={event.toStatus ?? "open"} />}
            </p>
            {text && (
              <p
                className={cn(
                  "mt-1.5 max-w-[65ch] whitespace-pre-wrap break-words",
                  fromDesk && event.type !== "created" && "w-fit rounded-lg bg-court px-4 py-2.5 text-court-foreground"
                )}
              >
                {text}
              </p>
            )}
          </div>
        </li>
      );
    })}
  </ol>
);

/** A reply box under the timeline. Hidden once the ticket is closed. */
export const TicketReplyForm = ({
  onSubmit,
  pending,
  placeholder,
}: {
  onSubmit: (body: string) => Promise<unknown> | void;
  pending: boolean;
  placeholder: string;
}) => {
  const [body, setBody] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    try {
      await onSubmit(body.trim());
      setBody("");
    } catch {
      // The error toast explains it; keep the text so nothing is lost
    }
  };
  return (
    <form onSubmit={submit} className="max-w-[65ch] space-y-2">
      <label htmlFor="ticket-reply" className="text-sm font-semibold">
        Reply
      </label>
      <Textarea id="ticket-reply" value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder={placeholder} maxLength={2000} />
      <Button type="submit" disabled={pending || !body.trim()}>
        {pending ? "Sending…" : "Send reply"}
      </Button>
    </form>
  );
};
