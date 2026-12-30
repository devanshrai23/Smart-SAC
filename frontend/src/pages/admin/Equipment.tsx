import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatDue } from "@/lib/format";
import type { EquipmentStatus, StaffEquipmentItem } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EquipmentStatusLabel } from "@/components/StatusTag";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

interface GameWithItems {
  id: string;
  name: string;
  equipments: { id: string; name: string; status: EquipmentStatus }[];
}

const Confirm = ({
  trigger,
  title,
  description,
  action,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
}) => (
  <AlertDialog>
    <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle className="sentence">{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={onConfirm}>
          {action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const AddItemForm = ({ gameId, gameName }: { gameId: string; gameName: string }) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api.post("/admin/add-equipment", { gameId, name: name.trim() }),
    onSuccess: () => {
      toast.success(`Added ${name.trim()}`);
      setName("");
      setError(null);
      queryClient.invalidateQueries({ queryKey: qk.staffGames });
      queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
    },
    onError: (e) => setError(isApiError(e) ? e.fieldErrors.name ?? e.message : "Couldn’t add it."),
    meta: { silent: true },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Type the item’s name");
    add.mutate();
  };
  const id = `add-item-${gameId}`;
  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-1">
      <label htmlFor={id} className="sr-only">
        New {gameName} item
      </label>
      <div className="flex max-w-md gap-2">
        <Input
          id={id}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={`New ${gameName} item, like “${gameName} 3”`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          maxLength={60}
        />
        <Button type="submit" variant="outline" disabled={add.isPending}>
          {add.isPending ? "Adding…" : "Add item"}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </form>
  );
};

const EquipmentPage = () => {
  const queryClient = useQueryClient();
  const [newGame, setNewGame] = useState("");
  const [gameError, setGameError] = useState<string | null>(null);

  const games = useQuery({ queryKey: qk.staffGames, queryFn: () => api.get<GameWithItems[]>("/admin/get-games") });
  const equipment = useQuery({ queryKey: qk.staffEquipment, queryFn: () => api.get<StaffEquipmentItem[]>("/admin/get-equipment") });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: qk.staffGames });
    queryClient.invalidateQueries({ queryKey: qk.staffEquipment });
    queryClient.invalidateQueries({ queryKey: qk.staffDashboard });
  };

  const addGame = useMutation({
    mutationFn: (name: string) => api.post("/admin/add-game", { name }),
    onSuccess: () => {
      toast.success("Game added");
      setNewGame("");
      setGameError(null);
    },
    onError: (e) => setGameError(isApiError(e) ? e.fieldErrors.name ?? e.message : "Couldn’t add the game."),
    onSettled: refresh,
    meta: { silent: true },
  });
  const removeGame = useMutation({
    mutationFn: (gameId: string) => api.post("/admin/remove-game", { gameId }),
    onSuccess: () => toast.success("Game removed"),
    onSettled: refresh,
  });
  const setStatus = useMutation({
    mutationFn: (body: { equipmentId: string; status: "available" | "broken" }) => api.post("/admin/set-equipment-status", body),
    onSuccess: (_d, body) => toast.success(body.status === "broken" ? "Marked broken" : "Marked fixed"),
    onSettled: refresh,
  });
  const markReturned = useMutation({
    mutationFn: (equipmentId: string) => api.post<{ late: boolean }>("/admin/return-equipment", { equipmentId }),
    onSuccess: (r) => toast.success(r.late ? "Marked returned (late)" : "Marked returned"),
    onSettled: refresh,
  });
  const removeItem = useMutation({
    mutationFn: (equipmentId: string) => api.post("/admin/remove-equipment", { equipmentId }),
    onSuccess: () => toast.success("Item removed"),
    onSettled: refresh,
  });

  const details = new Map((equipment.data ?? []).map((e) => [e.id, e]));
  const gameList = games.data ?? [];
  const inAGame = new Set(gameList.flatMap((g) => g.equipments.map((e) => e.id)));
  const ungrouped = (equipment.data ?? []).filter((e) => !inAGame.has(e.id));
  const busy = (id: string) =>
    (setStatus.isPending && setStatus.variables?.equipmentId === id) ||
    (markReturned.isPending && markReturned.variables === id) ||
    (removeItem.isPending && removeItem.variables === id);

  // A render function (not a nested component) so rows aren't remounted on every render
  const renderItemRow = (id: string, name: string) => {
    const item = details.get(id);
    const status = item?.status ?? "available";
    return (
      <li
        key={id}
        id={`item-${id}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 target:bg-line/20 md:grid-cols-[minmax(0,1fr)_6rem_auto]"
      >
        <div className="min-w-0">
          <p className="break-words font-semibold sentence">{name}</p>
          {item?.status === "in_use" && (
            <p className="text-sm text-muted-foreground">
              {item.holder?.name ?? item.holder?.rollNo}
              {item.dueAt && <span className={cn("tabular", item.overdue && "font-semibold text-destructive")}>, {formatDue(item.dueAt)}</span>}
            </p>
          )}
        </div>
        <EquipmentStatusLabel status={status} reserved={Boolean(item?.reservation)} />
        <div className="col-span-2 -ml-3 flex flex-wrap justify-end gap-1 md:col-span-1 md:ml-0 md:w-[20.5rem]">
          {status === "in_use" && (
            <Button size="sm" variant="outline" disabled={busy(id)} onClick={() => markReturned.mutate(id)}>
              Mark returned
            </Button>
          )}
          {status === "broken" ? (
            <Button size="sm" variant="outline" disabled={busy(id)} onClick={() => setStatus.mutate({ equipmentId: id, status: "available" })}>
              Mark fixed
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="text-muted-foreground"
              disabled={busy(id)}
              onClick={() => setStatus.mutate({ equipmentId: id, status: "broken" })}
            >
              Mark broken
            </Button>
          )}
          <Confirm
            trigger={
              <Button size="sm" variant="ghost" className="text-muted-foreground can:hover:text-destructive" disabled={status === "in_use" || busy(id)} title={status === "in_use" ? "Mark it returned first" : undefined}>
                Remove
              </Button>
            }
            title={`Remove the ${name}?`}
            description="It disappears from the rack and its history is deleted. This can’t be undone."
            action="Remove item"
            onConfirm={() => removeItem.mutate(id)}
          />
        </div>
      </li>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <PageHeader title="Equipment" description="Games, the items for each, and what condition they’re in.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newGame.trim()) return setGameError("Type the game’s name");
            addGame.mutate(newGame.trim());
          }}
        >
          <label htmlFor="new-game" className="text-sm font-semibold">
            Add a game
          </label>
          <div className="mt-2 flex max-w-md gap-2">
            <Input
              id="new-game"
              value={newGame}
              onChange={(e) => setNewGame(e.target.value)}
              placeholder="Table tennis"
              maxLength={40}
              className="text-foreground"
              aria-invalid={gameError ? true : undefined}
              aria-describedby={gameError ? "new-game-error" : undefined}
            />
            <Button type="submit" variant="line" disabled={addGame.isPending}>
              {addGame.isPending ? "Adding…" : "Add game"}
            </Button>
          </div>
          {gameError && (
            <p id="new-game-error" className="mt-2 w-fit rounded-md bg-destructive px-2 py-0.5 text-sm font-semibold text-destructive-foreground" role="alert">
              {gameError}
            </p>
          )}
        </form>
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 focus:outline-none">
        {games.error ? (
          <ErrorState className="mt-10" title="Couldn’t load equipment" error={games.error} onRetry={() => games.refetch()} />
        ) : games.isLoading ? (
          <ListSkeleton rows={6} className="pt-10" />
        ) : gameList.length === 0 && ungrouped.length === 0 ? (
          <EmptyState title="No games yet" className="mt-10">Add a game above, then add its items. Students see them on their dashboard straight away.</EmptyState>
        ) : (
          <div>
            {gameList.map((game) => {
              const out = game.equipments.filter((e) => e.status === "in_use");
              return (
                <section key={game.id} id={`game-${game.id}`} aria-labelledby={`game-${game.id}-heading`} className="part">
                  <div className="flex items-baseline justify-between gap-4 lg:flex-col lg:justify-start lg:gap-2">
                    <h2 id={`game-${game.id}-heading`} className="type-heading text-3xl sentence">
                      {game.name} <span className="tabular text-muted-foreground">{game.equipments.length}</span>
                    </h2>
                    <Confirm
                      trigger={
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-muted-foreground can:hover:text-destructive"
                          disabled={out.length > 0}
                          title={out.length > 0 ? "Take back the items that are out first" : undefined}
                        >
                          Remove game
                        </Button>
                      }
                      title={`Remove ${game.name}?`}
                      description={`Its ${game.equipments.length} ${game.equipments.length === 1 ? "item is" : "items are"} deleted too, and students who listed it lose it from their profile. This can’t be undone.`}
                      action="Remove game"
                      onConfirm={() => removeGame.mutate(game.id)}
                    />
                  </div>
                  <div className="min-w-0">
                    {game.equipments.length === 0 ? (
                      <p className="text-muted-foreground">No items yet.</p>
                    ) : (
                      <ul className="divide-y divide-border border-b border-border lg:-mt-2">
                        {game.equipments.map((e) => renderItemRow(e.id, e.name))}
                      </ul>
                    )}
                    <AddItemForm gameId={game.id} gameName={game.name} />
                  </div>
                </section>
              );
            })}

            {ungrouped.length > 0 && (
              <section aria-labelledby="other-heading" className="part">
                <h2 id="other-heading" className="type-heading text-3xl">
                  Not in a game
                </h2>
                <ul className="min-w-0 divide-y divide-border border-b border-border lg:-mt-2">
                  {ungrouped.map((e) => renderItemRow(e.id, e.name))}
                </ul>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
};

export default EquipmentPage;
