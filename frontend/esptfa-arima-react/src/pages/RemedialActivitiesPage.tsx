import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  ClipboardList,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import ActivityDetailPanel, {
  type ActivityWorkspaceTab,
} from "@/components/activities/ActivityDetailPanel";
import ActivityDetailsDialog from "@/components/activities/ActivityDetailsDialog";
import ActivityMasterList from "@/components/activities/ActivityMasterList";
import ConfirmDialog from "@/components/activities/ConfirmDialog";
import GenerateActivitiesDialog, {
  type ActivityTopic,
  type GenerateActivitiesInput,
} from "@/components/activities/GenerateActivitiesDialog";
import QuestionEditorDialog from "@/components/activities/QuestionEditorDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  MAX_ATTEMPT_LIMIT,
  MAX_QUESTIONS_PER_TOPIC,
  MIN_ATTEMPT_LIMIT,
  MIN_QUESTIONS_PER_TOPIC,
  clampInteger,
  getActivityMaxScore,
  sortAttemptsNewestFirst,
  sortQuestionsByPosition,
} from "@/lib/activity-utils";
import { getApiErrorMessage } from "@/lib/api-errors";
import {
  createOptionalActivityQuestion,
  deleteOptionalActivity,
  deleteOptionalActivityQuestion,
  generateOptionalActivities,
  getAnalysisFullDetails,
  getOptionalActivitiesWithQuestions,
  getOptionalActivityAttempts,
  getStudents,
  updateOptionalActivity,
  updateOptionalActivityQuestion,
  type OptionalActivityAttempt,
  type OptionalActivityDetailsInput,
  type OptionalActivityQuestion,
  type OptionalActivityQuestionInput,
  type OptionalActivityWithQuestions,
  type Student,
} from "@/lib/api-teacher";

interface ActivityDocument {
  analysis_document_id: number;
  analysis_doc_title: string;
  section_id: number | { section_id: number; section_name?: string };
}

const truncateText = (text: string, maxLength: number) =>
  text.length > maxLength ? `${text.slice(0, maxLength).trimEnd()}…` : text;

const getSectionId = (document: ActivityDocument) =>
  typeof document.section_id === "number"
    ? document.section_id
    : document.section_id?.section_id;

const withSortedQuestions = (
  activity: OptionalActivityWithQuestions,
): OptionalActivityWithQuestions => ({
  ...activity,
  questions: sortQuestionsByPosition(activity.questions ?? []),
});

function TeacherWorkspaceSkeleton() {
  return (
    <div
      className="mx-auto max-w-6xl space-y-7"
      aria-busy="true"
      aria-label="Loading activity workspace"
    >
      <div className="space-y-4">
        <div className="h-5 w-32 animate-pulse rounded-lg bg-muted" />
        <div className="h-6 w-44 animate-pulse rounded-full bg-muted" />
        <div className="h-11 w-96 max-w-full animate-pulse rounded-2xl bg-muted" />
        <div className="h-4 w-2/3 max-w-xl animate-pulse rounded-full bg-muted" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card shadow-premium-sm"
          />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="h-80 animate-pulse rounded-3xl border border-border/70 bg-card shadow-premium-sm" />
        <div className="h-[32rem] animate-pulse rounded-[2rem] border border-border/70 bg-card shadow-premium-sm" />
      </div>
    </div>
  );
}

