import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Check,
  ListChecks,
  Loader2,
  PenLine,
  Plus,
  SquarePen,
  ToggleLeft,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_CHOICES,
  MIN_CHOICES,
  QUESTION_TYPES,
  QUESTION_TYPE_HINTS,
  QUESTION_TYPE_LABELS,
  formatScore,
} from "@/lib/activity-utils";
import type {
  OptionalActivityQuestion,
  OptionalActivityQuestionInput,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

interface QuestionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityTitle: string;
  /** Pass a question to edit it, or null to create a new one. */
  question: OptionalActivityQuestion | null;
  /** Resolve with an error message to keep the dialog open, or null on success. */
  onSave: (
    questionId: number | null,
    input: OptionalActivityQuestionInput,
  ) => Promise<string | null>;
}

interface FormErrors {
  questionText?: string;
  points?: string;
  choices?: string;
  correctAnswer?: string;
  form?: string;
}

type QuestionType = OptionalActivityQuestion["question_type"];

const TYPE_ICONS: Record<QuestionType, typeof ListChecks> = {
  multiple_choice: ListChecks,
  true_false: ToggleLeft,
  short_answer: PenLine,
};

const getOptionLabel = (index: number) => String.fromCharCode(65 + index);

const ensureChoices = (choices: string[] | null | undefined): string[] => {
  const source = Array.isArray(choices)
    ? choices.filter((choice): choice is string => typeof choice === "string")
    : [];
  const result = [...source];
  while (result.length < MIN_CHOICES) result.push("");
  return result;
};

