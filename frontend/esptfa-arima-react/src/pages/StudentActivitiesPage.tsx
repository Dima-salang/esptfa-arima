import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Loader2,
  Play,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  getAnalysisDocuments,
  getOptionalActivities,
  getOptionalActivityAttempts,
  getOptionalActivityQuestions,
  startOptionalActivityAttempt,
  submitOptionalActivityAttempt,
  type AnalysisDocument,
  type OptionalActivity,
  type OptionalActivityAnswerInput,
  type OptionalActivityAttempt,
  type OptionalActivityQuestion,
} from "@/lib/api-teacher";

interface ActivityForStudent extends OptionalActivity {
  questions: OptionalActivityQuestion[];
}

export default function StudentActivitiesPage() {
  const [activities, setActivities] = useState<ActivityForStudent[]>([]);
  const [attempts, setAttempts] = useState<OptionalActivityAttempt[]>([]);
  const [documents, setDocuments] = useState<AnalysisDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activeActivity, setActiveActivity] = useState<ActivityForStudent | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<OptionalActivityAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [starting, setStarting] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [activityList, attemptList, documentList] = await Promise.all([
        getOptionalActivities(),
        getOptionalActivityAttempts(),
        getAnalysisDocuments(),
      ]);
      const activitiesWithQuestions = await Promise.all(
        activityList.map(async (activity) => ({
          ...activity,
          questions: await getOptionalActivityQuestions(activity.optional_activity_id),
        })),
      );
      setActivities(activitiesWithQuestions);
      setAttempts(attemptList);
      setDocuments(documentList);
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

  const documentTitles = useMemo(
    () => new Map(documents.map((document) => [document.analysis_document_id, document.analysis_doc_title])),
    [documents],
  );

  const getAttempts = (activityId: number) =>
    attempts
      .filter((attempt) => attempt.optional_activity === activityId)
      .sort((a, b) => new Date(b.attempt_date).getTime() - new Date(a.attempt_date).getTime());

  const handleStart = async (activity: ActivityForStudent) => {
    setStarting(activity.optional_activity_id);
    try {
      const existingAttempt = getAttempts(activity.optional_activity_id).find((attempt) => attempt.score === null);
      const attempt = existingAttempt || await startOptionalActivityAttempt(activity.optional_activity_id);
      setActiveActivity(activity);
      setActiveAttempt(attempt);
      setAnswers((current) => activeAttempt?.attempt_id === attempt.attempt_id ? current : {});
    } catch (error) {
      console.error("Could not start remedial activity:", error);
      const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      toast.error(detail || "Could not start this activity.");
    } finally {
      setStarting(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeActivity || !activeAttempt) return;
    const unanswered = activeActivity.questions.some((question) => !answers[question.question_id]?.trim());
    if (unanswered) {
      toast.error("Answer every question before submitting.");
      return;
    }

    const answerPayload: OptionalActivityAnswerInput[] = activeActivity.questions.map((question) => {
      const value = answers[question.question_id].trim();
      return question.question_type === "short_answer"
        ? { question_id: question.question_id, answer_text: value }
        : { question_id: question.question_id, answer_choice: value };
    });

    setSubmitting(true);
    try {
      const result = await submitOptionalActivityAttempt(activeAttempt.attempt_id, answerPayload);
      const maximum = activeActivity.questions.reduce((total, question) => total + question.max_score, 0);
      toast.success(`Activity submitted. Your score is ${result.score} out of ${maximum}.`);
      setActiveActivity(null);
      setActiveAttempt(null);
      setAnswers({});
      await loadPage();
    } catch (error) {
      console.error("Could not submit remedial activity:", error);
      const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      toast.error(detail || "Could not submit your answers. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-3 h-5 w-5 animate-spin" /> Loading your activities…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="py-20 text-center">
        <p className="font-bold">Your activities could not be loaded.</p>
        <Button variant="outline" onClick={() => void loadPage()} className="mt-4">Try again</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="rounded-2xl bg-primary/10 p-3 text-primary"><BookOpenCheck className="h-6 w-6" /></span>
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">Personal practice</p>
            <h1 className="text-3xl font-black tracking-tight">Remedial activities</h1>
          </div>
        </div>
        <p className="max-w-2xl text-muted-foreground">Practice topics selected by your teacher. Your progress and score are saved when you submit.</p>
      </header>

      {activities.length === 0 ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="flex flex-col items-center px-6 py-16 text-center">
            <ClipboardCheck className="mb-4 h-10 w-10 text-muted-foreground/50" />
            <h2 className="text-lg font-bold">Nothing to complete yet</h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">Your teacher has not assigned a remedial activity for your section. Check again later.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {activities.map((activity) => {
            const activityAttempts = getAttempts(activity.optional_activity_id);
            const latestAttempt = activityAttempts[0];
            const completed = latestAttempt?.score !== null && latestAttempt?.score !== undefined;
            const pendingAttempt = activityAttempts.find((attempt) => attempt.score === null);
            const available = Boolean(pendingAttempt) || activityAttempts.length < activity.attempt_limit;
            const reportTitle = documentTitles.get(activity.analysis_document);
            return (
              <Card key={activity.optional_activity_id} className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm">
                <CardHeader className="border-b border-border/60 bg-muted/10">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-2">
                      <CardTitle className="text-lg leading-snug">{activity.activity_title}</CardTitle>
                      <CardDescription>{activity.activity_description}</CardDescription>
                    </div>
                    <Badge variant={completed ? "default" : "secondary"} className="shrink-0">
                      {completed ? "Completed" : pendingAttempt ? "In progress" : "To do"}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5 p-6">
                  <div className="space-y-2 text-sm text-muted-foreground">
                    {reportTitle && <p className="font-semibold text-foreground">{reportTitle}</p>}
                    <p className="flex items-center gap-2"><ClipboardCheck className="h-4 w-4" /> {activity.questions.length} questions</p>
                    <p className="flex items-center gap-2"><Clock3 className="h-4 w-4" /> {activityAttempts.length} of {activity.attempt_limit} attempts used</p>
                    {completed && (
                      <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" /> Latest score: {latestAttempt.score}
                      </p>
                    )}
                  </div>
                  <Button
                    onClick={() => void handleStart(activity)}
                    disabled={!available || starting === activity.optional_activity_id || activity.questions.length === 0}
                    className="w-full rounded-xl font-bold"
                  >
                    {starting === activity.optional_activity_id ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="mr-2 h-4 w-4" />
                    )}
                    {pendingAttempt ? "Continue activity" : completed ? "Try again" : "Start activity"}
                  </Button>
                  {!available && <p className="text-center text-xs text-muted-foreground">You have used all available attempts.</p>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={activeActivity !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setActiveActivity(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {activeActivity && activeAttempt && (
            <>
              <DialogHeader>
                <DialogTitle>{activeActivity.activity_title}</DialogTitle>
                <DialogDescription>{activeActivity.activity_description} Your answers are saved when you submit.</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-6">
                {activeActivity.questions.map((question, index) => {
                  const choices = question.question_type === "true_false"
                    ? ["True", "False"]
                    : question.question_choices || [];
                  return (
                    <fieldset key={question.question_id} className="space-y-3 rounded-2xl border border-border p-4">
                      <legend className="px-1 text-xs font-black uppercase tracking-wider text-muted-foreground">
                        Question {index + 1} · {question.max_score} {question.max_score === 1 ? "point" : "points"}
                      </legend>
                      <p className="font-semibold">{question.question_text}</p>
                      {question.question_type === "short_answer" ? (
                        <div className="space-y-2">
                          <Label htmlFor={`answer-${question.question_id}`}>Your answer</Label>
                          <textarea
                            id={`answer-${question.question_id}`}
                            required
                            rows={3}
                            value={answers[question.question_id] || ""}
                            onChange={(event) => setAnswers({ ...answers, [question.question_id]: event.target.value })}
                            className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {choices.map((choice) => (
                            <label key={choice} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-sm transition-colors hover:bg-muted/40">
                              <input
                                type="radio"
                                name={`answer-${question.question_id}`}
                                required
                                checked={answers[question.question_id] === choice}
                                onChange={() => setAnswers({ ...answers, [question.question_id]: choice })}
                                className="h-4 w-4 accent-primary"
                              />
                              {choice}
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                  );
                })}
                <DialogFooter>
                  <Button type="button" variant="ghost" onClick={() => setActiveActivity(null)} disabled={submitting}>Close for now</Button>
                  <Button type="submit" disabled={submitting} className="rounded-xl">
                    {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                    Submit answers
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
