import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { toast } from "sonner";
import { ScanLine } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatClock, formatDue, formatMinutes } from "@/lib/format";
import { LEND_PRESETS } from "@/lib/policy";
import { lendSchema, rollNo as rollRule, validate, type FieldErrors } from "@/lib/schemas";
import type { StaffEquipmentItem, StudentSummary } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { ScanIdDialog } from "@/components/ScanIdDialog";
import { DeskRow } from "@/components/DeskRow";
import { HoldQueue } from "@/components/HoldQueue";
import { DueBack } from "@/components/DueBack";
import { Field, fieldProps } from "@/components/Field";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

/** "Due" and "6:30 PM", or "Overdue by" and "25 min", for the two lines on a stub */
const dueParts = ({ dueAt }: StaffEquipmentItem) => {
  if (!dueAt) return ["Out", "No time"];
  const text = formatDue(dueAt);
  const word = text.startsWith("Overdue by") ? "Overdue by" : "Due";
  return [word, text.slice(word.length + 1)];
};

/** What the desk knows about a roll number before lending */
const StudentPanel = ({ summary, onLendHeld }: { summary: StudentSummary; onLendHeld: (equipmentId: string) => void }) => {
  const { student, standing } = summary;
  const quiet = !standing.blocked && "text-muted-foreground";
  return (
    <div className={cn("space-y-3 rounded-lg p-4", standing.blocked ? "bg-destructive text-destructive-foreground" : "bg-card shadow-sm")} aria-live="polite">
      <div>
        <p className="text-lg font-semibold leading-snug">{student ? student.fullname : summary.rollNo}</p>
        <p className={cn("text-sm", quiet)}>
          {student ? (
            <>
              {student.roll_no}
              {student.phone_number && (
                <>
                  {", "}
                  <a href={`tel:${student.phone_number}`} className="hit tabular underline underline-offset-4">
                    {student.phone_number}
                  </a>
                </>
              )}
            </>
          ) : (
            "No Smart SAC account for this roll number. You can still lend; they just won’t get reminders."
          )}
        </p>
      </div>

      {standing.blocked ? (
        <p className="text-sm">
          <span className="font-semibold">Borrowing blocked.</span> {standing.message}
        </p>
      ) : (
        <p className={cn("text-sm", quiet)}>
          {standing.lateReturns === 0 ? "No late returns" : `${standing.lateReturns} late ${standing.lateReturns === 1 ? "return" : "returns"}`} in the last{" "}
          {standing.windowDays} days.
        </p>
      )}

      {summary.activeLoans.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Has out now</p>
          <ul className={cn(quiet)}>
            {summary.activeLoans.map((l) => (
              <li key={l.id} className="flex justify-between gap-3">
                <span className="block min-w-0 break-words sentence">{l.equipment.name}</span>
                <span className={cn("tabular shrink-0", l.overdue && "font-semibold", l.overdue && !standing.blocked && "text-destructive")}>{formatDue(l.dueAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.reservation && (
        <div className="flex items-center justify-between gap-3 rounded-md bg-line px-3 py-2 text-line-foreground">
          <p className="min-w-0 break-words text-sm">
            Holding the <span className="font-semibold">{summary.reservation.equipmentName}</span> until {formatClock(summary.reservation.until)}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => onLendHeld(summary.reservation!.equipmentId)}>
            Choose it
          </Button>
        </div>
      )}
    </div>
  );
};

const LendPage = () => {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const rollInput = useRef<HTMLInputElement>(null);
  const itemSearch = useRef<HTMLInputElement>(null);
  const lendButton = useRef<HTMLButtonElement>(null);

  const [roll, setRoll] = useState(params.get("roll") ?? "");
  const [lookupRoll, setLookupRoll] = useState<string | null>(null);
  const [equipmentId, setEquipmentId] = useState(params.get("equipment") ?? "");
  const [itemQuery, setItemQuery] = useState("");
  const [duration, setDuration] = useState<number>(60);
  const [override, setOverride] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [scanOpen, setScanOpen] = useState(false);

  const equipment = useQuery({ queryKey: qk.staffEquipment, queryFn: () => api.get<StaffEquipmentItem[]>("/admin/get-equipment") });
  const summary = useQuery({
    queryKey: qk.studentSummary(lookupRoll ?? ""),
    queryFn: () => api.get<StudentSummary>(`/admin/get-student/${encodeURIComponent(lookupRoll!)}`),
    enabled: Boolean(lookupRoll),
  });

  const lookUp = useCallback((value: string) => {
    const result = validate(rollRule, value);
    if (result.data) {
      setLookupRoll(result.data);
      setRoll(result.data);
      setOverride(false);
      setErrors((e) => ({ ...e, rollNo: "" }));
      return true;
    }
    setErrors((e) => ({ ...e, rollNo: result.errors?.[""] ?? "Enter a roll number" }));
    return false;
  }, []);

  // Arriving from the command palette with ?roll= looks the student up straight away
  useEffect(() => {
    const fromUrl = params.get("roll");
    if (fromUrl) lookUp(fromUrl);
    // Only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keys 1-4 pick a duration when you're not typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const index = Number(e.key) - 1;
      if (index >= 0 && index < LEND_PRESETS.length) setDuration(LEND_PRESETS[index]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = useMemo(() => equipment.data ?? [], [equipment.data]);
  const lendable = useMemo(() => {
    const heldForThisStudent = summary.data?.reservation?.equipmentId;
    return items.filter((i) => i.status === "available" && (!i.reservation || i.id === heldForThisStudent || i.reservation.rollNo === lookupRoll));
  }, [items, summary.data, lookupRoll]);
  const visibleItems = lendable.filter((i) => !itemQuery.trim() || i.name.toLowerCase().includes(itemQuery.trim().toLowerCase()));
  const holds = items.filter((i) => i.reservation);
  const out = items.filter((i) => i.status === "in_use").sort((a, b) => (a.dueAt ?? "").localeCompare(b.dueAt ?? ""));
  const chosen = items.find((i) => i.id === equipmentId);
  const blocked = Boolean(summary.data?.standing.blocked);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
    queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
    queryClient.invalidateQueries({ queryKey: qk.studentSummaryAll });
  };

  const resetForm = () => {
    setRoll("");
    setLookupRoll(null);
    setEquipmentId("");
    setItemQuery("");
    setOverride(false);
    setErrors({});
    if (params.toString()) setParams({}, { replace: true });
    rollInput.current?.focus();
  };

  const lend = useMutation({
    mutationFn: (body: { equipmentId: string; rollNo: string; durationMinutes: number; overrideBlock: boolean }) =>
      api.post<{ loan: { dueAt: string }; student: { fullname: string } | null; overrodeBlock: boolean }>("/admin/lend-equipment", body),
    onSuccess: (result, body) => {
      const name = chosen?.name ?? "item";
      toast.success(`Lent the ${name} to ${result.student?.fullname ?? body.rollNo}`, {
        description: `Due back at ${formatClock(result.loan.dueAt)}${result.overrodeBlock ? ". Block override recorded." : "."}`,
      });
      resetForm();
    },
    onError: (error) => {
      if (isApiError(error) && error.code === "BORROWING_BLOCKED") queryClient.invalidateQueries({ queryKey: qk.studentSummaryAll });
    },
    onSettled: refresh,
  });

  const markReturned = useMutation({
    mutationFn: (id: string) => api.post<{ late: boolean }>("/admin/return-equipment", { equipmentId: id }),
    onSuccess: (result) => toast.success(result.late ? "Marked returned (late)" : "Marked returned"),
    onSettled: refresh,
  });

  /** Moves on to the Lend button, so 1-4 pick the duration and Enter lends instead of going to the item search */
  const chooseItem = (id: string) => {
    // The list grows back to full height first, so focusing scrolls the button to where it ends up
    flushSync(() => {
      setEquipmentId(id);
      setItemQuery("");
      setErrors((e) => ({ ...e, equipmentId: "" }));
    });
    lendButton.current?.focus();
  };

  /** After the roll number. An item that is already chosen skips the search, where Enter would replace it. */
  const focusNext = useCallback(() => (equipmentId ? lendButton : itemSearch).current?.focus(), [equipmentId]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (lend.isPending) return;
    const result = validate(lendSchema, { rollNo: roll, equipmentId, durationMinutes: duration });
    setErrors(result.errors ?? {});
    if (!result.data) {
      if (result.errors?.rollNo) rollInput.current?.focus();
      else if (result.errors?.equipmentId) itemSearch.current?.focus();
      return;
    }
    if (blocked && !override) {
      setErrors({ override: "This student is blocked. Tick “Lend anyway” to override." });
      return;
    }
    lend.mutate({ ...result.data, overrideBlock: blocked && override });
  };

  const handleScanned = useCallback(
    (value: string) => {
      setRoll(value);
      lookUp(value);
      setTimeout(focusNext, 0);
    },
    [lookUp, focusNext]
  );

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <PageHeader title="Lend & return" />

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        <div className="grid grid-cols-1 gap-x-14 gap-y-14 lg:grid-cols-[26rem_minmax(0,1fr)]">
          <section aria-labelledby="lend-heading">
            <h2 id="lend-heading" className="type-heading mb-1 text-3xl">
              Lend equipment
            </h2>
            <p className="mb-6 text-muted-foreground">Scan or type the roll number, pick the item, press Enter.</p>

            <form onSubmit={submit} className="space-y-6" noValidate>
              <Field id="rollNo" label="Student roll number" error={errors.rollNo}>
                <div className="flex gap-2">
                  <Input
                    ref={rollInput}
                    {...fieldProps("rollNo", errors.rollNo)}
                    value={roll}
                    onChange={(e) => {
                      setRoll(e.target.value);
                      if (lookupRoll) setLookupRoll(null);
                    }}
                    onKeyDown={(e) => {
                      // Barcode scanners type the number and press Enter: look the student up, then move on
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (lookUp(roll)) focusNext();
                      }
                    }}
                    onBlur={() => roll.trim() && !lookupRoll && lookUp(roll)}
                    placeholder="IIT2023042"
                    autoComplete="off"
                    autoFocus
                    className="tabular uppercase placeholder:normal-case"
                  />
                  <Button type="button" variant="outline" onClick={() => setScanOpen(true)} aria-label="Scan student ID with the camera">
                    <ScanLine />
                    <span className="hidden sm:inline">Scan ID</span>
                  </Button>
                </div>
              </Field>

              {lookupRoll &&
                (summary.isLoading ? (
                  <ListSkeleton rows={1} rowClassName="h-24" />
                ) : summary.data ? (
                  <StudentPanel summary={summary.data} onLendHeld={chooseItem} />
                ) : null)}

              <div className="space-y-2">
                <label htmlFor="item-search" className="text-sm font-semibold leading-none">
                  Item
                </label>
                <CommandPrimitive shouldFilter={false} loop className="overflow-hidden rounded-lg border border-input bg-card" label="Choose an item">
                  <CommandPrimitive.Input
                    ref={itemSearch}
                    id="item-search"
                    value={itemQuery}
                    onValueChange={setItemQuery}
                    placeholder={chosen ? `Chosen: ${chosen.name}` : "Type to filter free items"}
                    className="flex h-11 w-full border-b border-border bg-transparent px-3 outline-none placeholder:text-muted-foreground focus-visible:outline focus-visible:-outline-offset-2"
                    aria-invalid={errors.equipmentId ? true : undefined}
                    aria-describedby={errors.equipmentId ? "equipmentId-error" : undefined}
                  />
                  <CommandPrimitive.List className="max-h-60 overflow-y-auto p-1">
                    {equipment.isLoading ? (
                      <p className="px-2 py-3 text-sm text-muted-foreground">Loading…</p>
                    ) : !equipment.data ? (
                      <p className="px-2 py-3 text-sm text-muted-foreground">Couldn’t load the items.</p>
                    ) : visibleItems.length === 0 ? (
                      <p className="px-2 py-3 text-sm text-muted-foreground">{lendable.length === 0 ? "Nothing is free right now." : "No free item matches that."}</p>
                    ) : (
                      visibleItems.map((item) => (
                        <CommandPrimitive.Item
                          key={item.id}
                          value={item.id}
                          onSelect={() => chooseItem(item.id)}
                          className={cn(
                            "flex cursor-pointer items-center justify-between gap-3 rounded-sm px-2 py-2 outline-none data-[selected=true]:bg-accent",
                            equipmentId === item.id && "font-semibold"
                          )}
                        >
                          <span className="block min-w-0 break-words sentence">{item.name}</span>
                          {equipmentId === item.id ? <span className="shrink-0 text-sm text-primary">Chosen</span> : item.reservation ? <span className="shrink-0 rounded-md bg-line px-2 text-sm font-semibold text-line-foreground">Their hold</span> : null}
                        </CommandPrimitive.Item>
                      ))
                    )}
                  </CommandPrimitive.List>
                </CommandPrimitive>
                {errors.equipmentId && (
                  <p id="equipmentId-error" className="text-sm text-destructive" role="alert">
                    {errors.equipmentId}
                  </p>
                )}
              </div>

              <div>
                <p id="lend-duration" className="mb-2 text-sm font-semibold leading-none">
                  For how long
                </p>
                <Segmented
                  labelledBy="lend-duration"
                  value={duration}
                  onChange={setDuration}
                  options={LEND_PRESETS.map((minutes, i) => ({
                    value: minutes as number,
                    label: (
                      <>
                        {formatMinutes(minutes)} <span className="sr-only">(key {i + 1})</span>
                      </>
                    ),
                  }))}
                />
                <p className="mt-2 text-sm text-muted-foreground">
                  <DueBack minutes={duration} />. Keys 1 to {LEND_PRESETS.length} pick a duration.
                </p>
              </div>

              {blocked && (
                <div className="space-y-1">
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox checked={override} onCheckedChange={(v) => setOverride(v === true)} className="mt-0.5" aria-describedby={errors.override ? "override-error" : undefined} />
                    <span>Lend anyway. The override is recorded against your name.</span>
                  </label>
                  {errors.override && (
                    <p id="override-error" className="text-sm text-destructive" role="alert">
                      {errors.override}
                    </p>
                  )}
                </div>
              )}

              <Button
                ref={lendButton}
                id="lend-submit"
                type="submit"
                size="lg"
                className="w-full"
                // Not `disabled`, which would drop the focus: after an error, Enter tries again
                aria-disabled={lend.isPending}
                // The Enter that picked the item may still be held down when focus lands here
                onKeyDown={(e) => e.repeat && e.preventDefault()}
              >
                <span className="truncate">{lend.isPending ? "Lending…" : chosen ? `Lend the ${chosen.name}` : "Lend equipment"}</span>
              </Button>
            </form>
          </section>

          <div className="min-w-0 space-y-12">
            {equipment.error && !equipment.data && (
              <ErrorState title="Couldn’t load the equipment" error={equipment.error} onRetry={() => equipment.refetch()} />
            )}

            <section aria-labelledby="held-heading">
              <h2 id="held-heading" className="type-heading mb-1 text-3xl">
                Waiting to collect {equipment.data && <span className="tabular text-muted-foreground">{holds.length}</span>}
              </h2>
              <p className="mb-4 text-muted-foreground">Students who reserved online. Check their ID, then lend it.</p>
              {equipment.isLoading ? (
                <ListSkeleton rows={2} rowClassName="h-[4.75rem]" />
              ) : !equipment.data ? (
                <p className="text-muted-foreground">Not loaded yet.</p>
              ) : (
                <HoldQueue items={items} empty="No holds right now." />
              )}
            </section>

            <section aria-labelledby="out-heading">
              <h2 id="out-heading" className="type-heading mb-4 text-3xl">
                Out now {equipment.data && <span className="tabular text-muted-foreground">{out.length}</span>}
              </h2>
              {equipment.isLoading ? (
                <ListSkeleton rows={4} rowClassName="h-[4.75rem]" />
              ) : !equipment.data ? (
                <p className="text-muted-foreground">Not loaded yet.</p>
              ) : out.length === 0 ? (
                <EmptyState title="Everything is back at the desk" />
              ) : (
                <ul className="space-y-2">
                  {out.map((item) => {
                    const [word, time] = dueParts(item);
                    return (
                      <DeskRow
                        key={item.id}
                        tone={item.overdue ? "late" : "out"}
                        word={word}
                        time={time}
                        name={item.name}
                        actions={
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => markReturned.mutate(item.id)}
                            disabled={markReturned.isPending && markReturned.variables === item.id}
                          >
                            Mark returned
                          </Button>
                        }
                      >
                        {item.holder?.name ? `${item.holder.name} (${item.holder.rollNo})` : item.holder?.rollNo}
                      </DeskRow>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>

      <ScanIdDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onRollNo={handleScanned}
      />
    </div>
  );
};

export default LendPage;
