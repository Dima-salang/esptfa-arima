import { ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  OptionalActivityAttempt,
  OptionalActivityWithQuestions,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

interface ActivityMasterListProps {
  activities: OptionalActivityWithQuestions[];
  selectedActivityId: number | null;
  topicNameById: Map<number, string>;
  attemptsByActivity: Map<number, OptionalActivityAttempt[]>;
  refreshing: boolean;
  onSelect: (activityId: number) => void;
  onRefresh: () => void;
}

export default function ActivityMasterList({
  activities,
  selectedActivityId,
  topicNameById,
  attemptsByActivity,
  refreshing,
  onSelect,
  onRefresh,
}: ActivityMasterListProps) {
  return (
    <Card className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm lg:sticky lg:top-4">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/15 px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            Practice sets
          </p>
          <p className="text-sm font-bold text-foreground">
            {activities.length}{" "}
            {activities.length === 1 ? "activity" : "activities"}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh activities"
          title="Refresh activities"
          className="h-8 w-8 rounded-xl text-muted-foreground hover:text-foreground"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
          />
        </Button>
      </div>

      <nav
        aria-label="Activities"
        className="max-h-[24rem] space-y-1 overflow-y-auto p-2 lg:max-h-[calc(100vh-10rem)]"
      >
        {activities.map((activity, index) => {
          const selected = activity.optional_activity_id === selectedActivityId;
          const topicName = topicNameById.get(activity.topic);
          const activityAttemptCount =
            attemptsByActivity.get(activity.optional_activity_id)?.length ?? 0;

          return (
            <button
              key={activity.optional_activity_id}
              type="button"
              onClick={() => onSelect(activity.optional_activity_id)}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "group relative flex w-full items-start gap-3 rounded-2xl border px-3 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-primary/35 bg-primary/[0.06] shadow-premium-sm"
                  : "border-transparent hover:border-border/70 hover:bg-muted/30",
              )}
            >
              {selected && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-primary"
                />
              )}
              <span
                className={cn(
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold tabular-nums",
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {topicName || "Topic"}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-sm font-bold leading-snug text-foreground">
                  {activity.activity_title}
                </span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-muted-foreground">
                  <span>
                    {activity.questions.length}{" "}
                    {activity.questions.length === 1 ? "question" : "questions"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activityAttemptCount > 0
                      ? `${activityAttemptCount} ${activityAttemptCount === 1 ? "attempt" : "attempts"}`
                      : "No attempts"}
                  </span>
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  "mt-1 h-4 w-4 shrink-0 transition-transform",
                  selected
                    ? "text-primary"
                    : "text-muted-foreground/50 group-hover:translate-x-0.5",
                )}
              />
            </button>
          );
        })}
      </nav>
    </Card>
  );
}
