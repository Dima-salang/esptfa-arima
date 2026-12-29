import {
  BookOpenCheck,
  ClipboardList,
  Clock3,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
} from "lucide-react";
import ActivityParticipationTab from "@/components/activities/ActivityParticipationTab";
import ActivityQuestionsTab from "@/components/activities/ActivityQuestionsTab";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatScore } from "@/lib/activity-utils";
import type {
  OptionalActivityAttempt,
  OptionalActivityQuestion,
  OptionalActivityWithQuestions,
  Student,
} from "@/lib/api-teacher";

export type ActivityWorkspaceTab = "questions" | "participation";

interface ActivityDetailPanelProps {
  activity: OptionalActivityWithQuestions;
  topicName: string;
  attemptsCount: number;
  students: Student[];
  attemptsByStudent: Map<string, OptionalActivityAttempt[]>;
  maxScore: number;
  activeTab: ActivityWorkspaceTab;
  onTabChange: (tab: ActivityWorkspaceTab) => void;
  onEditDetails: () => void;
  onRegenerate: () => void;
  onDeleteActivity: () => void;
  onAddQuestion: () => void;
  onEditQuestion: (question: OptionalActivityQuestion) => void;
  onDeleteQuestion: (question: OptionalActivityQuestion) => void;
}

export default function ActivityDetailPanel({
  activity,
  topicName,
  attemptsCount,
  students,
  attemptsByStudent,
  maxScore,
  activeTab,
  onTabChange,
  onEditDetails,
  onRegenerate,
  onDeleteActivity,
  onAddQuestion,
  onEditQuestion,
  onDeleteQuestion,
}: ActivityDetailPanelProps) {
  const hasAttempts = attemptsCount > 0;

  return (
    <Card className="overflow-hidden rounded-[2rem] border-border/70 shadow-premium-sm">
      <header className="relative border-b border-border/60 p-6 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-dot-grid opacity-30 [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="gap-1.5 rounded-full border-primary/20 bg-primary/[0.06] px-2.5 py-0.5 font-bold text-primary"
              >
                <BookOpenCheck className="h-3.5 w-3.5" />
                {topicName || "Remedial topic"}
              </Badge>
              <Badge
                variant="outline"
                className="rounded-full px-2.5 py-0.5 font-semibold text-muted-foreground"
              >
                Remedial
              </Badge>
            </div>
            <h2 className="mt-3 break-words font-display text-3xl font-semibold leading-tight tracking-[-0.015em] text-foreground">
              {activity.activity_title}
            </h2>
            <p className="mt-2 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {activity.activity_description || "No description added yet."}
            </p>
            <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ListChecks className="h-3.5 w-3.5 text-primary" />
                <dt className="sr-only">Questions</dt>
                <dd>
                  {activity.questions.length}{" "}
                  {activity.questions.length === 1 ? "question" : "questions"}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                <dt className="sr-only">Possible score</dt>
                <dd>{formatScore(maxScore)} points</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5 text-primary" />
                <dt className="sr-only">Attempt limit</dt>
                <dd>
                  {activity.attempt_limit}{" "}
                  {activity.attempt_limit === 1 ? "attempt" : "attempts"} per
                  learner
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <ClipboardList className="h-3.5 w-3.5 text-primary" />
                <dt className="sr-only">Recorded attempts</dt>
                <dd>
                  {attemptsCount} {attemptsCount === 1 ? "attempt" : "attempts"}{" "}
                  recorded
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onEditDetails}
              className="h-9 rounded-xl font-bold"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit details
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRegenerate}
              disabled={hasAttempts}
              title={
                hasAttempts
                  ? "Learner attempts already exist, so regeneration is disabled to preserve progress."
                  : "Replace these questions with a fresh AI-generated set."
              }
              className="h-9 rounded-xl font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onDeleteActivity}
              aria-label={`Delete ${activity.activity_title}`}
              title="Delete activity"
              className="h-9 w-9 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {hasAttempts && (
          <p className="relative mt-4 text-xs leading-relaxed text-muted-foreground">
            Regeneration is disabled because learners have already started this
            set. Edit the details or individual questions instead.
          </p>
        )}
      </header>

      <div className="p-5 sm:p-7">
        <Tabs
          value={activeTab}
          onValueChange={(value) => onTabChange(value as ActivityWorkspaceTab)}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <TabsList className="h-11 rounded-2xl bg-muted/60 p-1">
              <TabsTrigger
                value="questions"
                className="h-9 gap-1.5 rounded-xl px-3.5 text-xs font-bold data-[state=active]:bg-card data-[state=active]:shadow-premium-sm sm:px-4 sm:text-sm"
              >
                Questions
                <span className="rounded-md bg-background/80 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                  {activity.questions.length}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="participation"
                className="h-9 gap-1.5 rounded-xl px-3.5 text-xs font-bold data-[state=active]:bg-card data-[state=active]:shadow-premium-sm sm:px-4 sm:text-sm"
              >
                Participation
                <span className="rounded-md bg-background/80 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                  {students.length}
                </span>
              </TabsTrigger>
            </TabsList>
            {activeTab === "questions" && (
              <Button
                type="button"
                onClick={onAddQuestion}
                className="rounded-xl font-bold"
              >
                <Plus className="h-4 w-4" />
                Add question
              </Button>
            )}
          </div>

          <TabsContent value="questions" className="mt-5">
            <ActivityQuestionsTab
              activity={activity}
              onAddQuestion={onAddQuestion}
              onEditQuestion={onEditQuestion}
              onDeleteQuestion={onDeleteQuestion}
            />
          </TabsContent>

          <TabsContent value="participation" className="mt-5">
            <ActivityParticipationTab
              activity={activity}
              students={students}
              attemptsByStudent={attemptsByStudent}
              maxScore={maxScore}
            />
          </TabsContent>
        </Tabs>
      </div>
    </Card>
  );
}
