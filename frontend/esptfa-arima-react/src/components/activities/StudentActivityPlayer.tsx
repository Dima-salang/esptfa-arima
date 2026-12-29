import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  QUESTION_TYPE_LABELS,
  formatScore,
  getActivityMaxScore,
  getPercent,
} from "@/lib/activity-utils";
import { getApiErrorMessage } from "@/lib/api-errors";
import {
  submitOptionalActivityAttempt,
  type OptionalActivityAnswerInput,
  type OptionalActivityAttempt,
  type OptionalActivityQuestion,
  type OptionalActivityWithQuestions,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

interface StudentActivityPlayerProps {
  activity: OptionalActivityWithQuestions;
  attempt: OptionalActivityAttempt;
  attemptsForActivity: OptionalActivityAttempt[];
  onClose: () => void;
  onAttemptUpdated: (attempt: OptionalActivityAttempt) => void;
  onTryAgain: () => Promise<void>;
}

interface SavedDraft {
  answers?: unknown;
  currentIndex?: unknown;
}

const getDraftKey = (attemptId: number) => `esptfa-remedial-draft-${attemptId}`;

function readDraft(
  attemptId: number,
  questions: OptionalActivityQuestion[],
): { answers: Record<number, string>; currentIndex: number } | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(getDraftKey(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedDraft;
    const rawAnswers =
      parsed.answers && typeof parsed.answers === "object"
        ? (parsed.answers as Record<string, unknown>)
        : {};
    const answers: Record<number, string> = {};
    for (const question of questions) {
      const value = rawAnswers[question.question_id];
      if (typeof value === "string") answers[question.question_id] = value;
    }
    const storedIndex =
      typeof parsed.currentIndex === "number" &&
      Number.isInteger(parsed.currentIndex)
        ? parsed.currentIndex
        : 0;
    return {
      answers,
      currentIndex: Math.min(
        Math.max(storedIndex, 0),
        Math.max(questions.length - 1, 0),
      ),
    };
  } catch {
    return null;
  }
}

function saveDraft(
  attemptId: number,
  answers: Record<number, string>,
  currentIndex: number,
) {
  try {
    globalThis.sessionStorage?.setItem(
      getDraftKey(attemptId),
      JSON.stringify({ answers, currentIndex }),
    );
  } catch {
    // Draft persistence is best-effort; the attempt itself lives on the server.
  }
}

function clearDraft(attemptId: number) {
  try {
    globalThis.sessionStorage?.removeItem(getDraftKey(attemptId));
  } catch {
    // Ignore storage failures when cleaning up.
  }
}

function getChoices(question: OptionalActivityQuestion): string[] {
  if (question.question_type === "short_answer") return [];
  if (question.question_type === "true_false") return ["True", "False"];
  return question.question_choices ?? [];
}

function getOptionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

export default function StudentActivityPlayer({
  activity,
  attempt,
  attemptsForActivity,
  onClose,
  onAttemptUpdated,
  onTryAgain,
}: StudentActivityPlayerProps) {
  const questions = activity.questions;
  const [initialDraft] = useState(() => readDraft(attempt.attempt_id, questions));
  const [answers, setAnswers] = useState<Record<number, string>>(
    () => initialDraft?.answers ?? {},
  );
  const [currentIndex, setCurrentIndex] = useState(
    () => initialDraft?.currentIndex ?? 0,
  );
  const [view, setView] = useState<"question" | "review">("question");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedAttempt, setSubmittedAttempt] =
    useState<OptionalActivityAttempt | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepWorkingRef = useRef<HTMLButtonElement>(null);

  const totalQuestions = questions.length;
  const currentQuestion = questions[currentIndex];

  const attemptNumber = useMemo(() => {
    const ordered = [...attemptsForActivity].sort(
      (first, second) =>
        new Date(first.attempt_date).getTime() -
        new Date(second.attempt_date).getTime(),
    );
    const index = ordered.findIndex((item) => item.attempt_id === attempt.attempt_id);
    return index >= 0 ? index + 1 : Math.max(1, ordered.length);
  }, [attempt.attempt_id, attemptsForActivity]);

  const answeredCount = useMemo(
    () =>
      questions.reduce(
        (count, question) =>
          count + (answers[question.question_id]?.trim() ? 1 : 0),
        0,
      ),
    [answers, questions],
  );

  const maxScore = useMemo(() => getActivityMaxScore(questions), [questions]);
  const unansweredCount = totalQuestions - answeredCount;
  const progressPercent = submittedAttempt
    ? 100
    : totalQuestions === 0
      ? 0
      : Math.round((answeredCount / totalQuestions) * 100);

  useEffect(() => {
    if (submittedAttempt) return;
    saveDraft(attempt.attempt_id, answers, currentIndex);
  }, [answers, attempt.attempt_id, currentIndex, submittedAttempt]);

  useEffect(() => {
    if (currentQuestion || view === "review" || submittedAttempt) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [currentIndex, currentQuestion, submittedAttempt, view]);

  useEffect(() => {
    if (!showExitConfirm) return;
    keepWorkingRef.current?.focus({ preventScroll: true });
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setShowExitConfirm(false);
      globalThis.requestAnimationFrame(() => {
        headingRef.current?.focus({ preventScroll: true });
      });
    };
    globalThis.addEventListener("keydown", handleEscape, true);
    return () => globalThis.removeEventListener("keydown", handleEscape, true);
  }, [showExitConfirm]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        view !== "question" ||
        submittedAttempt ||
        showExitConfirm ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!currentQuestion) return;
      const choices = getChoices(currentQuestion);
      if (choices.length === 0) return;
      const optionIndex = Number(event.key) - 1;
      if (
        Number.isInteger(optionIndex) &&
        optionIndex >= 0 &&
        optionIndex < choices.length
      ) {
        event.preventDefault();
        setAnswers((current) => ({
          ...current,
          [currentQuestion.question_id]: choices[optionIndex],
        }));
      }
    };

    globalThis.addEventListener("keydown", handleKeyDown);
    return () => globalThis.removeEventListener("keydown", handleKeyDown);
  }, [currentQuestion, showExitConfirm, submittedAttempt, view]);

  const selectAnswer = (questionId: number, value: string) => {
    setAnswers((current) => ({ ...current, [questionId]: value }));
    setSubmitError(null);
  };

  const requestClose = () => {
    if (submitting) return;
    if (submittedAttempt) {
      onClose();
      return;
    }
    if (showExitConfirm) return;
    const hasWork = answeredCount > 0 || view === "review";
    if (hasWork) {
      setShowExitConfirm(true);
      return;
    }
    onClose();
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (!open) requestClose();
  };

  const goToQuestion = (index: number) => {
    setCurrentIndex(Math.min(Math.max(index, 0), Math.max(totalQuestions - 1, 0)));
    setView("question");
  };

  const handleSubmit = async () => {
    if (unansweredCount > 0 || submitting) return;
    const payload: OptionalActivityAnswerInput[] = questions.map((question) => {
      const value = (answers[question.question_id] ?? "").trim();
      return question.question_type === "short_answer"
        ? { question_id: question.question_id, answer_text: value }
        : { question_id: question.question_id, answer_choice: value };
    });

    setSubmitting(true);
    setSubmitError(null);
    try {
      const updatedAttempt = await submitOptionalActivityAttempt(
        attempt.attempt_id,
        payload,
      );
      clearDraft(attempt.attempt_id);
      setSubmittedAttempt(updatedAttempt);
      onAttemptUpdated(updatedAttempt);
      toast.success("Activity submitted. Your score is ready.");
    } catch (error) {
      const message = getApiErrorMessage(
        error,
        "Your answers could not be submitted. Please try again.",
      );
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await onTryAgain();
    } finally {
      setRetrying(false);
    }
  };

  if (totalQuestions === 0) {
    return null;
  }

  const canRetry =
    submittedAttempt !== null &&
    attemptsForActivity.length < activity.attempt_limit;
  const resultScore = submittedAttempt?.score ?? 0;
  const resultPercent = getPercent(resultScore, maxScore);
  const resultHeadline =
    resultPercent >= 80
      ? "Strong work on this set."
      : resultPercent >= 50
        ? "You're making steady progress."
        : "Good effort — keep building.";
  const resultMessage =
    resultPercent >= 80
      ? "You handled most of these questions well. Review any tricky ones while they are fresh."
      : resultPercent >= 50
        ? "You have a solid start. Revisit the questions that gave you trouble before your next attempt."
        : "Every attempt helps. Look over the topic again, then try the set once more when you're ready.";

  return (
    <Dialog open onOpenChange={handleDialogOpenChange}>
      <DialogContent className="left-0 top-0 flex h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-background p-0 shadow-none duration-0 data-[state=closed]:animate-none data-[state=open]:animate-none [&>button]:hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>{activity.activity_title}</DialogTitle>
          <DialogDescription>
            {activity.activity_description || "Complete each question and submit your answers."}
          </DialogDescription>
        </DialogHeader>

        <header className="relative z-10 shrink-0 border-b border-border/60 bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-3 sm:px-6 lg:px-8">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={requestClose}
              disabled={submitting}
              className="shrink-0 rounded-xl font-semibold text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Exit</span>
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-sm font-bold text-foreground">
                {activity.activity_title}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                {submittedAttempt
                  ? "Complete"
                  : view === "review"
                    ? "Final review"
                    : `Question ${currentIndex + 1} of ${totalQuestions}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground sm:gap-2 sm:px-3 sm:text-xs">
              <Clock3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Attempt</span>
              {attemptNumber} of {activity.attempt_limit}
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="Questions answered"
            aria-valuemin={0}
            aria-valuemax={totalQuestions}
            aria-valuenow={submittedAttempt ? totalQuestions : answeredCount}
            className="h-1 w-full bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] duration-500 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </header>

        <main className="relative min-h-0 flex-1 overflow-y-auto">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-grid opacity-35"
          />
          <div className="relative mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
            {submittedAttempt ? (
              <section className="animate-rise mx-auto flex max-w-2xl flex-col items-center py-4 text-center sm:py-10">
                <div className="relative flex h-44 w-44 items-center justify-center rounded-full border border-border/70 bg-card shadow-premium-md">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 176 176"
                    className="absolute inset-0 h-full w-full -rotate-90"
                  >
                    <circle
                      cx="88"
                      cy="88"
                      r="76"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="8"
                      className="text-muted"
                    />
                    <circle
                      cx="88"
                      cy="88"
                      r="76"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 76}
                      strokeDashoffset={2 * Math.PI * 76 * (1 - resultPercent / 100)}
                      className="text-primary transition-[stroke-dashoffset] duration-700 ease-out"
                    />
                  </svg>
                  <div className="relative flex flex-col items-center">
                    <div className="flex items-baseline gap-1">
                      <span className="font-display text-5xl font-semibold leading-none tracking-tight text-foreground">
                        {formatScore(resultScore)}
                      </span>
                      <span className="text-lg font-semibold text-muted-foreground">
                        / {formatScore(maxScore)}
                      </span>
                    </div>
                    <span className="mt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                      Your score
                    </span>
                  </div>
                </div>

                <Badge className="mt-6 gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-600 dark:bg-emerald-500 dark:text-emerald-950">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Activity complete
                </Badge>
                <h2
                  ref={headingRef}
                  tabIndex={-1}
                  className="mt-4 font-display text-3xl font-semibold tracking-tight text-foreground outline-none sm:text-4xl"
                >
                  {resultHeadline}
                </h2>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {resultMessage}
                </p>

                <dl className="mt-8 grid w-full max-w-md grid-cols-3 gap-3">
                  <div className="rounded-2xl border border-border/70 bg-card p-4 text-left shadow-premium-sm">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Score
                    </dt>
                    <dd className="mt-1 font-display text-xl font-semibold text-foreground">
                      {formatScore(resultScore)} / {formatScore(maxScore)}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-border/70 bg-card p-4 text-left shadow-premium-sm">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Percentage
                    </dt>
                    <dd className="mt-1 font-display text-xl font-semibold text-foreground">
                      {Math.round(resultPercent)}%
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-border/70 bg-card p-4 text-left shadow-premium-sm">
                    <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Attempts
                    </dt>
                    <dd className="mt-1 font-display text-xl font-semibold text-foreground">
                      {attemptsForActivity.length} / {activity.attempt_limit}
                    </dd>
                  </div>
                </dl>

                <div className="mt-8 flex w-full flex-col-reverse gap-3 sm:w-auto sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={onClose}
                    className="rounded-xl font-bold"
                  >
                    Back to activities
                  </Button>
                  {canRetry && (
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => void handleRetry()}
                      disabled={retrying}
                      className="rounded-xl font-bold"
                    >
                      {retrying ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RotateCcw className="h-4 w-4" />
                      )}
                      Try again
                    </Button>
                  )}
                </div>
                {!canRetry && (
                  <p className="mt-4 text-xs font-medium text-muted-foreground">
                    You have used all {activity.attempt_limit}{" "}
                    {activity.attempt_limit === 1 ? "attempt" : "attempts"} for this activity.
                  </p>
                )}
              </section>
            ) : (
              <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
                <aside className="hidden lg:block">
                  <div className="sticky top-2 space-y-4">
                    <div className="rounded-3xl border border-border/70 bg-card p-5 shadow-premium-sm">
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                        Question map
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {questions.map((question, index) => {
                          const isCurrent =
                            view === "question" && index === currentIndex;
                          const isAnswered = Boolean(
                            answers[question.question_id]?.trim(),
                          );
                          return (
                            <button
                              key={question.question_id}
                              type="button"
                              onClick={() => goToQuestion(index)}
                              aria-current={isCurrent ? "step" : undefined}
                              aria-label={`Question ${index + 1}${isAnswered ? ", answered" : ", unanswered"}${isCurrent ? ", current" : ""}`}
                              className={cn(
                                "flex h-10 w-10 items-center justify-center rounded-xl border text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                isCurrent
                                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                                  : isAnswered
                                    ? "border-primary/30 bg-primary/10 text-primary hover:border-primary/60"
                                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                              )}
                            >
                              {isAnswered && !isCurrent ? (
                                <Check className="h-4 w-4" />
                              ) : (
                                index + 1
                              )}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] font-semibold text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                          Current
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full bg-primary/25" />
                          Answered
                        </span>
                      </div>
                    </div>
                    <div className="rounded-3xl border border-dashed border-border/80 bg-card/50 p-5">
                      <p className="text-sm font-bold text-foreground">
                        {view === "review"
                          ? "One last look."
                          : "Work at your own pace."}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {view === "review"
                          ? "Select any question to revisit it before submitting."
                          : "Your answers stay in this browser session until you submit. You can move between questions freely."}
                      </p>
                    </div>
                  </div>
                </aside>

                <div className="min-w-0">
                  <div className="mb-5 flex items-center gap-1.5 lg:hidden">
                    {questions.map((question, index) => {
                      const isCurrent =
                        view === "question" && index === currentIndex;
                      const isAnswered = Boolean(
                        answers[question.question_id]?.trim(),
                      );
                      return (
                        <button
                          key={question.question_id}
                          type="button"
                          onClick={() => goToQuestion(index)}
                          aria-label={`Question ${index + 1}${isAnswered ? ", answered" : ", unanswered"}`}
                          aria-current={isCurrent ? "step" : undefined}
                          className={cn(
                            "flex h-8 min-w-0 flex-1 items-center justify-center rounded-lg border text-[11px] font-bold transition-colors",
                            isCurrent
                              ? "border-primary bg-primary text-primary-foreground"
                              : isAnswered
                                ? "border-primary/30 bg-primary/10 text-primary"
                                : "border-border bg-card text-muted-foreground",
                          )}
                        >
                          {index + 1}
                        </button>
                      );
                    })}
                  </div>

                  {view === "review" ? (
                    <section className="animate-rise">
                      <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                        <span className="h-px w-6 bg-primary/40" />
                        Final check
                      </p>
                      <h2
                        ref={headingRef}
                        tabIndex={-1}
                        className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground outline-none sm:text-4xl"
                      >
                        Review your answers
                      </h2>
                      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                        Make sure every response says what you mean. You can jump
                        back to any question before submitting.
                      </p>

                      {unansweredCount > 0 && (
                        <div
                          role="alert"
                          className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <p className="font-medium">
                            {unansweredCount}{" "}
                            {unansweredCount === 1 ? "question is" : "questions are"}{" "}
                            still unanswered. Select a question below to finish it.
                          </p>
                        </div>
                      )}

                      <ol className="mt-6 space-y-3">
                        {questions.map((question, index) => {
                          const answer = answers[question.question_id]?.trim();
                          return (
                            <li key={question.question_id}>
                              <button
                                type="button"
                                onClick={() => goToQuestion(index)}
                                className="group flex w-full items-start gap-4 rounded-2xl border border-border/70 bg-card p-4 text-left shadow-premium-sm transition-all hover:border-primary/40 hover:shadow-premium-md"
                              >
                                <span
                                  className={cn(
                                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-bold",
                                    answer
                                      ? "border-primary/25 bg-primary/10 text-primary"
                                      : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                                  )}
                                >
                                  {answer ? index + 1 : "!"}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-bold leading-snug text-foreground">
                                    {question.question_text}
                                  </span>
                                  <span
                                    className={cn(
                                      "mt-1.5 block text-sm leading-relaxed",
                                      answer
                                        ? "line-clamp-2 text-muted-foreground"
                                        : "font-semibold text-amber-700 dark:text-amber-300",
                                    )}
                                  >
                                    {answer || "Not answered yet"}
                                  </span>
                                </span>
                                <span className="mt-1 hidden shrink-0 items-center gap-1 text-xs font-bold text-primary opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                                  Edit
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>

                      {submitError && (
                        <div
                          role="alert"
                          className="mt-5 flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <p className="font-medium">{submitError}</p>
                        </div>
                      )}

                      <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border/60 pt-6 sm:flex-row sm:items-center sm:justify-between">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => goToQuestion(totalQuestions - 1)}
                          disabled={submitting}
                          className="rounded-xl font-bold text-muted-foreground"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          Back to last question
                        </Button>
                        <Button
                          type="button"
                          size="lg"
                          onClick={() => void handleSubmit()}
                          disabled={unansweredCount > 0 || submitting}
                          className="rounded-xl font-bold"
                        >
                          {submitting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                          {submitting ? "Submitting…" : "Submit activity"}
                        </Button>
                      </div>
                      <p className="mt-3 text-center text-xs text-muted-foreground sm:text-right">
                        Once submitted, your score is final and answers cannot be changed.
                      </p>
                    </section>
                  ) : currentQuestion ? (
                    <article
                      key={`${currentQuestion.question_id}-${currentIndex}`}
                      className="animate-rise rounded-[1.75rem] border border-border/70 bg-card p-5 shadow-premium-sm sm:p-8 lg:p-10"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                          <span className="h-px w-6 bg-primary/40" />
                          Question {currentIndex + 1}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="secondary"
                            className="rounded-full font-semibold"
                          >
                            {QUESTION_TYPE_LABELS[currentQuestion.question_type]}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="rounded-full border-border/80 font-semibold"
                          >
                            {formatScore(currentQuestion.max_score)}{" "}
                            {currentQuestion.max_score === 1 ? "point" : "points"}
                          </Badge>
                        </div>
                      </div>

                      <h2
                        ref={headingRef}
                        id="active-question-heading"
                        tabIndex={-1}
                        className="mt-5 whitespace-pre-wrap font-display text-[1.65rem] font-semibold leading-[1.18] tracking-[-0.015em] text-foreground outline-none sm:text-3xl lg:text-[2.35rem]"
                      >
                        {currentQuestion.question_text}
                      </h2>

                      {currentQuestion.question_type === "short_answer" ? (
                        <div className="mt-8 space-y-2.5">
                          <Label
                            htmlFor="short-answer-input"
                            className="text-sm font-bold text-foreground"
                          >
                            Your answer
                          </Label>
                          <Textarea
                            id="short-answer-input"
                            value={answers[currentQuestion.question_id] ?? ""}
                            onChange={(event) =>
                              selectAnswer(
                                currentQuestion.question_id,
                                event.target.value,
                              )
                            }
                            rows={6}
                            placeholder="Write your response here…"
                            className="min-h-40 rounded-2xl bg-background px-4 py-3 text-base leading-relaxed"
                          />
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            Give a clear, complete response. You can return to
                            this answer during the final review.
                          </p>
                        </div>
                      ) : (
                        (() => {
                          const choices = getChoices(currentQuestion);
                          const selected =
                            answers[currentQuestion.question_id] ?? "";
                          return (
                            <>
                              <div
                                role="radiogroup"
                                aria-labelledby="active-question-heading"
                                className="mt-8 grid gap-3"
                              >
                                {choices.map((choice, index) => {
                                  const active = selected === choice;
                                  return (
                                    <button
                                      key={`${choice}-${index}`}
                                      type="button"
                                      role="radio"
                                      aria-checked={active}
                                      onClick={() =>
                                        selectAnswer(
                                          currentQuestion.question_id,
                                          choice,
                                        )
                                      }
                                      className={cn(
                                        "group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5",
                                        active
                                          ? "border-primary bg-primary/[0.06] shadow-[0_0_0_1px_var(--primary),0_10px_24px_-16px_var(--primary)]"
                                          : "border-border/80 bg-background hover:border-primary/40 hover:bg-muted/35",
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-bold transition-colors",
                                          active
                                            ? "border-primary bg-primary text-primary-foreground"
                                            : "border-border bg-muted/40 text-muted-foreground group-hover:text-foreground",
                                        )}
                                      >
                                        {currentQuestion.question_type === "true_false" ? (
                                          choice === "True" ? (
                                            <Check className="h-4 w-4" />
                                          ) : (
                                            <X className="h-4 w-4" />
                                          )
                                        ) : (
                                          getOptionLabel(index)
                                        )}
                                      </span>
                                      <span className="min-w-0 flex-1 text-base font-semibold leading-snug text-foreground">
                                        {choice}
                                      </span>
                                      <span
                                        aria-hidden="true"
                                        className={cn(
                                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                                          active
                                            ? "border-primary bg-primary text-primary-foreground"
                                            : "border-border bg-card",
                                        )}
                                      >
                                        {active && <Check className="h-3 w-3" />}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                              <p className="mt-4 hidden text-xs text-muted-foreground sm:block">
                                Tip: press a number key to select an option.
                              </p>
                            </>
                          );
                        })()
                      )}

                      <div className="mt-10 flex items-center justify-between gap-3 border-t border-border/60 pt-6">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => goToQuestion(currentIndex - 1)}
                          disabled={currentIndex === 0}
                          className="rounded-xl font-bold text-muted-foreground"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          <span className="hidden sm:inline">Previous</span>
                        </Button>
                        <span className="hidden text-xs font-semibold text-muted-foreground sm:block">
                          {answeredCount} of {totalQuestions} answered
                        </span>
                        {currentIndex < totalQuestions - 1 ? (
                          <Button
                            type="button"
                            onClick={() => goToQuestion(currentIndex + 1)}
                            className="rounded-xl font-bold"
                          >
                            Next question
                            <ArrowRight className="h-4 w-4" />
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => setView("review")}
                            className="rounded-xl font-bold"
                          >
                            Review answers
                            <ClipboardCheck className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </article>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </main>

        {showExitConfirm && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/85 p-4 backdrop-blur-sm">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="exit-activity-title"
              aria-describedby="exit-activity-description"
              className="w-full max-w-md rounded-3xl border border-border/70 bg-card p-6 shadow-premium-xl sm:p-7"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h3
                id="exit-activity-title"
                className="mt-4 font-display text-2xl font-semibold tracking-tight text-foreground"
              >
                Leave this activity for now?
              </h3>
              <p
                id="exit-activity-description"
                className="mt-2 text-sm leading-relaxed text-muted-foreground"
              >
                Your answers stay in this browser session so you can pick up
                where you left off. Nothing is submitted until you press Submit.
              </p>
              <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  ref={keepWorkingRef}
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowExitConfirm(false);
                    globalThis.requestAnimationFrame(() => {
                      headingRef.current?.focus({ preventScroll: true });
                    });
                  }}
                  className="rounded-xl font-bold"
                >
                  Keep working
                </Button>
                <Button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl font-bold"
                >
                  Leave activity
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
