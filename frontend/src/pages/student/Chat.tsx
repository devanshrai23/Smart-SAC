import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadMore } from "@/components/states";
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
import { Send, Plus, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { focusManager, useQuery, useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { api, qs } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { qk } from "@/lib/queryKeys";
import { useDebounced } from "@/lib/useDebounced";
import { usePagedList } from "@/lib/usePagedList";
import type { ChatMessage, ChatMessagePage, Conversation, Player } from "@/lib/types";
import { formatDistanceToNow } from "date-fns";

type ApiConversation = Conversation;
type MessagePages = InfiniteData<ChatMessagePage, string | undefined>;

const PersonRow = ({
  name,
  detail,
  meta,
  unread = 0,
  selected,
  onSelect,
}: {
  name: string;
  detail: ReactNode;
  meta?: string;
  unread?: number;
  selected: boolean;
  onSelect: () => void;
}) => (
  <li>
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "w-full px-4 py-3 text-left transition-colors focus-visible:outline-offset-[-2px]",
        selected ? "bg-court text-court-foreground focus-visible:outline-line" : "hover:bg-accent active:bg-muted"
      )}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={cn("truncate", unread > 0 ? "font-bold" : "font-semibold")}>{name}</span>
        {meta && <span className={cn("shrink-0 text-xs", selected ? "text-court-muted" : "text-muted-foreground")}>{meta}</span>}
      </span>
      <span className="mt-0.5 flex items-center justify-between gap-3">
        <span className={cn("block truncate text-sm sentence", selected ? "text-court-muted" : unread > 0 ? "text-foreground" : "text-muted-foreground")}>{detail}</span>
        {unread > 0 && (
          <span className="tabular grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-line px-1.5 text-xs font-bold text-line-foreground">
            {unread}
            <span className="sr-only"> unread</span>
          </span>
        )}
      </span>
    </button>
  </li>
);

const ListNote = ({ children }: { children: ReactNode }) => (
  <p className="px-4 pt-4 pb-1 text-sm text-muted-foreground">{children}</p>
);

