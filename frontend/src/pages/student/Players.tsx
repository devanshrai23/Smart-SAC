import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { SearchInput } from "@/components/ui/search-input";
import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, LoadMore } from "@/components/states";
import { api } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { useDebounced } from "@/lib/useDebounced";
import { usePagedList } from "@/lib/usePagedList";
import type { Game, Player } from "@/lib/types";
import { cn } from "@/lib/utils";

type ApiPlayer = Player;

const FindPlayers = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGame, setSelectedGame] = useState<string | null>(null);

  const search = useDebounced(searchQuery.trim());
  const list = usePagedList<Player>(qk.players, "/users/get-all-players", { q: search, game: selectedGame ?? undefined });
  const { isLoading, error, refetch } = list;
  const players = list.data?.pages.flat() ?? [];
  const games = useQuery({ queryKey: qk.games, queryFn: () => api.get<Game[]>("/users/get-games") });

  const sendMessageMutation = useMutation({
    mutationFn: (variables: { receiverId: string; content: string }) => api.post("/users/send-message", variables),
    onSuccess: () => {
      toast.success("Request sent", { description: "It’s in your chat with them." });
    },
  });

  const askToPlay = (player: ApiPlayer) => {
    // Ask about the game being filtered on, otherwise their first game
    const game = selectedGame ?? player.games[0]?.game.name;
    sendMessageMutation.mutate({
      receiverId: player.id,
      content: game ? `Hey! Would you like to play ${game} sometime?` : "Hey! Would you like to play sometime?",
    });
  };

  const allGames = (games.data ?? []).map((g) => g.name);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <PageHeader
        title="Find players"
        description="Students who’ve added their games. Ratings are out of 5 and set by each player."
        actions={
          <SearchInput
            placeholder="Search by name"
            aria-label="Search players by name"
            className="w-full md:w-72"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        }
      >
        <Segmented
          label="Filter by game"
          tone="band"
          value={selectedGame}
          onChange={setSelectedGame}
          options={[
            { value: null, label: "All games" },
            ...allGames.map((game) => ({ value: game, label: <span className="block truncate sentence">{game}</span> })),
          ]}
        />
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-6 focus:outline-none">
        {error ? (
          <ErrorState className="mt-4" title="Couldn’t load players" onRetry={() => refetch()} />
        ) : isLoading ? (
          <div className="grid gap-x-14 gap-y-3 pt-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading players">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : players.length === 0 ? (
          !search && !selectedGame ? (
            <EmptyState className="mt-4" title="No other players yet">
              Add your games on your{" "}
              <Link to="/student/profile" className="text-link">
                profile
              </Link>{" "}
              so people can find you.
            </EmptyState>
          ) : (
            <EmptyState
              className="mt-4"
              title="No players match that search."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedGame(null);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )
        ) : (
          <>
            <ul className="grid gap-x-14 lg:grid-cols-2">
              {players.map((player) => {
                const sending =
                  sendMessageMutation.isPending && sendMessageMutation.variables?.receiverId === player.id;
                return (
                  <li key={player.id} className="flex items-center justify-between gap-4 border-b border-border py-4">
                    <div className="min-w-0">
                      <p className="break-words text-lg font-semibold leading-snug">{player.fullname}</p>
                      {player.games.length > 0 ? (
                        <ul className="mt-1.5 flex flex-wrap gap-1.5 text-sm">
                          {player.games.map((g) => (
                            <li
                              key={g.game.id}
                              className={cn(
                                "flex items-baseline gap-1.5 rounded-md px-2 py-0.5",
                                g.game.name === selectedGame ? "bg-primary text-primary-foreground" : "bg-muted"
                              )}
                            >
                              <span className="sentence">{g.game.name}</span>
                              <span className="tabular font-semibold">{g.rating.toFixed(1)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">No games added yet</p>
                      )}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-fit shrink-0"
                      disabled={sending}
                      onClick={() => askToPlay(player)}
                    >
                      {sending ? "Sending…" : "Ask to play"}
                    </Button>
                  </li>
                );
              })}
            </ul>
            <LoadMore list={list} />
          </>
        )}
      </main>
    </div>
  );
};

export default FindPlayers;
