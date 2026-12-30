import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { goToGoogle } from "@/lib/google";
import { qk } from "@/lib/queryKeys";
import { formatClock, formatDayClock, formatDue } from "@/lib/format";
import { changePasswordSchema, profileSchema, serverFieldErrors, validate, type FieldErrors } from "@/lib/schemas";
import type { CurrentStudent, Game } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { Field, fieldProps } from "@/components/Field";
import GoogleButton from "@/components/GoogleButton";
import { ErrorState, ListSkeleton } from "@/components/states";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface GameRating {
  game: Game;
  rating: number;
}

interface FormState {
  fullname: string;
  phone_number: string;
  games: GameRating[];
  achievements: string[];
}

const fromProfile = (data: CurrentStudent): FormState => ({
  fullname: data.userDetails.fullname,
  phone_number: data.userDetails.phone_number,
  games: data.userDetails.games.map((g) => ({ game: g.game, rating: g.rating })),
  achievements: data.userDetails.achievements,
});

const ChangePassword = () => {
  const empty = { oldPassword: "", newPassword: "", confirmPassword: "" };
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const change = useMutation({
    mutationFn: (body: { oldPassword: string; newPassword: string }) => api.post("/users/change-password", body),
    onSuccess: () => {
      toast.success("Password changed");
      setValues(empty);
    },
    onError: (error) => setErrors(serverFieldErrors(error)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = validate(changePasswordSchema, values);
    setErrors(result.errors ?? {});
    if (result.data) change.mutate({ oldPassword: result.data.oldPassword, newPassword: result.data.newPassword });
  };

  return (
    <form onSubmit={submit} className="space-y-4 max-w-md" noValidate>
      <Field id="oldPassword" label="Current password" error={errors.oldPassword}>
        <Input
          type="password"
          autoComplete="current-password"
          {...fieldProps("oldPassword", errors.oldPassword)}
          value={values.oldPassword}
          onChange={(e) => setValues({ ...values, oldPassword: e.target.value })}
        />
      </Field>
      <Field id="newPassword" label="New password" error={errors.newPassword} hint="8 or more characters with upper and lower case, a number and one of @ $ ! % * ? &">
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldProps("newPassword", errors.newPassword, true)}
          value={values.newPassword}
          onChange={(e) => setValues({ ...values, newPassword: e.target.value })}
        />
      </Field>
      <Field id="confirmPassword" label="New password again" error={errors.confirmPassword}>
        <Input
          type="password"
          autoComplete="new-password"
          {...fieldProps("confirmPassword", errors.confirmPassword)}
          value={values.confirmPassword}
          onChange={(e) => setValues({ ...values, confirmPassword: e.target.value })}
        />
      </Field>
      <Button type="submit" variant="outline" disabled={change.isPending}>
        {change.isPending ? "Changing…" : "Change password"}
      </Button>
    </form>
  );
};

/** Connect a Google account, once and with the password, so it can sign in from then on */
const GoogleSignIn = ({ connected, hasPassword }: { connected: boolean; hasPassword: boolean }) => {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const connect = useMutation({
    mutationFn: () => goToGoogle("/users/start-google-connect", { password }),
    meta: { silent: true },
    onError: (e) => setError(serverFieldErrors(e).password ?? (e instanceof Error ? e.message : "Couldn’t reach Google. Try again.")),
  });
  const disconnect = useMutation({
    mutationFn: () => api.post("/users/disconnect-google"),
    onSuccess: () => {
      toast.success("Google account disconnected");
      return queryClient.invalidateQueries({ queryKey: qk.me });
    },
  });

  if (connected) {
    return (
      <>
        <p className="text-muted-foreground max-w-prose">Your Google account can sign in here. Resetting a forgotten password disconnects it.</p>
        {/* Without a password, Google is the only way in */}
        {hasPassword && (
          <Button variant="outline" className="mt-4" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
            {disconnect.isPending ? "Disconnecting…" : "Disconnect Google"}
          </Button>
        )}
      </>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setError("Enter your password");
    setError(undefined);
    connect.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-4 max-w-md" noValidate>
      <p className="text-muted-foreground">Connect your Gmail account once. After that, it signs you in without the password.</p>
      <Field id="googlePassword" label="Password" error={error}>
        <Input type="password" autoComplete="current-password" {...fieldProps("googlePassword", error)} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <GoogleButton type="submit" disabled={connect.isPending} />
    </form>
  );
};

/** Save everything the SAC keeps about this student as a file */
const DownloadData = () => {
  const download = useMutation({
    mutationFn: () => api.get<unknown>("/users/export-my-data"),
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "smart-sac-my-data.json";
      link.click();
      URL.revokeObjectURL(url);
    },
  });
  return (
    <>
      <p className="text-muted-foreground mb-4 max-w-prose">
        Get a copy of your account, loans, bookings, tickets and messages. Chats, closed tickets and past bookings are deleted after a year, and returned loans after
        two.
      </p>
      <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate()}>
        {download.isPending ? "Preparing…" : "Download my data"}
      </Button>
    </>
  );
};

