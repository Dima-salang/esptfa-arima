import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  CircleDot,
  Clock3,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import StudentActivityPlayer from "@/components/activities/StudentActivityPlayer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  formatScore,
  getActivityMaxScore,
  getBestScore,
  getPendingAttempt,
  sortAttemptsNewestFirst,
  sortQuestionsByPosition,
} from "@/lib/activity-utils";
import { getApiErrorMessage } from "@/lib/api-errors";
import {
  getOptionalActivitiesWithQuestions,
  getOptionalActivityAttempts,
  startOptionalActivityAttempt,
  type OptionalActivityAttempt,
  type OptionalActivityWithQuestions,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

type ActivityStatus = "todo" | "in_progress" | "completed";
type ActivityFilter = "all" | ActivityStatus;

interface ActivitySummary {
  activity: OptionalActivityWithQuestions;
  attempts: OptionalActivityAttempt[];
  status: ActivityStatus;
  attemptsUsed: number;
  maxScore: number;
  displayScore: number | null;
  bestScore: number | null;
  canAttempt: boolean;
}

const STATUS_META: Record<
  ActivityStatus,
  { label: string; badgeClass: string; accentClass: string; dotClass: string }
> = {
  todo: {
    label: "Ready",
    badgeClass: "border-border bg-background text-muted-foreground",
    accentClass: "bg-border",
    dotClass: "bg-muted-foreground/50",
  },
  in_progress: {
    label: "In progress",
    badgeClass:
      "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    accentClass: "bg-amber-500",
    dotClass: "bg-amber-500",
  },
  completed: {
    label: "Completed",
    badgeClass:
      "border-emerald-600/20 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    accentClass: "bg-emerald-500",
    dotClass: "bg-emerald-500",
  },
};

const FILTER_LABELS: Record<ActivityFilter, string> = {
  all: "All",
  todo: "To do",
  in_progress: "In progress",
  completed: "Completed",
};

const HERO_RING_RADIUS = 52;
const HERO_RING_CIRCUMFERENCE = 2 * Math.PI * HERO_RING_RADIUS;

function StudentActivitiesSkeleton() {
  return (
    <div
      className="mx-auto max-w-6xl space-y-8"
      aria-busy="true"
      aria-label="Loading activities"
    >
      <div className="animate-pulse rounded-[2rem] border border-border/70 bg-card p-6 shadow-premium-sm sm:p-8 lg:p-10">
        <div className="h-6 w-32 rounded-full bg-muted" />
        <div className="mt-5 h-12 w-80 max-w-full rounded-2xl bg-muted" />
        <div className="mt-4 h-4 w-full max-w-xl rounded-full bg-muted" />
        <div className="mt-2 h-4 w-2/3 max-w-md rounded-full bg-muted" />
      </div>
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-52 rounded-lg bg-muted" />
          <div className="h-4 w-72 max-w-full rounded-full bg-muted" />
        </div>
        <div className="h-9 w-48 rounded-2xl bg-muted" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {[0, 1].map((item) => (
          <div
            key={item}
            className="h-[22rem] animate-pulse rounded-3xl border border-border/70 bg-card p-6 shadow-premium-sm"
          >
            <div className="flex justify-between gap-4">
              <div className="h-11 w-11 rounded-2xl bg-muted" />
              <div className="h-6 w-24 rounded-full bg-muted" />
            </div>
            <div className="mt-6 h-8 w-3/4 rounded-xl bg-muted" />
            <div className="mt-3 h-4 w-full rounded-full bg-muted" />
            <div className="mt-2 h-4 w-5/6 rounded-full bg-muted" />
            <div className="mt-10 h-11 w-full rounded-xl bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function StudentActivitiesPage() {
  const [activities, setActivities] = useState<OptionalActivityWithQuestions[]>([]);
  const [attempts, setAttempts] = useState<OptionalActivityAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [startingId, setStartingId] = useState<number | null>(null);
  const [session, setSession] = useState<{
    activity: OptionalActivityWithQuestions;
    attempt: OptionalActivityAttempt;
  } | null>(null);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [activityList, attemptList] = await Promise.all([
        getOptionalActivitiesWithQuestions({ activity_type: "remedial" }),
        getOptionalActivityAttempts(),
      ]);
      setActivities(
        activityList.map((activity) => ({
          ...activity,
          questions: sortQuestionsByPosition(activity.questions ?? []),
        })),
      );
      setAttempts(attemptList);
    } catch (error) {
      console.error("Failed to load remedial activities:", error);
      setLoadError(true);
      toast.error("Could not load your remedial activities.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const attemptsByActivity = useMemo(() => {
    const grouped = new Map<number, OptionalActivityAttempt[]>();
    for (const attempt of attempts) {
      const current = grouped.get(attempt.optional_activity) ?? [];
      current.push(attempt);
      grouped.set(attempt.optional_activity, current);
    }
    for (const [activityId, activityAttempts] of grouped) {
      grouped.set(activityId, sortAttemptsNewestFirst(activityAttempts));
    }
    return grouped;
  }, [attempts]);

  const summaries = useMemo<ActivitySummary[]>(
    () =>
      activities.map((activity) => {
        const activityAttempts =
          attemptsByActivity.get(activity.optional_activity_id) ?? [];
        const pendingAttempt = getPendingAttempt(activityAttempts);
        const completedAttempts = activityAttempts.filter(
          (attempt) => attempt.score !== null,
        );
        const status: ActivityStatus = pendingAttempt
          ? "in_progress"
          : completedAttempts.length > 0
            ? "completed"
            : "todo";
        const latestAttempt = activityAttempts[0];
        const bestScore = getBestScore(activityAttempts);
        const canAttempt =
          Boolean(pendingAttempt) ||
          activityAttempts.length < activity.attempt_limit;

        return {
          activity,
          attempts: activityAttempts,
          status,
          attemptsUsed: activityAttempts.length,
          maxScore: getActivityMaxScore(activity.questions),
          displayScore:
            latestAttempt?.score !== null && latestAttempt?.score !== undefined
              ? latestAttempt.score
              : bestScore,
          bestScore,
          canAttempt,
        };
      }),
    [activities, attemptsByActivity],
  );

  const counts = useMemo<Record<ActivityFilter, number>>(
    () => ({
      all: summaries.length,
      todo: summaries.filter((summary) => summary.status === "todo").length,
      in_progress: summaries.filter(
        (summary) => summary.status === "in_progress",
      ).length,
      completed: summaries.filter((summary) => summary.status === "completed")
        .length,
    }),
    [summaries],
  );

  const filteredSummaries = useMemo(
    () =>
      filter === "all"
        ? summaries
        : summaries.filter((summary) => summary.status === filter),
    [filter, summaries],
  );

  const upsertAttempt = useCallback((updatedAttempt: OptionalActivityAttempt) => {
    setAttempts((current) =>
      current.some((attempt) => attempt.attempt_id === updatedAttempt.attempt_id)
        ? current.map((attempt) =>
            attempt.attempt_id === updatedAttempt.attempt_id
              ? updatedAttempt
              : attempt,
          )
        : [...current, updatedAttempt],
    );
  }, []);

  const handleOpenActivity = async (activity: OptionalActivityWithQuestions) => {
    if (startingId !== null) return;
    const pendingAttempt = getPendingAttempt(
      attemptsByActivity.get(activity.optional_activity_id) ?? [],
    );
    if (pendingAttempt) {
      setSession({ activity, attempt: pendingAttempt });
      return;
    }

    setStartingId(activity.optional_activity_id);
    try {
      const attempt = await startOptionalActivityAttempt(
        activity.optional_activity_id,
      );
      upsertAttempt(attempt);
      setSession({ activity, attempt });
    } catch (error) {
      console.error("Could not start remedial activity:", error);
      toast.error(getApiErrorMessage(error, "Could not start this activity."));
      try {
        setAttempts(await getOptionalActivityAttempts());
      } catch {
        // The original error message is more useful than a sync failure here.
      }
    } finally {
      setStartingId(null);
    }
  };

  const handleTryAgain = async () => {
    if (!session) return;
    try {
      const attempt = await startOptionalActivityAttempt(
        session.activity.optional_activity_id,
      );
      upsertAttempt(attempt);
      setSession({ activity: session.activity, attempt });
    } catch (error) {
      console.error("Could not start another remedial attempt:", error);
      toast.error(
        getApiErrorMessage(error, "Could not start another attempt right now."),
      );
      try {
        setAttempts(await getOptionalActivityAttempts());
      } catch {
        // Keep the current result visible if syncing fails.
      }
    }
  };

  if (loading) {
    return <StudentActivitiesSkeleton />;
  }

  if (loadError) {
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-destructive/10 text-destructive">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight">
          Your activities could not be loaded
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Check your connection and try again. Your existing attempts are safe.
        </p>
        <Button
          variant="outline"
          onClick={() => void loadPage()}
          className="mt-6 rounded-xl font-bold"
        >
          <RotateCcw className="h-4 w-4" />
          Try again
        </Button>
      </div>
    );
  }

  const totalActivities = summaries.length;
  const completedCount = counts.completed;
  const completionPercent =
    totalActivities > 0 ? Math.round((completedCount / totalActivities) * 100) : 0;
  const progressTitle =
    totalActivities === 0
      ? "No sets yet"
      : completedCount === totalActivities
        ? "All caught up"
        : counts.in_progress > 0
          ? `${counts.in_progress} in progress`
          : `${counts.todo} ready to start`;
  const progressDescription =
    totalActivities === 0
      ? ""
      : completedCount === totalActivities
        ? "Every practice set is complete. Revisit any set while attempts remain."
        : counts.in_progress > 0
          ? "Finish the set you started to keep your momentum going."
          : "Choose a set below and work through it at your own pace.";

  const sessionAttempts = session
    ? (attemptsByActivity.get(session.activity.optional_activity_id) ?? [
        session.attempt,
      ])
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="relative overflow-hidden rounded-[2rem] border border-border/70 bg-card p-6 shadow-premium-sm sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-2/3 bg-dot-grid opacity-45 [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-[-0.02em] text-foreground sm:text-5xl">
              Remedial activities
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
              Short, focused practice sets chosen for you. Take your time, review
              your answers, and submit when you are ready.
            </p>
            {totalActivities > 0 && (
              <div className="mt-6 flex flex-wrap gap-2">
                <Badge
                  variant="outline"
                  className="gap-1.5 rounded-full border-border/80 bg-background/70 px-3 py-1 font-semibold text-muted-foreground"
                >
                  <CircleDot className="h-3 w-3" />
                  {counts.todo} to do
                </Badge>
                <Badge
                  variant="outline"
                  className="gap-1.5 rounded-full border-amber-500/25 bg-amber-500/10 px-3 py-1 font-semibold text-amber-800 dark:text-amber-300"
                >
                  <Timer className="h-3 w-3" />
                  {counts.in_progress} in progress
                </Badge>
                <Badge
                  variant="outline"
                  className="gap-1.5 rounded-full border-emerald-600/20 bg-emerald-500/10 px-3 py-1 font-semibold text-emerald-800 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {counts.completed} completed
                </Badge>
              </div>
            )}
          </div>

          {totalActivities > 0 && (
            <div className="flex items-center gap-5 self-start lg:self-auto">
              <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 120 120"
                  className="absolute inset-0 h-full w-full -rotate-90"
                >
                  <circle
                    cx="60"
                    cy="60"
                    r={HERO_RING_RADIUS}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="8"
                    className="text-muted"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r={HERO_RING_RADIUS}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={HERO_RING_CIRCUMFERENCE}
                    strokeDashoffset={
                      HERO_RING_CIRCUMFERENCE * (1 - completionPercent / 100)
                    }
                    className="text-primary transition-[stroke-dashoffset] duration-700 ease-out"
                  />
                </svg>
                <div className="relative text-center">
                  <span className="font-display text-3xl font-semibold leading-none text-foreground">
                    {completedCount}
                    <span className="text-lg text-muted-foreground">
                      /{totalActivities}
                    </span>
                  </span>
                  <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    done
                  </p>
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Your progress
                </p>
                <p className="mt-1 font-display text-xl font-semibold text-foreground">
                  {progressTitle}
                </p>
                <p className="mt-1 max-w-[14rem] text-xs leading-relaxed text-muted-foreground">
                  {progressDescription}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {totalActivities === 0 ? (
        <Card className="overflow-hidden rounded-[2rem] border-dashed border-border/80 bg-card/70">
          <CardContent className="flex flex-col items-center px-6 py-16 text-center sm:py-20">
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-primary/[0.08] text-primary">
              <BookOpenCheck className="h-9 w-9" />
            </div>
            <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-foreground">
              A clear desk for now
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              When your teacher assigns remedial practice for your section, it
              will appear here. You can check back anytime.
            </p>
            <Button
              asChild
              variant="outline"
              className="mt-6 rounded-xl font-bold"
            >
              <Link to="/dashboard">Back to dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <section aria-labelledby="practice-sets-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="practice-sets-title"
                className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
              >
                Your practice sets
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Pick up where you left off or start a new set.
              </p>
            </div>
            <div
              role="group"
              aria-label="Filter practice sets"
              className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl border border-border/70 bg-card p-1 shadow-premium-sm"
            >
              {(Object.keys(FILTER_LABELS) as ActivityFilter[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    "rounded-xl px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    filter === value
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {FILTER_LABELS[value]}
                  <span
                    className={cn(
                      "ml-1.5 tabular-nums",
                      filter === value ? "opacity-70" : "opacity-60",
                    )}
                  >
                    {counts[value]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {filteredSummaries.length === 0 ? (
            <Card className="mt-5 rounded-3xl border-dashed border-border/80 bg-card/70">
              <CardContent className="flex flex-col items-center px-6 py-12 text-center">
                <p className="font-bold text-foreground">
                  No activities in this view
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try another filter to see the rest of your practice sets.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFilter("all")}
                  className="mt-4 rounded-xl font-bold"
                >
                  Show all activities
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="mt-5 grid items-stretch gap-5 md:grid-cols-2">
              {filteredSummaries.map((summary) => {
                const {
                  activity,
                  attemptsUsed,
                  maxScore,
                  status,
                  canAttempt,
                  bestScore,
                  displayScore,
                } = summary;
                const meta = STATUS_META[status];
                const originalIndex =
                  summaries.findIndex(
                    (item) =>
                      item.activity.optional_activity_id ===
                      activity.optional_activity_id,
                  ) + 1;
                const hasNoQuestions = activity.questions.length === 0;
                const isStarting = startingId === activity.optional_activity_id;
                const attemptPips = Math.min(activity.attempt_limit, 10);
                const actionLabel =
                  status === "in_progress"
                    ? "Continue activity"
                    : status === "completed"
                      ? canAttempt
                        ? "Try again"
                        : "All attempts used"
                      : "Start activity";

                return (
                  <article
                    key={activity.optional_activity_id}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-3xl border bg-card shadow-premium-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-premium-md",
                      status === "in_progress"
                        ? "border-primary/25"
                        : "border-border/70",
                    )}
                  >
                    <div
                      aria-hidden="true"
                      className={cn("h-1.5 w-full", meta.accentClass)}
                    />
                    <div className="flex flex-1 flex-col p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/[0.08] text-primary">
                            <BookOpenCheck className="h-5 w-5" />
                          </span>
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                              Practice set {String(originalIndex).padStart(2, "0")}
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
                              {activity.questions.length}{" "}
                              {activity.questions.length === 1
                                ? "question"
                                : "questions"}{" "}
                              · {formatScore(maxScore)} points
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            "shrink-0 gap-1.5 rounded-full px-2.5 py-0.5 font-bold",
                            meta.badgeClass,
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              meta.dotClass,
                            )}
                          />
                          {meta.label}
                        </Badge>
                      </div>

                      <h3 className="mt-5 font-display text-2xl font-semibold leading-tight tracking-[-0.01em] text-foreground">
                        {activity.activity_title}
                      </h3>
                      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                        {activity.activity_description ||
                          "A focused practice set to strengthen this topic."}
                      </p>

                      <div className="mt-auto space-y-3 pt-6">
                        {displayScore !== null && bestScore !== null && (
                          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/35 px-4 py-3">
                            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                              <Trophy className="h-3.5 w-3.5 text-amber-500" />
                              {status === "in_progress"
                                ? "Best so far"
                                : "Latest score"}
                            </span>
                            <span className="font-display text-xl font-semibold leading-none text-foreground">
                              {formatScore(displayScore)}
                              <span className="text-sm font-medium text-muted-foreground">
                                {" "}
                                / {formatScore(maxScore)}
                              </span>
                              {status === "completed" && bestScore > displayScore && (
                                <span className="ml-2 align-middle text-[11px] font-semibold text-muted-foreground">
                                  Best {formatScore(bestScore)}
                                </span>
                              )}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3 text-xs font-semibold text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <Clock3 className="h-3.5 w-3.5" />
                            {attemptsUsed} of {activity.attempt_limit}{" "}
                            {activity.attempt_limit === 1 ? "attempt" : "attempts"} used
                          </span>
                          <span
                            aria-hidden="true"
                            className="flex items-center gap-1"
                          >
                            {Array.from({ length: attemptPips }).map((_, index) => (
                              <span
                                key={index}
                                className={cn(
                                  "h-1.5 w-4 rounded-full transition-colors",
                                  index < attemptsUsed
                                    ? status === "in_progress" &&
                                      index === attemptsUsed - 1
                                      ? "bg-amber-500"
                                      : "bg-primary"
                                    : "bg-muted",
                                )}
                              />
                            ))}
                          </span>
                        </div>

                        <Button
                          type="button"
                          variant={status === "completed" ? "outline" : "default"}
                          size="lg"
                          aria-label={`${actionLabel}: ${activity.activity_title}`}
                          onClick={() => void handleOpenActivity(activity)}
                          disabled={
                            !canAttempt || isStarting || hasNoQuestions
                          }
                          className="w-full rounded-xl font-bold"
                        >
                          {isStarting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : status === "in_progress" ? (
                            <ArrowRight className="h-4 w-4" />
                          ) : status === "completed" ? (
                            canAttempt ? (
                              <RotateCcw className="h-4 w-4" />
                            ) : (
                              <Check className="h-4 w-4" />
                            )
                          ) : (
                            <Play className="h-4 w-4" />
                          )}
                          {isStarting ? "Opening…" : actionLabel}
                        </Button>

                        {hasNoQuestions && (
                          <p className="text-center text-xs text-muted-foreground">
                            Your teacher is still preparing this set.
                          </p>
                        )}
                        {!hasNoQuestions && !canAttempt && (
                          <p className="text-center text-xs text-muted-foreground">
                            You have used all available attempts for this set.
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {session && (
        <StudentActivityPlayer
          key={session.attempt.attempt_id}
          activity={session.activity}
          attempt={session.attempt}
          attemptsForActivity={sessionAttempts}
          onClose={() => setSession(null)}
          onAttemptUpdated={upsertAttempt}
          onTryAgain={handleTryAgain}
        />
      )}
    </div>
  );
}
