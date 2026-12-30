import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { qk } from "@/lib/queryKeys";
import type { StaffEquipmentItem } from "@/lib/types";
import { DeskRow } from "@/components/DeskRow";
import { LendHoldDialog } from "@/components/LendHoldDialog";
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
import { Button } from "@/components/ui/button";

/** Students who reserved online and are on their way to the desk, soonest to run out first. The desk lends the item or lets the hold go. */
export const HoldQueue = ({ items, empty }: { items: StaffEquipmentItem[]; empty: string }) => {
  const queryClient = useQueryClient();
  const [lending, setLending] = useState<StaffEquipmentItem | null>(null);

  const release = useMutation({
    mutationFn: (equipmentId: string) => api.post("/admin/release-reservation", { equipmentId }),
    onSuccess: () => toast.success("Hold released", { description: "The student has been notified." }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
      queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
      queryClient.invalidateQueries({ queryKey: qk.studentSummaryAll });
    },
  });

  const holds = items.filter((i) => i.reservation).sort((a, b) => (a.reservation!.until < b.reservation!.until ? -1 : 1));
  return (
    <>
      {holds.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {holds.map((item) => (
            <DeskRow
              key={item.id}
              tone="held"
              word="Held until"
              time={formatClock(item.reservation!.until)}
              name={item.name}
              actions={
                <>
                  <Button size="sm" onClick={() => setLending(item)}>
                    Lend
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={release.isPending && release.variables === item.id}>
                        Release
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Release this hold?</AlertDialogTitle>
                        <AlertDialogDescription>
                          The {item.name} becomes free for anyone, and {item.reservation!.name} gets a notification.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Keep the hold</AlertDialogCancel>
                        <AlertDialogAction onClick={() => release.mutate(item.id)}>Release hold</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              }
            >
              {item.reservation!.name} ({item.reservation!.rollNo})
            </DeskRow>
          ))}
        </ul>
      )}
      <LendHoldDialog item={lending} onClose={() => setLending(null)} />
    </>
  );
};