export default function RemedialActivitiesPage() {
  const { docId } = useParams<{ docId: string }>();
  const [document, setDocument] = useState<ActivityDocument | null>(null);
  const [topics, setTopics] = useState<ActivityTopic[]>([]);
  const [activities, setActivities] = useState<OptionalActivityWithQuestions[]>(
    [],
  );
  const [students, setStudents] = useState<Student[]>([]);
  const [attempts, setAttempts] = useState<OptionalActivityAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedActivityId, setSelectedActivityId] = useState<number | null>(
    null,
  );
  const [tab, setTab] = useState<ActivityWorkspaceTab>("questions");

  const [generateOpen, setGenerateOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [questionEditorOpen, setQuestionEditorOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] =
    useState<OptionalActivityQuestion | null>(null);
  const [deleteActivityTarget, setDeleteActivityTarget] =
    useState<OptionalActivityWithQuestions | null>(null);
  const [regenerateTarget, setRegenerateTarget] =
    useState<OptionalActivityWithQuestions | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] =
    useState<OptionalActivityQuestion | null>(null);

  const loadPage = useCallback(async () => {
    if (!docId) {
      setLoadError(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(false);
    try {
      const details = await getAnalysisFullDetails(docId);
      if (!details?.document) {
        throw new Error("Report details were not included in the response.");
      }
      const loadedDocument = details.document as ActivityDocument;
      const loadedTopics = (details.topics || []) as ActivityTopic[];
      const sectionId = getSectionId(loadedDocument);

      const [activityList, attemptList, studentList] = await Promise.all([
        getOptionalActivitiesWithQuestions({
          analysis_document_id: Number(docId),
          activity_type: "remedial",
        }),
        getOptionalActivityAttempts({
          analysis_document_id: Number(docId),
        }),
        sectionId ? getStudents(String(sectionId)) : Promise.resolve([]),
      ]);

      const sortedActivities = activityList.map(withSortedQuestions);
      setDocument(loadedDocument);
      setTopics(loadedTopics);
      setActivities(sortedActivities);
      setAttempts(attemptList);
      setStudents(studentList);
      setSelectedActivityId((current) => {
        if (
          current !== null &&
          sortedActivities.some(
            (activity) => activity.optional_activity_id === current,
          )
        ) {
          return current;
        }
        return sortedActivities[0]?.optional_activity_id ?? null;
      });
    } catch (error) {
      console.error("Failed to load remedial activities:", error);
      setLoadError(true);
      toast.error("Could not load remedial activities for this report.");
    } finally {
      setLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const refreshWorkspace = useCallback(
    async (preferredId?: number): Promise<boolean> => {
      if (!docId) return false;
      setRefreshing(true);
      try {
        const [activityList, attemptList] = await Promise.all([
          getOptionalActivitiesWithQuestions({
            analysis_document_id: Number(docId),
            activity_type: "remedial",
          }),
          getOptionalActivityAttempts({
            analysis_document_id: Number(docId),
          }),
        ]);
        const sortedActivities = activityList.map(withSortedQuestions);
        setActivities(sortedActivities);
        setAttempts(attemptList);
        setSelectedActivityId((current) => {
          const candidate = preferredId ?? current;
          if (
            candidate !== null &&
            sortedActivities.some(
              (activity) => activity.optional_activity_id === candidate,
            )
          ) {
            return candidate;
          }
          return sortedActivities[0]?.optional_activity_id ?? null;
        });
        return true;
      } catch (error) {
        console.error("Failed to refresh remedial activities:", error);
        toast.error("Could not refresh the activity list.");
        return false;
      } finally {
        setRefreshing(false);
      }
    },
    [docId],
  );

  const topicById = useMemo(
    () => new Map(topics.map((topic) => [topic.mapping_id, topic])),
    [topics],
  );

  const topicNameById = useMemo(
    () =>
      new Map(
        topics.map((topic) => [topic.mapping_id, topic.topic_name] as const),
      ),
    [topics],
  );

  const activityCountByTopic = useMemo(() => {
    const counts = new Map<number, number>();
    for (const activity of activities) {
      counts.set(activity.topic, (counts.get(activity.topic) ?? 0) + 1);
    }
    return counts;
  }, [activities]);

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

  const selectedActivity = useMemo(
    () =>
      activities.find(
        (activity) => activity.optional_activity_id === selectedActivityId,
      ) ?? null,
    [activities, selectedActivityId],
  );

  const selectedAttempts = useMemo(
    () =>
      selectedActivity
        ? (attemptsByActivity.get(selectedActivity.optional_activity_id) ?? [])
        : [],
    [attemptsByActivity, selectedActivity],
  );

  const selectedAttemptsByStudent = useMemo(() => {
    const grouped = new Map<string, OptionalActivityAttempt[]>();
    for (const attempt of selectedAttempts) {
      const current = grouped.get(attempt.student);
      if (current) current.push(attempt);
      else grouped.set(attempt.student, [attempt]);
    }
    return grouped;
  }, [selectedAttempts]);

  const totalQuestions = useMemo(
    () =>
      activities.reduce(
        (total, activity) => total + activity.questions.length,
        0,
      ),
    [activities],
  );
  const completedAttemptCount = useMemo(
    () => attempts.filter((attempt) => attempt.score !== null).length,
    [attempts],
  );
  const selectedMaxScore = selectedActivity
    ? getActivityMaxScore(selectedActivity.questions)
    : 0;

  const handleGenerate = async (
    input: GenerateActivitiesInput,
  ): Promise<string | null> => {
    if (!docId) return "This report is no longer available.";
    try {
      const created = await generateOptionalActivities({
        analysis_document_id: Number(docId),
        topic_mapping_ids: input.topicMappingIds,
        activity_type: "remedial",
        question_count_per_topic: input.questionCount,
        attempt_limit: input.attemptLimit,
        teacher_instructions: input.instructions || undefined,
      });
      if (!created.length) {
        return "The generation service returned no activities. Please try again.";
      }
      const sortedCreated = created.map(withSortedQuestions);
      setActivities((current) => [...sortedCreated, ...current]);
      setSelectedActivityId(sortedCreated[0].optional_activity_id);
      setTab("questions");
      toast.success(
        `Generated ${sortedCreated.length} remedial ${sortedCreated.length === 1 ? "activity" : "activities"}. Review ${sortedCreated.length === 1 ? "it" : "them"} before sharing.`,
      );
      return null;
    } catch (error) {
      console.error("Failed to generate remedial activities:", error);
      return getApiErrorMessage(
        error,
        "Activity generation failed. Please try again.",
      );
    }
  };

  const handleSaveDetails = async (
    activityId: number,
    input: OptionalActivityDetailsInput,
  ): Promise<string | null> => {
    try {
      const saved = await updateOptionalActivity(activityId, input);
      setActivities((current) =>
        current.map((activity) =>
          activity.optional_activity_id === activityId
            ? {
                ...activity,
                ...saved,
                questions: activity.questions,
              }
            : activity,
        ),
      );
      toast.success("Activity details updated.");
      return null;
    } catch (error) {
      console.error("Failed to save activity details:", error);
      return getApiErrorMessage(
        error,
        "Could not save activity details. Please try again.",
      );
    }
  };

  const handleQuestionSave = async (
    questionId: number | null,
    input: OptionalActivityQuestionInput,
  ): Promise<string | null> => {
    const activity = selectedActivity;
    if (!activity) return "Select an activity before saving a question.";

    try {
      if (questionId === null) {
        const created = await createOptionalActivityQuestion({
          ...input,
          optional_activity: activity.optional_activity_id,
        });
        setActivities((current) =>
          current.map((item) =>
            item.optional_activity_id === activity.optional_activity_id
              ? {
                  ...item,
                  questions: sortQuestionsByPosition([
                    ...item.questions,
                    created,
                  ]),
                }
              : item,
          ),
        );
        toast.success("Question added.");
      } else {
        const updated = await updateOptionalActivityQuestion(
          questionId,
          input,
        );
        setActivities((current) =>
          current.map((item) =>
            item.optional_activity_id === activity.optional_activity_id
              ? {
                  ...item,
                  questions: sortQuestionsByPosition(
                    item.questions.map((question) =>
                      question.question_id === questionId
                        ? updated
                        : question,
                    ),
                  ),
                }
              : item,
          ),
        );
        toast.success("Question updated.");
      }
      return null;
    } catch (error) {
      console.error("Failed to save activity question:", error);
      return getApiErrorMessage(
        error,
        "Could not save this question. Please try again.",
      );
    }
  };

  const handleDeleteQuestion = async (): Promise<boolean> => {
    const target = deleteQuestionTarget;
    const activity = selectedActivity;
    if (!target || !activity) return true;

    try {
      await deleteOptionalActivityQuestion(target.question_id);
      setActivities((current) =>
        current.map((item) =>
          item.optional_activity_id === activity.optional_activity_id
            ? {
                ...item,
                questions: item.questions.filter(
                  (question) => question.question_id !== target.question_id,
                ),
              }
            : item,
        ),
      );
      toast.success("Question deleted.");
      return true;
    } catch (error) {
      console.error("Failed to delete activity question:", error);
      toast.error(getApiErrorMessage(error, "Could not delete this question."));
      return false;
    }
  };

  const handleDeleteActivity = async (): Promise<boolean> => {
    const target = deleteActivityTarget;
    if (!target) return true;

    try {
      await deleteOptionalActivity(target.optional_activity_id);
      const removedIndex = activities.findIndex(
        (activity) =>
          activity.optional_activity_id === target.optional_activity_id,
      );
      const remaining = activities.filter(
        (activity) =>
          activity.optional_activity_id !== target.optional_activity_id,
      );
      setActivities(remaining);
      setAttempts((current) =>
        current.filter(
          (attempt) =>
            attempt.optional_activity !== target.optional_activity_id,
        ),
      );
      setSelectedActivityId((current) => {
        if (current !== target.optional_activity_id) return current;
        const nextIndex = Math.min(
          Math.max(removedIndex, 0),
          remaining.length - 1,
        );
        return remaining[nextIndex]?.optional_activity_id ?? null;
      });
      toast.success("Activity deleted.");
      return true;
    } catch (error) {
      console.error("Failed to delete activity:", error);
      toast.error(getApiErrorMessage(error, "Could not delete the activity."));
      return false;
    }
  };

  const regenerateActivity = async (
    activity: OptionalActivityWithQuestions,
  ): Promise<boolean> => {
    if (!docId) return false;
    if (
      (attemptsByActivity.get(activity.optional_activity_id) ?? []).length > 0
    ) {
      toast.error(
        "Activities with learner attempts cannot be regenerated, so progress is preserved.",
      );
      return false;
    }

    let created: OptionalActivityWithQuestions[];
    try {
      created = await generateOptionalActivities({
        analysis_document_id: Number(docId),
        topic_mapping_ids: [activity.topic],
        activity_type: "remedial",
        question_count_per_topic: clampInteger(
          activity.questions.length || 5,
          MIN_QUESTIONS_PER_TOPIC,
          MAX_QUESTIONS_PER_TOPIC,
        ),
        attempt_limit: clampInteger(
          activity.attempt_limit || 1,
          MIN_ATTEMPT_LIMIT,
          MAX_ATTEMPT_LIMIT,
        ),
      });
    } catch (error) {
      console.error("Failed to regenerate activity:", error);
      toast.error(
        getApiErrorMessage(
          error,
          "Could not regenerate this activity. Please try again.",
        ),
      );
      return false;
    }

    if (!created.length) {
      toast.error(
        "The generation service returned no activities. Please try again.",
      );
      return false;
    }

    const sortedCreated = created.map(withSortedQuestions);
    try {
      await deleteOptionalActivity(activity.optional_activity_id);
    } catch (deleteError) {
      console.error(
        "Failed to delete old activity after regeneration:",
        deleteError,
      );
      await refreshWorkspace(sortedCreated[0].optional_activity_id);
      toast.error(
        "A new set was created, but the old activity could not be removed. Review the list before continuing.",
      );
      return false;
    }

    setActivities((current) => [
      ...sortedCreated,
      ...current.filter(
        (item) => item.optional_activity_id !== activity.optional_activity_id,
      ),
    ]);
    setAttempts((current) =>
      current.filter(
        (attempt) =>
          attempt.optional_activity !== activity.optional_activity_id,
      ),
    );
    setSelectedActivityId(sortedCreated[0].optional_activity_id);
    setTab("questions");
    toast.success(
      "Activity regenerated. Review the new questions before sharing.",
    );
    return true;
  };

  if (loading) {
    return <TeacherWorkspaceSkeleton />;
  }

  if (loadError) {
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-destructive/10 text-destructive">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight">
          Activities could not be loaded
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Check your connection and try again. Existing learner attempts are
          safe.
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

  if (!document) {
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-muted text-muted-foreground">
          <BookOpenCheck className="h-7 w-7" />
        </div>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight">
          Report not found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          This report may have been removed or you may not have access to it.
        </p>
        <Button asChild variant="outline" className="mt-6 rounded-xl font-bold">
          <Link to="/dashboard/analysis">Back to reports</Link>
        </Button>
      </div>
    );
  }

  const deleteActivityAttemptCount = deleteActivityTarget
    ? (attemptsByActivity.get(deleteActivityTarget.optional_activity_id) ?? [])
        .length
    : 0;
  const regenerateTopicName = regenerateTarget
    ? topicNameById.get(regenerateTarget.topic) || "this topic"
    : "this topic";

  const summaryStats = [
    {
      label: "Practice sets",
      value: activities.length,
      hint: `${topics.length} ${topics.length === 1 ? "topic" : "topics"} mapped to this report`,
      icon: BookOpenCheck,
    },
    {
      label: "Questions",
      value: totalQuestions,
      hint: "Across all practice sets",
      icon: ListChecks,
    },
    {
      label: "Learner attempts",
      value: attempts.length,
      hint: `${completedAttemptCount} completed`,
      icon: ClipboardList,
    },
    {
      label: "Learners",
      value: students.length,
      hint: "In this report's section",
      icon: Users,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-7">
      <header className="space-y-5">
        <Link
          to={`/dashboard/analysis/${docId}`}
          className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to report
        </Link>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="mt-4 font-display text-4xl font-semibold leading-[1.05] tracking-[-0.02em] text-foreground sm:text-5xl">
              {document.analysis_doc_title}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              Generate topic-based remedial practice, refine every question,
              and follow learner progress in one place.
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            onClick={() => setGenerateOpen(true)}
            className="self-start rounded-xl font-bold shadow-premium-sm lg:self-auto"
          >
            <Sparkles className="h-4 w-4" />
            Generate activities
          </Button>
        </div>
      </header>

      <section
        aria-label="Activity workspace summary"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {summaryStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-2xl border border-border/70 bg-card p-4 shadow-premium-sm sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    {stat.label}
                  </p>
                  <p className="mt-1.5 font-display text-3xl font-semibold leading-none tabular-nums text-foreground">
                    {stat.value}
                  </p>
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.07] text-primary">
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {stat.hint}
              </p>
            </div>
          );
        })}
      </section>

      {activities.length === 0 ? (
        <Card className="overflow-hidden rounded-[2rem] border-dashed border-border/80 bg-card/70">
          <CardContent className="relative flex flex-col items-center px-6 py-16 text-center sm:py-20">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-dot-grid opacity-25"
            />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-primary/[0.08] text-primary">
              <BookOpenCheck className="h-9 w-9" />
            </div>
            <h2 className="relative mt-5 font-display text-3xl font-semibold tracking-tight text-foreground">
              Build the first practice set
            </h2>
            <p className="relative mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              Pick the topics learners need to revisit and generate a focused
              set for each one. Every question and answer key stays editable
              before learners begin.
            </p>
            <Button
              type="button"
              onClick={() => setGenerateOpen(true)}
              className="relative mt-6 rounded-xl font-bold"
            >
              <Sparkles className="h-4 w-4" />
              Generate activities
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside aria-label="Practice sets">
            <ActivityMasterList
              activities={activities}
              selectedActivityId={selectedActivityId}
              topicNameById={topicNameById}
              attemptsByActivity={attemptsByActivity}
              refreshing={refreshing}
              onSelect={setSelectedActivityId}
              onRefresh={() =>
                void refreshWorkspace(selectedActivityId ?? undefined)
              }
            />
          </aside>

          <div className="min-w-0">
            {selectedActivity ? (
              <ActivityDetailPanel
                activity={selectedActivity}
                topicName={topicById.get(selectedActivity.topic)?.topic_name || ""}
                attemptsCount={selectedAttempts.length}
                students={students}
                attemptsByStudent={selectedAttemptsByStudent}
                maxScore={selectedMaxScore}
                activeTab={tab}
                onTabChange={setTab}
                onEditDetails={() => setDetailsOpen(true)}
                onRegenerate={() => setRegenerateTarget(selectedActivity)}
                onDeleteActivity={() => setDeleteActivityTarget(selectedActivity)}
                onAddQuestion={() => {
                  setEditingQuestion(null);
                  setQuestionEditorOpen(true);
                }}
                onEditQuestion={(question) => {
                  setEditingQuestion(question);
                  setQuestionEditorOpen(true);
                }}
                onDeleteQuestion={setDeleteQuestionTarget}
              />
            ) : (
              <Card className="rounded-[2rem] border-dashed border-border/80 bg-card/70">
                <CardContent className="flex flex-col items-center px-6 py-16 text-center">
                  <BookOpenCheck className="h-8 w-8 text-muted-foreground/60" />
                  <h2 className="mt-3 font-display text-2xl font-semibold tracking-tight">
                    Select a practice set
                  </h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    Choose an activity from the list to review its questions and
                    learner progress.
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      <GenerateActivitiesDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        topics={topics}
        activityCountByTopic={activityCountByTopic}
        onGenerate={handleGenerate}
      />

      <ActivityDetailsDialog
        open={detailsOpen && selectedActivity !== null}
        onOpenChange={setDetailsOpen}
        activity={selectedActivity}
        attemptsUsed={selectedAttempts.length}
        onSave={handleSaveDetails}
      />

      <QuestionEditorDialog
        open={questionEditorOpen && selectedActivity !== null}
        onOpenChange={setQuestionEditorOpen}
        activityTitle={selectedActivity?.activity_title ?? "this activity"}
        question={editingQuestion}
        onSave={handleQuestionSave}
      />

      <ConfirmDialog
        open={deleteQuestionTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteQuestionTarget(null);
        }}
        title="Delete this question?"
        description={
          <>
            <span className="font-semibold text-foreground">
              “
              {deleteQuestionTarget
                ? truncateText(deleteQuestionTarget.question_text, 90)
                : "This question"}
              ”
            </span>{" "}
            will be removed from the activity.
            {selectedAttempts.length > 0
              ? " Learner answers for it are also removed, and the activity's possible score changes. Recorded attempt totals stay as they are."
              : " This cannot be undone."}
          </>
        }
        confirmLabel="Delete question"
        pendingLabel="Deleting…"
        variant="destructive"
        icon={<Trash2 className="h-5 w-5" />}
        onConfirm={handleDeleteQuestion}
      />

      <ConfirmDialog
        open={deleteActivityTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteActivityTarget(null);
        }}
        title="Delete this activity?"
        description={
          <>
            This permanently deletes{" "}
            <span className="font-semibold text-foreground">
              “
              {deleteActivityTarget
                ? truncateText(deleteActivityTarget.activity_title, 70)
                : "this activity"}
              ”
            </span>
            , its {deleteActivityTarget?.questions.length ?? 0}{" "}
            {deleteActivityTarget?.questions.length === 1
              ? "question"
              : "questions"}
            , and {deleteActivityAttemptCount} learner{" "}
            {deleteActivityAttemptCount === 1 ? "attempt" : "attempts"}. This
            cannot be undone.
          </>
        }
        confirmLabel="Delete activity"
        pendingLabel="Deleting…"
        variant="destructive"
        icon={<Trash2 className="h-5 w-5" />}
        onConfirm={handleDeleteActivity}
      />

      <ConfirmDialog
        open={regenerateTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRegenerateTarget(null);
        }}
        title="Regenerate this activity?"
        description={
          <>
            This replaces the questions in{" "}
            <span className="font-semibold text-foreground">
              “
              {regenerateTarget
                ? truncateText(regenerateTarget.activity_title, 70)
                : "this activity"}
              ”
            </span>{" "}
            with a fresh AI-generated set for{" "}
            <span className="font-semibold text-foreground">
              {regenerateTopicName}
            </span>
            . No learners have started this set yet, so replacing it is safe.
            This cannot be undone.
          </>
        }
        confirmLabel="Regenerate activity"
        pendingLabel="Regenerating…"
        icon={<RefreshCw className="h-5 w-5" />}
        onConfirm={async () => {
          if (!regenerateTarget) return true;
          return regenerateActivity(regenerateTarget);
        }}
      />
    </div>
  );
}
