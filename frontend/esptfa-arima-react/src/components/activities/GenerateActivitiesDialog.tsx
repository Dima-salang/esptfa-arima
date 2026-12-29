import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import NumberField from "@/components/activities/NumberField";
import {
  DEFAULT_QUESTIONS_PER_TOPIC,
  MAX_ATTEMPT_LIMIT,
  MAX_QUESTIONS_PER_TOPIC,
  MIN_ATTEMPT_LIMIT,
  MIN_QUESTIONS_PER_TOPIC,
  formatScore,
} from "@/lib/activity-utils";
import { cn } from "@/lib/utils";

export interface ActivityTopic {
  mapping_id: number;
  topic_name: string;
  max_score: number;
  test_number: string;
}

export interface GenerateActivitiesInput {
  topicMappingIds: number[];
  questionCount: number;
  attemptLimit: number;
  instructions: string;
}

interface GenerateActivitiesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topics: ActivityTopic[];
  activityCountByTopic: Map<number, number>;
  /** Resolve with an error message to keep the dialog open, or null on success. */
  onGenerate: (input: GenerateActivitiesInput) => Promise<string | null>;
}

interface FormErrors {
  topics?: string;
  questionCount?: string;
  attemptLimit?: string;
  form?: string;
}

const parseWholeNumber = (value: string): number | null => {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
};

