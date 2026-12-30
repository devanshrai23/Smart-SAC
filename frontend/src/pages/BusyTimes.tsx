import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { api, qs } from "@/lib/api";
import { qk } from "@/lib/queryKeys";
import { formatHour, formatMinutes } from "@/lib/format";
import type { Usage } from "@/lib/types";
import Navbar from "@/components/Navbar";
import PageHeader from "@/components/PageHeader";
import { EmptyState, ErrorState } from "@/components/states";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const RANGES = [7, 14, 28, 56] as const;

const Figure = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col">
    <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
    <dd className="type-title tabular mt-1 text-4xl lg:text-6xl">{children}</dd>
  </div>
);

/** When the desk is busy, from real checkouts. Students and staff see the same chart. */
const BusyTimes = ({ role }: { role: "student" | "admin" }) => {
  const [days, setDays] = useState<(typeof RANGES)[number]>(28);
  const [gameId, setGameId] = useState<string | null>(null);

  const usage = useQuery({
    queryKey: [...qk.usage, role, days, gameId],
    queryFn: () => api.get<Usage>(`/${role === "admin" ? "admin" : "users"}/get-usage${qs({ days, gameId })}`),
    placeholderData: (previous) => previous,
  });

  const data = usage.data;
  const gameName = data?.games.find((g) => g.id === gameId)?.name;

  return (
    <div className="min-h-screen bg-background">
      <Navbar role={role} />
      <PageHeader
        title="Busy times"
        description="How many items are out at each hour of a typical day, from real checkouts at the desk. Pick a quiet hour to find one free."
      >
        <div className="flex flex-col gap-3">
          <Segmented
            label="Game"
            tone="band"
            value={gameId}
            onChange={setGameId}
            options={[
              { value: null, label: "All games" },
              ...(data?.games ?? []).map((g) => ({ value: g.id, label: <span className="block truncate sentence">{g.name}</span> })),
            ]}
          />
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-court-muted" aria-hidden>
              Last
            </span>
            <Segmented
              label="Period"
              tone="band"
              value={days}
              onChange={setDays}
              options={RANGES.map((d) => ({ value: d, label: d === 7 ? "week" : d === 28 ? "4 weeks" : d === 56 ? "8 weeks" : "2 weeks" }))}
            />
          </div>
        </div>
      </PageHeader>

      <main id="main" tabIndex={-1} className="shell pb-20 pt-10 focus:outline-none">
        {usage.error ? (
          <ErrorState title="Couldn’t load busy times" error={usage.error} onRetry={() => usage.refetch()} />
        ) : !data ? (
          <Skeleton className="h-80 w-full" />
        ) : !data.enoughData ? (
          <EmptyState title="Not enough checkouts yet">
            {data.totalLoans === 0
              ? "Nothing has been lent"
              : `Only ${data.totalLoans} ${data.totalLoans === 1 ? "checkout" : "checkouts"} so far`}
            {gameName ? ` for ${gameName}` : ""} in this period. The chart appears after {data.minLoans}, so it reflects a real pattern
            instead of a few visits. Try a longer period or all games.
          </EmptyState>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
              <dl className="grid grid-cols-3 gap-4 lg:grid-cols-1 lg:content-start lg:gap-7">
                <Figure label="Busiest">{formatHour(data.busiestHour!)}</Figure>
                <Figure label="Quietest">{formatHour(data.quietestHour!)}</Figure>
                <Figure label="Typical checkout">{data.typicalLoanMinutes ? formatMinutes(data.typicalLoanMinutes) : "None yet"}</Figure>
              </dl>

              <figure className="min-w-0">
                <figcaption className="mb-4 text-lg font-semibold">
                  <span className="inline-block sentence">{gameName ?? "All"}</span> items out on an average day, by hour
                </figcaption>
                <div className={cn("-ml-4 h-72 transition-opacity sm:h-[26rem]", usage.isFetching && "opacity-60")}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.hours} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                      <XAxis
                        dataKey="hour"
                        tickFormatter={formatHour}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }}
                        interval="equidistantPreserveStart"
                      />
                      <YAxis tickLine={false} axisLine={false} width={40} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                      <Tooltip
                        separator=""
                        cursor={{ fill: "hsl(var(--muted))" }}
                        labelFormatter={(hour: number) => `${formatHour(hour)} to ${formatHour(hour + 1)}`}
                        formatter={(value: number) => [`${value} out on average`, ""]}
                        contentStyle={{
                          backgroundColor: "hsl(var(--popover))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: "var(--radius)",
                          color: "hsl(var(--popover-foreground))",
                        }}
                      />
                      <Bar dataKey="averageOut" radius={[3, 3, 0, 0]} maxBarSize={64} isAnimationActive={false}>
                        {data.hours.map((row) => (
                          <Cell
                            key={row.hour}
                            fill={row.hour === data.busiestHour ? "hsl(var(--line))" : "hsl(var(--primary))"}
                            stroke={row.hour === data.busiestHour ? "hsl(var(--foreground))" : "none"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </figure>
            </div>

            {/* The same numbers as text, for screen readers and anyone who prefers a table */}
            <details className="mt-8 text-sm">
              <summary className="text-link w-fit cursor-pointer">Show as a table</summary>
              <table className="mt-3 w-full max-w-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th scope="col" className="py-1 font-semibold">Hour</th>
                    <th scope="col" className="py-1 font-semibold text-right">Items out on average</th>
                  </tr>
                </thead>
                <tbody>
                  {data.hours.map((row) => (
                    <tr key={row.hour} className="border-t border-border">
                      <td className="py-1 tabular">{formatHour(row.hour)}</td>
                      <td className="py-1 text-right tabular">{row.averageOut}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>

            <p className="mt-6 text-sm text-muted-foreground">
              From {data.totalLoans} checkouts in the last {days} days. Times are SAC time.
            </p>
          </>
        )}
      </main>
    </div>
  );
};

export default BusyTimes;