const Chat = () => {
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewChat, setShowNewChat] = useState(false);
  // Someone picked from the student list, who may not have a chat yet
  const [picked, setPicked] = useState<Player | null>(null);
  // Phones show either the list or the open thread, so a chat is selected only while it's on screen
  const threadOpen = !!selectedChatId;
  const tabVisible = useSyncExternalStore(focusManager.subscribe, () => focusManager.isFocused());
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const messagesEndRef = useRef<HTMLLIElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  // Distance from the bottom of the thread before older messages load, so the view doesn't jump
  const keepScroll = useRef<number | null>(null);

  const { data: conversations, isLoading: isLoadingConversations } = useQuery({
    queryKey: qk.conversations,
    queryFn: () => api.get<ApiConversation[]>("/users/get-conversations"),
  });

  const playerSearch = useDebounced(searchQuery.trim());
  const players = usePagedList<Player>(qk.players, "/users/get-all-players", { q: playerSearch }, showNewChat);
  const playerList = players.data?.pages.flat() ?? [];

  // Loads only while the student can see it, not in a hidden tab, because what's shown is then marked read.
  // The latest messages load first; pages go newest first and each older page starts before the oldest shown.
  const thread = useInfiniteQuery({
    queryKey: qk.messages(selectedChatId ?? ""),
    queryFn: ({ pageParam }) => api.get<ChatMessagePage>(`/users/get-messages/${selectedChatId}${qs({ before: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? page.messages[0]?.id : undefined),
    enabled: threadOpen && tabVisible,
  });
  const isLoadingMessages = thread.isLoading;
  const messages = useMemo(() => thread.data?.pages.slice().reverse().flatMap((page) => page.messages), [thread.data]);

  // The server pushes a live update that refreshes the badges
  const { mutate: markRead } = useMutation({
    mutationFn: (otherUserId: string) => api.post(`/users/mark-messages-read/${otherUserId}`),
    meta: { silent: true },
  });
  const lastUnreadId = messages?.filter((m) => m.sender !== user?.id && m.status !== "read").pop()?.id;
  const threadShown = threadOpen && tabVisible && !thread.isFetching;
  useEffect(() => {
    if (threadShown && selectedChatId && lastUnreadId) markRead(selectedChatId);
  }, [threadShown, selectedChatId, lastUnreadId, markRead]);

  const setBlocked = useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) => api.post(`/users/${blocked ? "block" : "unblock"}-student/${id}`),
    onSuccess: (_data, { id, blocked }) => {
      setPicked((p) => (p?.id === id ? { ...p, blockedByMe: blocked } : p));
      queryClient.invalidateQueries({ queryKey: qk.players });
      return queryClient.invalidateQueries({ queryKey: qk.conversations });
    },
  });

  // The message appears in the thread at once, marked as sending, and is swapped for the saved one
  const sendMessageMutation = useMutation({
    mutationFn: (variables: { receiverId: string; content: string }) => api.post<ChatMessage>("/users/send-message", variables),
    onMutate: async (variables) => {
      const key = qk.messages(variables.receiverId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<MessagePages>(key);
      const optimistic: ChatMessage = {
        id: `pending-${Date.now()}`,
        sender: user?.id ?? "",
        content: variables.content,
        createdAt: new Date().toISOString(),
        status: "sent",
        pending: true,
      };
      // The newest page is first
      queryClient.setQueryData<MessagePages>(
        key,
        previous
          ? { ...previous, pages: [{ ...previous.pages[0], messages: [...previous.pages[0].messages, optimistic] }, ...previous.pages.slice(1)] }
          : { pages: [{ messages: [optimistic], hasMore: false }], pageParams: [undefined] }
      );
      setMessage("");
      setShowNewChat(false);
      return { previous, key, content: variables.content };
    },
    onError: (_error, _variables, context) => {
      if (context) {
        queryClient.setQueryData(context.key, context.previous);
        setMessage(context.content);
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: qk.messages(variables.receiverId) });
      queryClient.invalidateQueries({ queryKey: qk.conversations });
    },
  });

  const handleSend = () => {
    if (message.trim() && selectedChatId) {
      sendMessageMutation.mutate({ receiverId: selectedChatId, content: message.trim() });
    }
  };

  // Follow new messages, but not when older ones load above
  const lastMessageId = messages?.[messages.length - 1]?.id;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lastMessageId]);

  const loadEarlier = () => {
    const el = threadRef.current;
    if (el) keepScroll.current = el.scrollHeight - el.scrollTop;
    thread.fetchNextPage();
  };
  const pageCount = thread.data?.pages.length ?? 0;
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && keepScroll.current !== null) {
      el.scrollTop = el.scrollHeight - keepScroll.current;
      keepScroll.current = null;
    }
  }, [pageCount]);

  const selectedChat = conversations?.find((c) => c.otherUser.id === selectedChatId);

  const selectedPlayer = picked?.id === selectedChatId ? picked : undefined;

  // Beside the list there's room for a chat, so open the latest one. On a phone it would cover the list.
  const besideList = window.matchMedia("(min-width: 1024px)").matches;
  if (besideList && !selectedChatId && !showNewChat && conversations && conversations.length > 0) {
    setSelectedChatId(conversations[0].otherUser.id);
  }

  // Filter based on search
  const filteredConversations = conversations?.filter((c) =>
    c.otherUser.fullname.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const openChatWith = (player: Player) => {
    setPicked(player);
    setSelectedChatId(player.id);
    setShowNewChat(false);
  };

  // Determine the name/sport for chat header
  const chatHeaderName = selectedChat?.otherUser.fullname || selectedPlayer?.fullname || "";
  const chatHeaderSport = selectedChat?.otherUser.sport || 
    (selectedPlayer?.games?.map(g => g.game.name).join(", ") || "");

  const firstName = chatHeaderName.split(" ")[0];
  const blockedByMe = selectedChat?.blockedByMe ?? selectedPlayer?.blockedByMe ?? false;

  const timeAgo = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true });

  const hasThread = !!selectedChatId && !!(selectedChat || selectedPlayer);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <PageHeader title="Chat" compact />

      <main id="main" tabIndex={-1} className="shell py-4 focus:outline-none sm:py-6">

        <div className="grid h-[calc(100dvh-10.75rem)] min-h-[26rem] grid-cols-1 overflow-hidden rounded-lg bg-card shadow-sm sm:h-[calc(100dvh-11.75rem)] lg:grid-cols-[22rem_minmax(0,1fr)]">
          {/* Conversation list */}
          <section
            aria-label={showNewChat ? "Start a conversation" : "Conversations"}
            className={cn("flex flex-col min-h-0 lg:border-r border-border", threadOpen && "hidden lg:flex")}
          >
            <div className="flex items-center gap-2 p-3 border-b border-border">
              {showNewChat && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  onClick={() => setShowNewChat(false)}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft />
                </Button>
              )}
              <SearchInput
                placeholder={showNewChat ? "Search students" : "Search chats"}
                aria-label={showNewChat ? "Search students" : "Search chats"}
                className="flex-1"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {!showNewChat && (
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  onClick={() => {
                    setShowNewChat(true);
                    setSearchQuery("");
                  }}
                  aria-label="New conversation"
                  title="New conversation"
                >
                  <Plus />
                </Button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {showNewChat ? (
                <>
                  <ListNote>Pick someone to message.</ListNote>
                  {players.isLoading ? (
                    <div className="p-4 space-y-3">
                      <Skeleton className="h-10 w-full" />
                      <Skeleton className="h-10 w-full" />
                    </div>
                  ) : playerList.length === 0 ? (
                    <p className="px-4 py-2 text-sm text-muted-foreground">
                      {searchQuery ? "No one matches that name." : "No other students yet."}
                    </p>
                  ) : (
                    <>
                      <ul>
                        {playerList.map((player) => (
                          <PersonRow
                            key={player.id}
                            selected={selectedChatId === player.id}
                            name={player.fullname}
                            detail={player.games?.map((g) => g.game.name).join(", ") || "No games added"}
                            onSelect={() => openChatWith(player)}
                          />
                        ))}
                      </ul>
                      <LoadMore list={players} />
                    </>
                  )}
                </>
              ) : isLoadingConversations ? (
                <div className="p-4 space-y-3" aria-label="Loading chats">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : !filteredConversations || filteredConversations.length === 0 ? (
                <div className="p-6">
                  <p className="text-sm text-muted-foreground">
                    {searchQuery ? "No chats match that name." : "No chats yet. Message someone to plan a game."}
                  </p>
                  {!searchQuery && (
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => setShowNewChat(true)}>
                      Start a chat
                    </Button>
                  )}
                </div>
              ) : (
                <ul>
                  {filteredConversations.map((conv) => (
                    <PersonRow
                      key={conv.otherUser.id}
                      selected={selectedChatId === conv.otherUser.id}
                      name={conv.otherUser.fullname}
                      meta={timeAgo(conv.lastMessageCreatedAt)}
                      unread={conv.unreadCount}
                      detail={
                        <>
                          {conv.lastMessageSender === user?.id ? "You: " : ""}
                          {conv.lastMessage}
                        </>
                      }
                      onSelect={() => setSelectedChatId(conv.otherUser.id)}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Open thread */}
          <section
            aria-label={hasThread ? `Chat with ${chatHeaderName}` : "No chat open"}
            className={cn("flex flex-col min-h-0", !threadOpen && "hidden lg:flex")}
          >
            {hasThread ? (
              <>
                <div className="flex items-center gap-2 px-3 py-3 border-b border-border min-h-[4.0625rem] lg:px-4">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="lg:hidden shrink-0"
                    onClick={() => setSelectedChatId(null)}
                    aria-label="Back to chats"
                  >
                    <ArrowLeft />
                  </Button>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-semibold leading-tight">{chatHeaderName}</h2>
                    {chatHeaderSport && (
                      <p className="truncate text-sm text-muted-foreground sentence">{chatHeaderSport}</p>
                    )}
                  </div>
                  {!blockedByMe && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground can:hover:text-destructive" disabled={setBlocked.isPending}>
                          Block
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Block {chatHeaderName}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Neither of you can message the other until you unblock them, and they won’t see you under Find players.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            className={buttonVariants({ variant: "destructive" })}
                            onClick={() => setBlocked.mutate({ id: selectedChatId, blocked: true })}
                          >
                            Block {firstName}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>

                <div ref={threadRef} className="flex-1 overflow-y-auto px-4 py-4 bg-background" aria-live="polite">
                  {isLoadingMessages ? (
                    <div className="space-y-3">
                      <Skeleton className="h-10 w-1/2" />
                      <Skeleton className="h-10 w-1/3 ml-auto" />
                    </div>
                  ) : !messages || messages.length === 0 ? (
                    <p className="h-full grid place-items-center text-sm text-muted-foreground text-center">
                      No messages yet. Say hi and suggest a time to play.
                    </p>
                  ) : (
                    <ol className="flex flex-col gap-2">
                      {thread.hasNextPage && (
                        <li className="self-center">
                          <Button variant="ghost" size="sm" onClick={loadEarlier} disabled={thread.isFetchingNextPage}>
                            {thread.isFetchingNextPage ? "Loading…" : "Load earlier messages"}
                          </Button>
                        </li>
                      )}
                      {messages.map((msg, index) => {
                        const isSent = String(msg.sender) === String(user?.id);
                        const lastSent = isSent && !messages.slice(index + 1).some((m) => m.sender === msg.sender);
                        return (
                          <li key={msg.id} className={cn("flex flex-col max-w-[80%] sm:max-w-[65%]", isSent ? "self-end items-end" : "self-start items-start")}>
                            <p
                              className={cn(
                                "max-w-full whitespace-pre-line break-words rounded-lg px-3.5 py-2 leading-snug",
                                isSent ? "bg-primary text-primary-foreground" : "bg-card shadow-sm",
                                msg.pending && "opacity-60"
                              )}
                            >
                              {msg.content}
                            </p>
                            <span className="mt-1 text-xs text-muted-foreground">
                              {msg.pending ? (
                                "Sending…"
                              ) : (
                                <>
                                  <time dateTime={msg.createdAt}>{timeAgo(msg.createdAt)}</time>
                                  {lastSent && msg.status === "read" && <span>, read</span>}
                                </>
                              )}
                            </span>
                          </li>
                        );
                      })}
                      <li ref={messagesEndRef} aria-hidden />
                    </ol>
                  )}
                </div>

                {blockedByMe ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-t border-border">
                    <p className="text-sm text-muted-foreground">You blocked {firstName}. Unblock them to send messages.</p>
                    <Button variant="outline" size="sm" disabled={setBlocked.isPending} onClick={() => setBlocked.mutate({ id: selectedChatId, blocked: false })}>
                      Unblock
                    </Button>
                  </div>
                ) : (
                  <form
                    className="flex items-center gap-2 p-3 border-t border-border"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSend();
                    }}
                  >
                    <Input
                      type="text"
                      placeholder={`Message ${firstName}`}
                      aria-label="Message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      className="flex-1"
                      maxLength={2000}
                    />
                    <Button type="submit" disabled={!message.trim()}>
                      <Send />
                      <span className="sr-only sm:not-sr-only">Send</span>
                    </Button>
                  </form>
                )}
              </>
            ) : (
              <div className="flex-1 grid place-items-center p-6 text-center">
                <div>
                  <p className="text-muted-foreground">Pick a chat, or start one with someone you’d like to play with.</p>
                  <Button variant="outline" className="mt-4" onClick={() => setShowNewChat(true)}>
                    Start a chat
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};

export default Chat;