export default function GenerateActivitiesDialog({
  open,
  onOpenChange,
  topics,
  activityCountByTopic,
  onGenerate,
}: GenerateActivitiesDialogProps) {
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);
  const [questionCount, setQuestionCount] = useState(
    String(DEFAULT_QUESTIONS_PER_TOPIC),
  );
  const [attemptLimit, setAttemptLimit] = useState("1");
  const [instructions, setInstructions] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedTopicIds([]);
    setQuestionCount(String(DEFAULT_QUESTIONS_PER_TOPIC));
    setAttemptLimit("1");
    setInstructions("");
    setErrors({});
  }, [open]);

  const allSelected = useMemo(
    () =>
      topics.length > 0 &&
      topics.every((topic) => selectedTopicIds.includes(topic.mapping_id)),
    [selectedTopicIds, topics],
  );

  const toggleTopic = (topicId: number) => {
    setSelectedTopicIds((current) =>
      current.includes(topicId)
        ? current.filter((id) => id !== topicId)
        : [...current, topicId],
    );
    setErrors((current) => ({
      ...current,
      topics: undefined,
      form: undefined,
    }));
  };

  const toggleAllTopics = () => {
    setSelectedTopicIds(
      allSelected ? [] : topics.map((topic) => topic.mapping_id),
    );
    setErrors((current) => ({ ...current, topics: undefined, form: undefined }));
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return;
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const nextErrors: FormErrors = {};
    const parsedQuestionCount = parseWholeNumber(questionCount);
    const parsedAttemptLimit = parseWholeNumber(attemptLimit);

    if (selectedTopicIds.length === 0) {
      nextErrors.topics = "Choose at least one topic to generate activities.";
    }
    if (
      parsedQuestionCount === null ||
      parsedQuestionCount < MIN_QUESTIONS_PER_TOPIC ||
      parsedQuestionCount > MAX_QUESTIONS_PER_TOPIC
    ) {
      nextErrors.questionCount = `Enter a number from ${MIN_QUESTIONS_PER_TOPIC} to ${MAX_QUESTIONS_PER_TOPIC}.`;
    }
    if (
      parsedAttemptLimit === null ||
      parsedAttemptLimit < MIN_ATTEMPT_LIMIT ||
      parsedAttemptLimit > MAX_ATTEMPT_LIMIT
    ) {
      nextErrors.attemptLimit = `Enter a number from ${MIN_ATTEMPT_LIMIT} to ${MAX_ATTEMPT_LIMIT}.`;
    }

    setErrors(nextErrors);
    if (
      nextErrors.topics ||
      nextErrors.questionCount ||
      nextErrors.attemptLimit ||
      parsedQuestionCount === null ||
      parsedAttemptLimit === null
    ) {
      return;
    }

    setPending(true);
    try {
      const errorMessage = await onGenerate({
        topicMappingIds: selectedTopicIds,
        questionCount: parsedQuestionCount,
        attemptLimit: parsedAttemptLimit,
        instructions: instructions.trim(),
      });
      if (errorMessage) {
        setErrors({ form: errorMessage });
      } else {
        onOpenChange(false);
      }
    } catch (error) {
      console.error("Unexpected generation error:", error);
      setErrors({
        form: "Activity generation failed unexpectedly. Please try again.",
      });
    } finally {
      setPending(false);
    }
  };

  const selectedCount = selectedTopicIds.length;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden border-border/70 p-0 sm:max-w-2xl sm:rounded-3xl">
        <div className="relative shrink-0 overflow-hidden border-b border-border/60 bg-muted/20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-grid opacity-40 [mask-image:linear-gradient(to_left,black,transparent)]"
          />
          <DialogHeader className="relative space-y-2 p-6 pr-12 sm:p-7 sm:pr-12">
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <WandSparkles className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                  AI-assisted
                </p>
                <DialogTitle className="mt-0.5 font-display text-2xl font-semibold tracking-tight">
                  Generate remedial activities
                </DialogTitle>
              </div>
            </div>
            <DialogDescription className="text-sm leading-relaxed">
              Each selected topic becomes its own practice set. Review the
              generated questions and answer keys before learners begin.
            </DialogDescription>
          </DialogHeader>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6 sm:p-7">
            <div role="group" aria-labelledby="topics-label" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p id="topics-label" className="text-sm font-bold text-foreground">
                  Topics
                  <span className="ml-2 font-medium text-muted-foreground">
                    Pick one or more
                  </span>
                </p>
                {topics.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAllTopics}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {allSelected ? "Clear selection" : "Select all topics"}
                  </button>
                )}
              </div>

              {topics.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-5 text-sm text-muted-foreground">
                  No topic mappings are available for this report yet.
                </p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {topics.map((topic) => {
                    const checked = selectedTopicIds.includes(topic.mapping_id);
                    const existingCount =
                      activityCountByTopic.get(topic.mapping_id) ?? 0;
                    return (
                      <label
                        key={topic.mapping_id}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-all focus-within:ring-2 focus-within:ring-ring",
                          checked
                            ? "border-primary bg-primary/[0.055] shadow-[0_0_0_1px_var(--primary)]"
                            : "border-border/80 bg-background hover:border-primary/35 hover:bg-muted/30",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTopic(topic.mapping_id)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card",
                          )}
                        >
                          {checked && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold leading-snug text-foreground">
                              {topic.topic_name}
                            </span>
                            {existingCount > 0 && (
                              <Badge
                                variant="secondary"
                                className="rounded-full px-2 py-0 text-[10px] font-bold text-muted-foreground"
                              >
                                {existingCount}{" "}
                                {existingCount === 1 ? "set" : "sets"}
                              </Badge>
                            )}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Test {topic.test_number} ·{" "}
                            {formatScore(topic.max_score)} pts
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              {errors.topics && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-semibold text-destructive"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {errors.topics}
                </p>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                id="generate-question-count"
                label="Questions per topic"
                value={questionCount}
                onValueChange={(value) => {
                  setQuestionCount(value);
                  setErrors((current) => ({
                    ...current,
                    questionCount: undefined,
                    form: undefined,
                  }));
                }}
                min={MIN_QUESTIONS_PER_TOPIC}
                max={MAX_QUESTIONS_PER_TOPIC}
                hint={`${MIN_QUESTIONS_PER_TOPIC}–${MAX_QUESTIONS_PER_TOPIC} questions per practice set.`}
                error={errors.questionCount}
              />
              <NumberField
                id="generate-attempt-limit"
                label="Attempt limit"
                value={attemptLimit}
                onValueChange={(value) => {
                  setAttemptLimit(value);
                  setErrors((current) => ({
                    ...current,
                    attemptLimit: undefined,
                    form: undefined,
                  }));
                }}
                min={MIN_ATTEMPT_LIMIT}
                max={MAX_ATTEMPT_LIMIT}
                hint="How many times each learner may submit."
                error={errors.attemptLimit}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label
                  htmlFor="generate-instructions"
                  className="text-sm font-bold text-foreground"
                >
                  Additional instructions
                  <span className="ml-1.5 font-medium text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                  {instructions.length} / 1000
                </span>
              </div>
              <Textarea
                id="generate-instructions"
                value={instructions}
                onChange={(event) => {
                  setInstructions(event.target.value);
                  setErrors((current) => ({ ...current, form: undefined }));
                }}
                maxLength={1000}
                rows={3}
                placeholder="Add context, difficulty cues, or language preferences for the generated practice."
                className="min-h-24 resize-y rounded-2xl"
              />
            </div>

            <p className="flex items-start gap-2.5 rounded-2xl border border-border/70 bg-muted/25 p-3.5 text-xs leading-relaxed text-muted-foreground">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              Generated content is a draft. Check question accuracy and answer
              keys before sharing the activity with learners.
            </p>

            {errors.form && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="font-semibold leading-relaxed">{errors.form}</p>
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border/60 bg-muted/15 px-6 py-4 sm:space-x-0 sm:px-7">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
              className="rounded-xl font-bold"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || topics.length === 0}
              className="rounded-xl font-bold"
            >
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {pending
                ? "Generating…"
                : selectedCount > 0
                  ? `Generate for ${selectedCount} ${selectedCount === 1 ? "topic" : "topics"}`
                  : "Generate activities"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