/** Delete the account after the password is confirmed; the server signs out every device */
const DeleteAccount = ({ hasPassword }: { hasPassword: boolean }) => {
  const { signedOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();

  const remove = useMutation({
    mutationFn: () => api.post("/users/delete-account", { password }),
    onSuccess: () => {
      toast.success("Your account was deleted");
      signedOut();
    },
    onError: (e) => setError(serverFieldErrors(e).password ?? (e instanceof Error ? e.message : "Couldn’t delete your account.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setError("Enter your password");
    setError(undefined);
    remove.mutate();
  };

  return (
    <>
      <p className="text-muted-foreground mb-4 max-w-prose">
        Your messages, tickets, room bookings and notifications are deleted. The desk keeps your loan record under your roll number.
      </p>
      {hasPassword ? (
        <AlertDialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setPassword("");
            setError(undefined);
          }}
        >
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="text-destructive">
              Delete my account
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <form onSubmit={submit} className="space-y-4" noValidate>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                <AlertDialogDescription>This can’t be undone. Enter your password to confirm.</AlertDialogDescription>
              </AlertDialogHeader>
              <Field id="deletePassword" label="Password" error={error}>
                <Input type="password" autoComplete="current-password" {...fieldProps("deletePassword", error)} value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <AlertDialogFooter>
                <AlertDialogCancel type="button">Keep my account</AlertDialogCancel>
                <Button type="submit" variant="destructive" disabled={remove.isPending}>
                  {remove.isPending ? "Deleting…" : "Delete account"}
                </Button>
              </AlertDialogFooter>
            </form>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <p>
          Deleting needs a password.{" "}
          <Link to="/forgot-password" className="text-link">
            Set one by email
          </Link>{" "}
          first.
        </p>
      )}
    </>
  );
};

const StudentProfile = () => {
  const queryClient = useQueryClient();
  const { reload } = useAuth();
  const me = useQuery({ queryKey: qk.me, queryFn: () => api.get<CurrentStudent>("/users/current-user") });
  const games = useQuery({ queryKey: qk.games, queryFn: () => api.get<Game[]>("/users/get-games") });

  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [selectedGame, setSelectedGame] = useState("");
  const [gameRating, setGameRating] = useState(3);
  const [newAchievement, setNewAchievement] = useState("");

  useEffect(() => {
    if (me.data && !editMode) setForm(fromProfile(me.data));
  }, [me.data, editMode]);

  const save = useMutation({
    mutationFn: (body: object) => api.post("/users/update-account-details", body),
    onSuccess: async () => {
      toast.success("Profile saved");
      setEditMode(false);
      await queryClient.invalidateQueries({ queryKey: qk.me });
      queryClient.invalidateQueries({ queryKey: qk.players });
      reload();
    },
    onError: (error) => setErrors(serverFieldErrors(error)),
  });

  if (!me.data || !form) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        {/* The name, the username and the button come later: keep their height */}
        <PageHeader title="Profile" description={me.error ? undefined : "Loading…"} actions={!me.error && <span className="h-10" aria-hidden />} />
        <main id="main" className="shell pb-20 pt-10">
          {me.error ? <ErrorState title="Couldn’t load your profile" error={me.error} onRetry={() => me.refetch()} /> : <ListSkeleton rows={5} />}
        </main>
      </div>
    );
  }

  const data = me.data;
  const profile = data.userDetails;
  const standing = data.standing;

  const addGame = () => {
    const details = games.data?.find((g) => g.id === selectedGame);
    if (!details) {
      toast.error("Choose a game first.");
      return;
    }
    const others = form.games.filter((g) => g.game.id !== selectedGame);
    setForm({ ...form, games: [...others, { game: details, rating: gameRating }] });
    setSelectedGame("");
  };

  const submit = () => {
    const result = validate(profileSchema, form);
    setErrors(result.errors ?? {});
    if (!result.data) return;
    save.mutate({ ...result.data, achievements: form.achievements, games: form.games.map((g) => ({ game: g.game.id, rating: g.rating })) });
  };

  const fields = [
    { key: "fullname", label: "Full name", type: "text" },
    { key: "phone_number", label: "Phone", type: "tel" },
  ] as const;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <PageHeader
        title={profile.fullname}
        description={`@${profile.username}`}
        actions={
          !editMode && (
            <Button variant="line" onClick={() => setEditMode(true)}>
              Edit profile
            </Button>
          )
        }
      />

      <main id="main" tabIndex={-1} className="shell pb-10 focus:outline-none">
        <div>
          <section aria-labelledby="borrowing-heading" className="part">
            <h2 id="borrowing-heading" className="type-heading text-3xl">
              Borrowing
            </h2>
            <div className="min-w-0 max-w-3xl">
              {standing.blocked && (
                <div className="mb-5 rounded-lg bg-destructive px-4 py-3 text-destructive-foreground" role="status">
                  <p className="text-lg font-semibold leading-snug">You can’t reserve or borrow right now</p>
                  <p className="mt-0.5 text-sm">{standing.message}</p>
                </div>
              )}
              {data.loans.length === 0 && !data.reservation ? (
                <p className="text-muted-foreground">Nothing checked out to you right now.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.reservation && (
                    <li className="flex flex-wrap items-baseline justify-between gap-x-4 py-3 first:pt-1">
                      <span className="inline-block font-semibold sentence">{data.reservation.name}</span>
                      <span className="text-sm text-muted-foreground tabular">Held for you until {formatClock(data.reservation.reservedUntil)}</span>
                    </li>
                  )}
                  {data.loans.map((loan) => (
                    <li key={loan.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3 first:pt-1">
                      <span className="inline-block font-semibold sentence">{loan.equipment.name}</span>
                      <span className={cn("text-sm tabular", loan.overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>{formatDue(loan.dueAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-sm text-muted-foreground">
                {standing.lateReturns === 0
                  ? `No late returns in the last ${standing.windowDays} days.`
                  : `${standing.lateReturns} late ${standing.lateReturns === 1 ? "return" : "returns"} in the last ${standing.windowDays} days.`}{" "}
                {standing.limit} late returns pause borrowing for a week. Returns within {standing.graceMinutes} minutes of the due time don’t count.
              </p>
            </div>
          </section>

          <section aria-labelledby="rooms-heading" className="part">
            <h2 id="rooms-heading" className="type-heading text-3xl">
              Room bookings
            </h2>
            <div className="min-w-0 max-w-3xl">
              {data.roomBookings.length === 0 ? (
                <p className="text-muted-foreground">
                  No upcoming bookings.{" "}
                  <Link to="/student/rooms" className="text-link">
                    Book a room
                  </Link>
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.roomBookings.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3 first:pt-1">
                      <span className="font-semibold">{b.room.name}</span>
                      <span className="text-sm text-muted-foreground tabular">
                        {formatDayClock(b.startsAt)} to {formatClock(b.endsAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section aria-labelledby="details-heading" className="part">
            <h2 id="details-heading" className="type-heading text-3xl">
              Details
            </h2>
            <div className="min-w-0 max-w-3xl">
              {editMode ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {fields.map((f) => (
                    <Field key={f.key} id={`profile-${f.key}`} label={f.label} error={errors[f.key]}>
                      <Input
                        {...fieldProps(`profile-${f.key}`, errors[f.key])}
                        type={f.type}
                        value={form[f.key]}
                        onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      />
                    </Field>
                  ))}
                  <p className="sm:col-span-2 text-sm text-muted-foreground">
                    Your email and roll number ({profile.roll_no}) can't be changed here. If the roll number is wrong, ask at the SAC desk.
                  </p>
                </div>
              ) : (
                <dl className="divide-y divide-border">
                  {[
                    ["Email", profile.email],
                    ["Roll number", profile.roll_no],
                    ["Phone", profile.phone_number],
                  ].map(([label, value]) => (
                    <div key={label} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3 first:pt-1">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="break-words tabular">{value || "Not added"}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>

          <section aria-labelledby="games-heading" className="part">
            <h2 id="games-heading" className="type-heading text-3xl">
              Games
            </h2>
            <div className="min-w-0 max-w-3xl">
              <p className="mb-4 text-muted-foreground">Other students see these on Find players. Rate yourself from 0 to 5.</p>

              {editMode && (
                <div className="mb-5 flex flex-col gap-3 rounded-lg bg-card p-4 shadow-sm sm:flex-row sm:items-end">
                  <div className="space-y-2 sm:flex-1">
                    <Label htmlFor="add-game">Game</Label>
                    <Select value={selectedGame} onValueChange={setSelectedGame}>
                      <SelectTrigger id="add-game">
                        <SelectValue placeholder="Choose a game" />
                      </SelectTrigger>
                      <SelectContent>
                        {(games.data ?? []).map((game) => (
                          <SelectItem key={game.id} value={game.id}>
                            {game.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold leading-none">Rating</legend>
                    <Segmented
                      label="Rating"
                      value={gameRating}
                      onChange={setGameRating}
                      options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n }))}
                      className="p-0.5"
                    />
                  </fieldset>
                  <Button type="button" onClick={addGame}>
                    {form.games.some((g) => g.game.id === selectedGame) ? "Update rating" : "Add game"}
                  </Button>
                </div>
              )}

              {form.games.length > 0 ? (
                <ul className="divide-y divide-border">
                  {form.games.map((g) => (
                    <li key={g.game.id} className="flex items-center justify-between gap-4 py-3 first:pt-1">
                      <span className="inline-block font-semibold sentence">{g.game.name}</span>
                      <span className="flex items-center gap-4">
                        <span className="flex items-center gap-3" role="img" aria-label={`Rated ${g.rating} out of 5`}>
                          <span className="flex gap-0.5" aria-hidden>
                            {[0, 1, 2, 3, 4].map((i) => (
                              <span key={i} className={cn("h-2.5 w-6", i < g.rating ? "bg-primary" : "bg-muted")} />
                            ))}
                          </span>
                          <span className="tabular w-4 text-right font-semibold" aria-hidden>
                            {g.rating}
                          </span>
                        </span>
                        {editMode && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground can:hover:text-destructive"
                            onClick={() => setForm({ ...form, games: form.games.filter((x) => x.game.id !== g.game.id) })}
                            aria-label={`Remove ${g.game.name}`}
                          >
                            <X />
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{editMode ? "Choose a game above to add it." : "No games yet. Edit your profile to add the ones you play."}</p>
              )}
            </div>
          </section>

          <section aria-labelledby="achievements-heading" className="part">
            <h2 id="achievements-heading" className="type-heading text-3xl">
              Achievements
            </h2>
            <div className="min-w-0 max-w-3xl">
              {editMode && (
                <form
                  className="mb-4 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = newAchievement.trim();
                    if (!text) return;
                    setForm({ ...form, achievements: [...form.achievements, text] });
                    setNewAchievement("");
                  }}
                >
                  <Input
                    placeholder="Inter-IIIT table tennis, runner-up 2025"
                    aria-label="New achievement"
                    value={newAchievement}
                    maxLength={140}
                    onChange={(e) => setNewAchievement(e.target.value)}
                  />
                  <Button type="submit" variant="outline">
                    Add
                  </Button>
                </form>
              )}
              {form.achievements.length > 0 ? (
                <ul className="divide-y divide-border">
                  {form.achievements.map((a, index) => (
                    <li key={`${a}-${index}`} className="flex items-center justify-between gap-4 py-3 first:pt-1">
                      <span>{a}</span>
                      {editMode && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0 text-muted-foreground can:hover:text-destructive"
                          onClick={() => setForm({ ...form, achievements: form.achievements.filter((_, i) => i !== index) })}
                          aria-label={`Remove ${a}`}
                        >
                          <X />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{editMode ? "Add tournaments or wins above." : "None added yet."}</p>
              )}
            </div>
          </section>

          {!editMode && (
            <section aria-labelledby="password-heading" className="part">
              <h2 id="password-heading" className="type-heading text-3xl">
                Password
              </h2>
              <div className="min-w-0 max-w-3xl">
                {data.hasPassword ? (
                  <ChangePassword />
                ) : (
                  <p className="text-muted-foreground max-w-prose">
                    You sign in with Google, so you have no password. You can{" "}
                    <Link to="/forgot-password" className="text-link">
                      set one by email
                    </Link>
                    . That signs out every device and disconnects Google.
                  </p>
                )}
              </div>
            </section>
          )}

          {!editMode && (
            <section aria-labelledby="google-heading" className="part">
              <h2 id="google-heading" className="type-heading text-3xl">
                Google sign-in
              </h2>
              <div className="min-w-0 max-w-3xl">
                <GoogleSignIn key={String(data.googleConnected)} connected={data.googleConnected} hasPassword={data.hasPassword} />
              </div>
            </section>
          )}

          {!editMode && (
            <section aria-labelledby="data-heading" className="part">
              <h2 id="data-heading" className="type-heading text-3xl">
                Your data
              </h2>
              <div className="min-w-0 max-w-3xl">
                <DownloadData />
              </div>
            </section>
          )}

          {!editMode && (
            <section aria-labelledby="delete-heading" className="part">
              <h2 id="delete-heading" className="type-heading text-3xl">
                Delete account
              </h2>
              <div className="min-w-0 max-w-3xl">
                <DeleteAccount hasPassword={data.hasPassword} />
              </div>
            </section>
          )}
        </div>

        {editMode && (
          <div className="sticky bottom-0 flex gap-2 border-t border-border bg-background py-4">
            <Button onClick={submit} disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save changes"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setEditMode(false);
                setErrors({});
                setForm(fromProfile(data));
              }}
            >
              Cancel
            </Button>
          </div>
        )}
      </main>
    </div>
  );
};

export default StudentProfile;
