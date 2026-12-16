import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpenCheck,
  Check,
  ClipboardList,
  Loader2,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  deleteOptionalActivity,
  generateOptionalActivities,
  getAnalysisFullDetails,
  getOptionalActivities,
  getOptionalActivityAttempts,
  getOptionalActivityQuestions,
  getStudents,
  updateOptionalActivityQuestion,
  type OptionalActivity,
  type OptionalActivityAttempt,
  type OptionalActivityQuestion,
  type Student,
} from "@/lib/api-teacher";

interface ActivityTopic {
  mapping_id: number;
  topic_name: string;
  max_score: number;
  test_number: string;
}

interface ActivityDocument {
  analysis_document_id: number;
  analysis_doc_title: string;
  section_id: number | { section_id: number; section_name: string };
}

interface ActivityWithQuestions extends OptionalActivity {
  questions: OptionalActivityQuestion[];
}

interface QuestionForm {
  question_text: string;
  question_choices: string;
  correct_answer: string;
}

const getTopicId = (activity: OptionalActivity) => activity.topic;

const getStudentName = (student: Student) =>
  `${student.first_name} ${student.middle_name ? `${student.middle_name} ` : ""}${student.last_name}`.trim();

export default function RemedialActivitiesPage() {
  const { docId } = useParams<{ docId: string }>();
  const [document, setDocument] = useState<ActivityDocument | null>(null);
  const [topics, setTopics] = useState<ActivityTopic[]>([]);
  const [activities, setActivities] = useState<ActivityWithQuestions[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [attempts, setAttempts] = useState<OptionalActivityAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);
  const [questionCount, setQuestionCount] = useState(5);
  const [attemptLimit, setAttemptLimit] = useState(1);
  const [instructions, setInstructions] = useState("");
  const [editingQuestion, setEditingQuestion] = useState<OptionalActivityQuestion | null>(null);
  const [questionForm, setQuestionForm] = useState<QuestionForm>({
    question_text: "",
    question_choices: "",
    correct_answer: "",
  });
  const [savingQuestion, setSavingQuestion] = useState(false);

  const loadPage = useCallback(async () => {
    if (!docId) return;
    setLoading(true);
    setLoadError(false);
    try {
      const details = await getAnalysisFullDetails(docId);
      const loadedDocument = details.document as ActivityDocument;
      const loadedTopics = (details.topics || []) as ActivityTopic[];
      setDocument(loadedDocument);
      setTopics(loadedTopics);

      const sectionId =
        typeof loadedDocument.section_id === "number"
          ? loadedDocument.section_id
          : loadedDocument.section_id?.section_id;
      const [activityList, attemptList, studentList] = await Promise.all([
        getOptionalActivities({ analysis_document_id: Number(docId), activity_type: "remedial" }),
        getOptionalActivityAttempts({ analysis_document_id: Number(docId) }),
        sectionId ? getStudents(String(sectionId)) : Promise.resolve([]),
      ]);
      const withQuestions = await Promise.all(
        activityList.map(async (activity) => ({
          ...activity,
          questions: await getOptionalActivityQuestions(activity.optional_activity_id),
        })),
      );
      setActivities(withQuestions);
      setAttempts(attemptList);
      setStudents(studentList);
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

  const topicById = useMemo(
    () => new Map(topics.map((topic) => [topic.mapping_id, topic])),
    [topics],
  );

  const toggleTopic = (topicId: number) => {
    setSelectedTopicIds((current) =>
      current.includes(topicId)
        ? current.filter((id) => id !== topicId)
        : [...current, topicId],
    );
  };

  const generateForTopics = async (topicMappingIds: number[]) => {
    if (!docId || topicMappingIds.length === 0) return [];
    return generateOptionalActivities({
      analysis_document_id: Number(docId),
      topic_mapping_ids: topicMappingIds,
      activity_type: "remedial",
      question_count_per_topic: questionCount,
      attempt_limit: attemptLimit,
      teacher_instructions: instructions.trim() || undefined,
    });
  };

  const handleGenerate = async () => {
    if (selectedTopicIds.length === 0) {
      toast.error("Choose at least one topic to generate activities.");
      return;
    }
    setGenerating(true);
    try {
      const created = await generateForTopics(selectedTopicIds);
      toast.success(`Generated ${created.length} remedial ${created.length === 1 ? "activity" : "activities"}. Review each before sharing.`);
      setSelectedTopicIds([]);
      await loadPage();
    } catch (error) {
      console.error("Failed to generate remedial activities:", error);
      const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      toast.error(detail || "Activity generation failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerate = async (activity: ActivityWithQuestions) => {
    const hasAttempts = attempts.some(
      (attempt) => attempt.optional_activity === activity.optional_activity_id,
    );
    if (hasAttempts) {
      toast.error("Activities with learner attempts cannot be regenerated, so progress is preserved.");
      return;
    }

    setGenerating(true);
    try {
      const created = await generateForTopics([getTopicId(activity)]);
      if (created.length === 0) {
        throw new Error("The generation service returned no activities.");
      }
      await deleteOptionalActivity(activity.optional_activity_id);
      toast.success("Activity regenerated. Review the new questions before assigning it.");
      await loadPage();
    } catch (error) {
      console.error("Failed to regenerate activity:", error);
      toast.error("Could not finish regeneration. Refresh the activity list and review its current state.");
      await loadPage();
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (activity: ActivityWithQuestions) => {
    if (!globalThis.confirm(`Delete "${activity.activity_title}" and its attempts?`)) return;
    try {
      await deleteOptionalActivity(activity.optional_activity_id);
      toast.success("Activity deleted.");
      await loadPage();
    } catch (error) {
      console.error("Failed to delete activity:", error);
      toast.error("Could not delete the activity.");
    }
  };

  const openQuestionEditor = (question: OptionalActivityQuestion) => {
    setEditingQuestion(question);
    setQuestionForm({
      question_text: question.question_text,
      question_choices: (question.question_choices || []).join("\n"),
      correct_answer: question.correct_answer || "",
    });
  };

  const handleQuestionSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingQuestion) return;
    setSavingQuestion(true);
    try {
      await updateOptionalActivityQuestion(editingQuestion.question_id, {
        question_text: questionForm.question_text.trim(),
        question_choices:
          editingQuestion.question_type === "multiple_choice"
            ? questionForm.question_choices.split("\n").map((choice) => choice.trim()).filter(Boolean)
            : null,
        correct_answer: questionForm.correct_answer.trim(),
      });
      toast.success("Question saved.");
      setEditingQuestion(null);
      await loadPage();
    } catch (error) {
      console.error("Failed to save activity question:", error);
      toast.error("Could not save this question.");
    } finally {
      setSavingQuestion(false);
    }
  };

  const getActivityProgress = (activity: ActivityWithQuestions, student: Student) => {
    const studentAttempts = attempts
      .filter(
        (attempt) =>
          attempt.optional_activity === activity.optional_activity_id &&
          attempt.student === student.lrn,
      )
      .sort((a, b) => new Date(b.attempt_date).getTime() - new Date(a.attempt_date).getTime());
    const latestAttempt = studentAttempts[0];
    return { count: studentAttempts.length, latestAttempt };
  };

  if (loading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-3 h-5 w-5 animate-spin" /> Loading activities…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="py-20 text-center">
        <p className="font-bold">Remedial activities could not be loaded.</p>
        <Button variant="outline" onClick={() => void loadPage()} className="mt-4">Try again</Button>
      </div>
    );
  }

  if (!document) {
    return (
      <div className="py-20 text-center">
        <p className="font-bold">Report not found.</p>
        <Link to="/dashboard/analysis" className="mt-4 inline-block text-primary">Back to reports</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <Link to={`/dashboard/analysis/${docId}`} className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to report
          </Link>
          <p className="mb-2 text-xs font-black uppercase tracking-[0.18em] text-primary">Teacher review workspace</p>
          <h1 className="text-3xl font-black tracking-tight">{document.analysis_doc_title}</h1>
          <p className="mt-2 text-muted-foreground">Generate topic-specific remedial practice, review its answer key, and track participation.</p>
        </div>
        <Badge variant="outline" className="w-fit rounded-full px-3 py-1.5">
          <Users className="mr-2 h-3.5 w-3.5" /> {students.length} learners
        </Badge>
      </header>

      <Card className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm">
        <CardHeader className="border-b border-border/60 bg-primary/[0.03]">
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /> Generate remedial activities</CardTitle>
          <CardDescription>Each selected topic gets its own activity. Generated questions are drafts until you have reviewed them.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 p-6">
          <fieldset className="space-y-3">
            <legend className="text-sm font-bold">Select topics</legend>
            {topics.length === 0 ? (
              <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">No topic mappings are available for this report.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {topics.map((topic) => (
                  <label key={topic.mapping_id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={selectedTopicIds.includes(topic.mapping_id)}
                      onChange={() => toggleTopic(topic.mapping_id)}
                      className="mt-1 h-4 w-4 accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold">{topic.topic_name}</span>
                      <span className="text-xs text-muted-foreground">Test {topic.test_number} · {topic.max_score} points</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className="grid gap-5 md:grid-cols-[180px_180px_1fr]">
            <div className="space-y-2">
              <Label htmlFor="question-count">Questions per topic</Label>
              <Input id="question-count" type="number" min={5} max={10} value={questionCount} onChange={(event) => setQuestionCount(Math.min(10, Math.max(5, Number(event.target.value))))} />
              <p className="text-xs text-muted-foreground">Choose 5–10 questions.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="attempt-limit">Attempt limit</Label>
              <Input id="attempt-limit" type="number" min={1} max={10} value={attemptLimit} onChange={(event) => setAttemptLimit(Math.min(10, Math.max(1, Number(event.target.value))))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="teacher-instructions">Additional instructions <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <textarea
                id="teacher-instructions"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="Add context or language preferences for the generated practice."
                className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t border-border/60 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">AI-generated content should be reviewed for accuracy before learners use it.</p>
            <Button onClick={() => void handleGenerate()} disabled={generating || selectedTopicIds.length === 0} className="rounded-xl font-bold">
              {generating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              Generate for {selectedTopicIds.length || "selected"} topic{selectedTopicIds.length === 1 ? "" : "s"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-black">Review activities</h2>
            <p className="mt-1 text-sm text-muted-foreground">Edit questions and answer keys, or regenerate an activity for its topic.</p>
          </div>
          <Badge variant="secondary">{activities.length} {activities.length === 1 ? "activity" : "activities"}</Badge>
        </div>
        {activities.length === 0 ? (
          <Card className="rounded-3xl border-dashed">
            <CardContent className="flex flex-col items-center px-6 py-14 text-center">
              <BookOpenCheck className="mb-4 h-10 w-10 text-muted-foreground/50" />
              <h3 className="font-bold">No remedial activities yet</h3>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">Choose a topic above to generate a practice set tailored to learners who need more support.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-5">
            {activities.map((activity) => {
              const topic = topicById.get(activity.topic);
              const activityAttempts = attempts.filter((attempt) => attempt.optional_activity === activity.optional_activity_id);
              const possibleScore = activity.questions.reduce((total, question) => total + question.max_score, 0);
              return (
                <Card key={activity.optional_activity_id} className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm">
                  <CardHeader className="gap-4 border-b border-border/60 bg-muted/10 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-lg">{activity.activity_title}</CardTitle>
                        <Badge variant="outline">{topic?.topic_name || "Topic"}</Badge>
                      </div>
                      <CardDescription>{activity.activity_description}</CardDescription>
                      <p className="text-xs font-medium text-muted-foreground">{activity.questions.length} questions · {activityAttempts.length} attempts · {activity.attempt_limit} {activity.attempt_limit === 1 ? "attempt" : "attempts"} per learner</p>
                      {activityAttempts.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Regeneration is disabled after a learner starts so their progress is preserved.
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" onClick={() => void handleRegenerate(activity)} disabled={generating || activityAttempts.length > 0} className="rounded-lg">
                        <RefreshCw className="mr-2 h-3.5 w-3.5" /> Regenerate
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`Delete ${activity.activity_title}`} onClick={() => void handleDelete(activity)} className="text-destructive hover:text-destructive">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6 p-6">
                    {activity.questions.length === 0 ? (
                      <p className="text-sm text-muted-foreground">This activity has no questions yet.</p>
                    ) : (
                      <ol className="space-y-3">
                        {activity.questions.map((question, index) => (
                          <li key={question.question_id} className="rounded-2xl border border-border/70 p-4">
                            <div className="flex items-start justify-between gap-4">
                              <div className="space-y-2">
                                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Question {index + 1} · {question.question_type.replaceAll("_", " ")}</p>
                                <p className="font-medium">{question.question_text}</p>
                                {question.question_choices?.length ? (
                                  <ul className="flex flex-wrap gap-2">
                                    {question.question_choices.map((choice) => (
                                      <li key={choice} className="rounded-lg bg-muted px-2.5 py-1 text-xs">{choice}</li>
                                    ))}
                                  </ul>
                                ) : null}
                                <p className="text-sm text-emerald-700 dark:text-emerald-400"><span className="font-semibold">Answer key:</span> {question.correct_answer || "Not set"}</p>
                              </div>
                              <Button variant="ghost" size="icon" aria-label={`Edit question ${index + 1}`} onClick={() => openQuestionEditor(question)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}

                    <div className="border-t border-border/60 pt-5">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><ClipboardList className="h-4 w-4 text-primary" /> Learner participation</h3>
                      {students.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No learners are enrolled in this report’s section.</p>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-border/70">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Learner</TableHead>
                                <TableHead>Activity status</TableHead>
                                <TableHead className="text-right">Latest score</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {students.map((student) => {
                                const progress = getActivityProgress(activity, student);
                                const completed = progress.latestAttempt?.score !== null && progress.latestAttempt?.score !== undefined;
                                const latestScore = progress.latestAttempt?.score;
                                return (
                                  <TableRow key={student.lrn}>
                                    <TableCell className="font-medium">{getStudentName(student)}</TableCell>
                                    <TableCell>
                                      <Badge variant={completed ? "default" : "secondary"} className="font-semibold">
                                        {completed ? <><Check className="mr-1 h-3 w-3" /> Completed</> : progress.count ? "In progress" : "Not started"}
                                      </Badge>
                                      {progress.count > 0 && <span className="ml-2 text-xs text-muted-foreground">{progress.count} attempt{progress.count === 1 ? "" : "s"}</span>}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                      {latestScore !== null && latestScore !== undefined ? `${latestScore} / ${possibleScore}` : "—"}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <Dialog open={editingQuestion !== null} onOpenChange={(open) => !open && setEditingQuestion(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit question</DialogTitle>
            <DialogDescription>Review the wording, options, and correct answer before learners begin.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleQuestionSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="question-text">Question</Label>
              <textarea id="question-text" required rows={3} value={questionForm.question_text} onChange={(event) => setQuestionForm({ ...questionForm, question_text: event.target.value })} className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
            {editingQuestion?.question_type === "multiple_choice" && (
              <div className="space-y-2">
                <Label htmlFor="question-choices">Answer choices (one per line)</Label>
                <textarea id="question-choices" required rows={4} value={questionForm.question_choices} onChange={(event) => setQuestionForm({ ...questionForm, question_choices: event.target.value })} className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="question-answer">Correct answer</Label>
              <Input id="question-answer" required value={questionForm.correct_answer} onChange={(event) => setQuestionForm({ ...questionForm, correct_answer: event.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditingQuestion(null)} disabled={savingQuestion}>Cancel</Button>
              <Button type="submit" disabled={savingQuestion}>
                {savingQuestion && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save question
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
