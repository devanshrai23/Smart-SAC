import { formatClock } from "@/lib/format";
import { closesAt, untilClosing } from "@/lib/time";

/** "Due back at 6:30 PM" for a loan of `minutes` made now */
export const DueBack = ({ minutes }: { minutes: number }) => {
  const dueAt = untilClosing(minutes);
  return (
    <>
      Due back at <span className="text-foreground tabular">{formatClock(dueAt)}</span>
      {dueAt.getTime() === closesAt()?.getTime() && ", when the SAC closes"}
    </>
  );
};