export default function QuestionEditorDialog({
  open,
  onOpenChange,
  activityTitle,
  question,
  onSave,
}: QuestionEditorDialogProps) {
  const [questionType, setQuestionType] =
    useState<QuestionType>("multiple_choice");
  const [questionText, setQuestionText] = useState("");
  const [points, setPoints] = useState("1");
  const [choices, setChoices] = useState<string[]>(["", ""]);
  const [correctChoiceIndex, setCorrectChoiceIndex] = useState(0);
  const [answerText, setAnswerText] = useState("True");
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initialType: QuestionType =
      question?.question_type ?? "multiple_choice";
    const initialChoices = ensureChoices(
      initialType === "multiple_choice"
        ? question?.question_choices
        : null,
    );
    const existingAnswer = (question?.correct_answer ?? "").trim();

    setQuestionType(initialType);
    setQuestionText(question?.question_text ?? "");
    setPoints(question ? formatScore(question.max_score) : "1");
    setChoices(initialChoices);
    setCorrectChoiceIndex(
      initialType === "multiple_choice"
        ? question
          ? initialChoices.findIndex(
              (choice) =>
                choice.trim().toLowerCase() === existingAnswer.toLowerCase(),
            )
          : 0
        : -1,
    );
    setAnswerText(
      initialType === "true_false"
        ? existingAnswer.toLowerCase() === "false"
          ? "False"
          : "True"
        : initialType === "short_answer"
          ? question?.correct_answer ?? ""
          : "True",
    );
    setErrors({});
  }, [open, question]);

  const isEditing = question !== null;
  const headerLabel = isEditing ? "Edit question" : "Add question";
  const choiceErrorDescription =
    [
      errors.choices ? "question-choices-error" : null,
      errors.correctAnswer ? "question-correct-answer-error" : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const clearErrors = (...keys: (keyof FormErrors)[]) => {
    setErrors((current) => {
      const next = { ...current, form: undefined };
      for (const key of keys) next[key] = undefined;
      return next;
    });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return;
    onOpenChange(nextOpen);
  };

  const changeType = (nextType: QuestionType) => {
    if (nextType === questionType) return;
    setErrors({});

    if (nextType === "true_false") {
      setAnswerText(answerText.trim().toLowerCase() === "false" ? "False" : "True");
    } else if (nextType === "short_answer") {
      if (questionType !== "short_answer") setAnswerText("");
    } else {
      const matchIndex = choices.findIndex(
        (choice) =>
          choice.trim() !== "" &&
          choice.trim().toLowerCase() === answerText.trim().toLowerCase(),
      );
      setCorrectChoiceIndex(matchIndex);
    }
    setQuestionType(nextType);
  };

  const updateChoice = (index: number, value: string) => {
    setChoices((current) =>
      current.map((choice, choiceIndex) =>
        choiceIndex === index ? value : choice,
      ),
    );
    clearErrors("choices");
  };

  const addChoice = () => {
    if (choices.length >= MAX_CHOICES) return;
    setChoices((current) => [...current, ""]);
    clearErrors("choices");
  };

  const removeChoice = (index: number) => {
    if (choices.length <= MIN_CHOICES) return;
    setChoices((current) =>
      current.filter((_, choiceIndex) => choiceIndex !== index),
    );
    setCorrectChoiceIndex((current) => {
      if (current === index) return -1;
      if (current > index) return current - 1;
      return current;
    });
    clearErrors("choices");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const nextErrors: FormErrors = {};
    const trimmedText = questionText.trim();
    const numericPoints =
      points.trim() === "" ? Number.NaN : Number(points);

    if (!trimmedText) {
      nextErrors.questionText = "Write the question text.";
    }
    if (
      !Number.isFinite(numericPoints) ||
      numericPoints < 0.01 ||
      numericPoints > 1000
    ) {
      nextErrors.points = "Enter points between 0.01 and 1000.";
    }

    let trimmedChoices: string[] | null = null;
    let correctAnswer = "";

    if (questionType === "multiple_choice") {
      trimmedChoices = choices.map((choice) => choice.trim());
      if (trimmedChoices.some((choice) => !choice)) {
        nextErrors.choices = "Fill in every answer choice or remove the empty ones.";
      } else {
        const normalized = trimmedChoices.map((choice) => choice.toLowerCase());
        if (new Set(normalized).size !== normalized.length) {
          nextErrors.choices = "Each answer choice must be unique.";
        }
      }
      if (
        correctChoiceIndex < 0 ||
        correctChoiceIndex >= choices.length ||
        !choices[correctChoiceIndex]?.trim()
      ) {
        nextErrors.correctAnswer = "Select the correct answer choice.";
      } else {
        correctAnswer = choices[correctChoiceIndex].trim();
      }
    } else if (questionType === "true_false") {
      correctAnswer = answerText === "False" ? "False" : "True";
    } else {
      correctAnswer = answerText.trim();
      if (!correctAnswer) {
        nextErrors.correctAnswer = "Add the expected answer for this question.";
      }
    }

    setErrors(nextErrors);
    if (
      nextErrors.questionText ||
      nextErrors.points ||
      nextErrors.choices ||
      nextErrors.correctAnswer
    ) {
      return;
    }

    setPending(true);
    try {
      const errorMessage = await onSave(question?.question_id ?? null, {
        question_type: questionType,
        question_text: trimmedText,
        question_choices: trimmedChoices,
        correct_answer: correctAnswer,
        max_score: Number(numericPoints.toFixed(2)),
      });
      if (errorMessage) {
        setErrors({ form: errorMessage });
      } else {
        onOpenChange(false);
      }
    } catch (error) {
      console.error("Unexpected error saving question:", error);
      setErrors({ form: "Could not save this question. Please try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden border-border/70 p-0 sm:max-w-2xl sm:rounded-3xl">
        <div className="relative shrink-0 overflow-hidden border-b border-border/60 bg-muted/20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-grid opacity-35 [mask-image:linear-gradient(to_left,black,transparent)]"
          />
          <DialogHeader className="relative space-y-2 p-6 pr-12 sm:p-7 sm:pr-12">
            <div className="flex items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <SquarePen className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                  {isEditing ? "Question editor" : "New question"}
                </p>
                <DialogTitle className="mt-0.5 font-display text-2xl font-semibold tracking-tight">
                  {headerLabel}
                </DialogTitle>
              </div>
            </div>
            <DialogDescription className="text-sm leading-relaxed">
              {isEditing
                ? "Refine the wording, type, points, or answer key for "
                : "Add a new question to "}
              <span className="font-semibold text-foreground">
                {activityTitle}
              </span>
              .
            </DialogDescription>
          </DialogHeader>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6 sm:p-7">
            <div
              role="radiogroup"
              aria-labelledby="question-type-label"
              className="space-y-3"
            >
              <p
                id="question-type-label"
                className="text-sm font-bold text-foreground"
              >
                Question type
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {QUESTION_TYPES.map((type) => {
                  const Icon = TYPE_ICONS[type];
                  const checked = questionType === type;
                  return (
                    <label
                      key={type}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-2xl border p-3 transition-all focus-within:ring-2 focus-within:ring-ring",
                        checked
                          ? "border-primary bg-primary/[0.055] shadow-[0_0_0_1px_var(--primary)]"
                          : "border-border/80 bg-background hover:border-primary/35 hover:bg-muted/30",
                      )}
                    >
                      <input
                        type="radio"
                        name="question-editor-type"
                        value={type}
                        checked={checked}
                        onChange={() => changeType(type)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors",
                          checked
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-bold leading-tight text-foreground">
                        {QUESTION_TYPE_LABELS[type]}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {QUESTION_TYPE_HINTS[questionType]}
              </p>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="question-editor-text"
                className="text-sm font-bold text-foreground"
              >
                Question
              </Label>
              <Textarea
                id="question-editor-text"
                value={questionText}
                onChange={(event) => {
                  setQuestionText(event.target.value);
                  clearErrors("questionText");
                }}
                rows={3}
                placeholder="Write the question exactly as learners should see it."
                aria-invalid={errors.questionText ? true : undefined}
                aria-describedby={
                  errors.questionText
                    ? "question-editor-text-error"
                    : undefined
                }
                className="min-h-24 resize-y rounded-2xl text-base leading-relaxed"
              />
              {errors.questionText && (
                <p
                  id="question-editor-text-error"
                  role="alert"
                  className="text-xs font-semibold text-destructive"
                >
                  {errors.questionText}
                </p>
              )}
            </div>

            {questionType === "multiple_choice" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      Answer choices
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Select the circle beside the correct answer.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addChoice}
                    disabled={choices.length >= MAX_CHOICES}
                    className="h-8 rounded-xl font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add choice
                  </Button>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Correct answer choice"
                  aria-describedby={choiceErrorDescription}
                  className="space-y-2.5"
                >
                  {choices.map((choice, index) => {
                    const isCorrect = correctChoiceIndex === index;
                    const letter = getOptionLabel(index);
                    return (
                      <div
                        key={index}
                        className={cn(
                          "flex items-center gap-2.5 rounded-2xl border p-2 pl-2.5 transition-colors",
                          isCorrect
                            ? "border-primary/50 bg-primary/[0.04]"
                            : "border-border/70 bg-background",
                        )}
                      >
                        <label
                          className={cn(
                            "flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border text-xs font-bold transition-all focus-within:ring-2 focus-within:ring-ring",
                            isCorrect
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-muted/40 text-muted-foreground hover:border-primary/50 hover:text-foreground",
                          )}
                        >
                          <input
                            type="radio"
                            name="question-editor-correct-choice"
                            value={index}
                            checked={isCorrect}
                            onChange={() => {
                              setCorrectChoiceIndex(index);
                              clearErrors("correctAnswer");
                            }}
                            aria-label={`Mark choice ${letter} as the correct answer`}
                            className="sr-only"
                          />
                          {isCorrect ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            letter
                          )}
                        </label>
                        <Input
                          value={choice}
                          onChange={(event) =>
                            updateChoice(index, event.target.value)
                          }
                          placeholder={`Choice ${letter}`}
                          aria-label={`Choice ${letter} text`}
                          aria-invalid={Boolean(errors.choices) || undefined}
                          className="h-9 rounded-xl border-border/70 bg-background"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeChoice(index)}
                          disabled={choices.length <= MIN_CHOICES}
                          aria-label={`Remove choice ${letter}`}
                          className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:text-destructive disabled:opacity-25"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>

                {errors.choices && (
                  <p
                    id="question-choices-error"
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-semibold text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {errors.choices}
                  </p>
                )}
                {errors.correctAnswer && (
                  <p
                    id="question-correct-answer-error"
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-semibold text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {errors.correctAnswer}
                  </p>
                )}
              </div>
            ) : questionType === "true_false" ? (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-bold text-foreground">
                    Correct answer
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Learners will choose between True and False.
                  </p>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Correct true or false answer"
                  className="grid grid-cols-2 gap-2.5"
                >
                  {(["True", "False"] as const).map((value) => {
                    const checked = answerText === value;
                    return (
                      <label
                        key={value}
                        className={cn(
                          "flex cursor-pointer items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition-all focus-within:ring-2 focus-within:ring-ring",
                          checked
                            ? value === "True"
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-premium-sm"
                              : "border-destructive bg-destructive text-white shadow-premium-sm"
                            : "border-border/80 bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        <input
                          type="radio"
                          name="question-editor-true-false"
                          value={value}
                          checked={checked}
                          onChange={() => {
                            setAnswerText(value);
                            clearErrors("correctAnswer");
                          }}
                          className="sr-only"
                        />
                        {value === "True" ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <X className="h-4 w-4" />
                        )}
                        {value}
                      </label>
                    );
                  })}
                </div>
                {errors.correctAnswer && (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-semibold text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {errors.correctAnswer}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Label
                  htmlFor="question-editor-short-answer"
                  className="text-sm font-bold text-foreground"
                >
                  Expected answer
                </Label>
                <Textarea
                  id="question-editor-short-answer"
                  value={answerText}
                  onChange={(event) => {
                    setAnswerText(event.target.value);
                    clearErrors("correctAnswer");
                  }}
                  rows={2}
                  placeholder="Type the expected response."
                  aria-invalid={errors.correctAnswer ? true : undefined}
                  aria-describedby={
                    errors.correctAnswer
                      ? "question-correct-answer-error"
                      : "question-short-answer-hint"
                  }
                  className="min-h-16 resize-y rounded-2xl"
                />
                {errors.correctAnswer ? (
                  <p
                    id="question-correct-answer-error"
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-semibold text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {errors.correctAnswer}
                  </p>
                ) : (
                  <p
                    id="question-short-answer-hint"
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    Responses are marked correct when they match this key,
                    ignoring capitalisation and extra spaces at the ends.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label
                htmlFor="question-editor-points"
                className="text-sm font-bold text-foreground"
              >
                Points
              </Label>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  id="question-editor-points"
                  type="number"
                  inputMode="decimal"
                  min={0.25}
                  max={1000}
                  step={0.5}
                  value={points}
                  onChange={(event) => {
                    setPoints(event.target.value);
                    clearErrors("points");
                  }}
                  aria-invalid={errors.points ? true : undefined}
                  aria-describedby={
                    errors.points ? "question-points-error" : undefined
                  }
                  className="h-10 w-28 rounded-xl text-center font-bold tabular-nums"
                />
                <span className="text-xs text-muted-foreground">
                  points awarded for a correct answer
                </span>
              </div>
              {errors.points && (
                <p
                  id="question-points-error"
                  role="alert"
                  className="text-xs font-semibold text-destructive"
                >
                  {errors.points}
                </p>
              )}
            </div>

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
              disabled={pending}
              className="rounded-xl font-bold"
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              {pending
                ? "Saving…"
                : isEditing
                  ? "Save question"
                  : "Add question"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
