import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatClock, formatDue, formatMinutes } from "@/lib/format";
import { LEND_PRESETS } from "@/lib/policy";
import type { StaffEquipmentItem, StudentSummary } from "@/lib/types";
import { DueBack } from "@/components/DueBack";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface Props {
  /** A free item with a student's hold on it; null closes the dialog */
  item: StaffEquipmentItem | null;
  onClose: () => void;
}

/**
 * The student who reserved an item is at the desk: check their ID against the name and roll number,
 * pick how long, and lend it. Everyone's rack and desk update straight away.
 */
export const LendHoldDialog = ({ item, onClose }: Props) => {
  const queryClient = useQueryClient();
  const [duration, setDuration] = useState(60);
  const [override, setOverride] = useState(false);
  const rollNo = item?.reservation?.rollNo ?? "";

  useEffect(() => {
    if (item) {
      setDuration(60);
      setOverride(false);
    }
  }, [item]);

  const summary = useQuery({
    queryKey: qk.studentSummary(rollNo),
    queryFn: () => api.get<StudentSummary>(`/admin/get-student/${encodeURIComponent(rollNo)}`),
    enabled: Boolean(item && rollNo),
  });

  const lend = useMutation({
    mutationFn: () =>
      api.post<{ loan: { dueAt: string }; overrodeBlock: boolean }>("/admin/lend-equipment", {
        equipmentId: item!.id,
        rollNo,
        durationMinutes: duration,
        overrideBlock: override,
      }),
    onSuccess: (result) => {
      toast.success(`Lent the ${item!.name} to ${item!.reservation?.name ?? rollNo}`, {
        description: `Due back at ${formatClock(result.loan.dueAt)}${result.overrodeBlock ? ". Block override recorded." : "."}`,
      });
      onClose();
    },
    onError: (error) => {
      // A block is shown in the dialog with the override option, so no toast for that one
      if (!(isApiError(error) && error.code === "BORROWING_BLOCKED")) toast.error(error instanceof Error ? error.message : "Couldn’t lend it. Try again.");
      queryClient.invalidateQueries({ queryKey: qk.studentSummary(rollNo) });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
      queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
      queryClient.invalidateQueries({ queryKey: qk.studentSummaryAll });
    },
    meta: { silent: true },
  });

  const blocked = Boolean(summary.data?.standing.blocked);

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        {item?.reservation && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (blocked && !override) return;
              lend.mutate();
            }}
            className="space-y-5"
          >
            <DialogHeader>
              <DialogTitle className="sentence">Lend the {item.name}</DialogTitle>
              <DialogDescription>Check their ID card matches before handing it over.</DialogDescription>
            </DialogHeader>

            <div className={cn("space-y-1 rounded-lg p-4", blocked ? "bg-destructive text-destructive-foreground" : "bg-muted")}>
              <p className="break-words text-lg font-semibold leading-snug">
                {item.reservation.name} <span className="tabular">({item.reservation.rollNo})</span>
              </p>
              <p className="text-sm">Held until {formatClock(item.reservation.until)}</p>
              {summary.isLoading ? (
                <Skeleton className="h-4 w-2/3" />
              ) : summary.data ? (
                <>
                  {blocked ? (
                    <p className="text-sm">
                      <span className="font-semibold">Borrowing blocked.</span> {summary.data.standing.message}
                    </p>
                  ) : (
                    <p className="text-sm">
                      {summary.data.standing.lateReturns === 0
                        ? "No late returns"
                        : `${summary.data.standing.lateReturns} late ${summary.data.standing.lateReturns === 1 ? "return" : "returns"}`}{" "}
                      in the last {summary.data.standing.windowDays} days.
                    </p>
                  )}
                  {summary.data.activeLoans.length > 0 && (
                    <ul className="text-sm">
                      {summary.data.activeLoans.map((l) => (
                        <li key={l.id} className="flex justify-between gap-3">
                          <span className="min-w-0 break-words">Has the {l.equipment.name}</span>
                          <span className={cn("tabular shrink-0", l.overdue && "font-semibold", l.overdue && !blocked && "text-destructive")}>{formatDue(l.dueAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
            </div>

            <div>
              <p id="hold-duration" className="mb-2 text-sm font-semibold leading-none">
                For how long
              </p>
              <Segmented labelledBy="hold-duration" value={duration} onChange={setDuration} options={LEND_PRESETS.map((minutes) => ({ value: minutes as number, label: formatMinutes(minutes) }))} />
              <p className="mt-2 text-sm text-muted-foreground">
                <DueBack minutes={duration} />
              </p>
            </div>

            {blocked && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={override} onCheckedChange={(v) => setOverride(v === true)} className="mt-0.5" />
                <span>Lend anyway. The override is recorded against your name.</span>
              </label>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={lend.isPending || (blocked && !override)} autoFocus>
                {lend.isPending ? "Lending…" : "Lend it"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
