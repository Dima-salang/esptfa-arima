import {
  Check,
  KeyRound,
  ListChecks,
  Pencil,
  PenLine,
  Plus,
  ToggleLeft,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  QUESTION_TYPE_LABELS,
  formatScore,
  getChoiceLabel,
} from "@/lib/activity-utils";
import type {
  OptionalActivityQuestion,
  OptionalActivityWithQuestions,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

const QUESTION_TYPE_ICONS: Record<
  OptionalActivityQuestion["question_type"],
  typeof ListChecks
> = {
  multiple_choice: ListChecks,
  true_false: ToggleLeft,
  short_answer: PenLine,
};

interface ActivityQuestionsTabProps {
  activity: OptionalActivityWithQuestions;
  onAddQuestion: () => void;
  onEditQuestion: (question: OptionalActivityQuestion) => void;
  onDeleteQuestion: (question: OptionalActivityQuestion) => void;
}

export default function ActivityQuestionsTab({
  activity,
  onAddQuestion,
  onEditQuestion,
  onDeleteQuestion,
}: ActivityQuestionsTabProps) {
  if (activity.questions.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-3xl border border-dashed border-border/80 bg-muted/10 px-6 py-12 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ListChecks className="h-6 w-6" />
        </span>
        <h3 className="mt-4 font-display text-xl font-semibold tracking-tight text-foreground">
          This set has no questions yet
        </h3>
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Add your first question so learners can begin this activity.
        </p>
        <Button
          type="button"
          onClick={onAddQuestion}
          className="mt-5 rounded-xl font-bold"
        >
          <Plus className="h-4 w-4" />
          Add first question
        </Button>
      </div>
    );
  }

  return (
    <ol className="space-y-3">
      {activity.questions.map((question, index) => {
        const TypeIcon = QUESTION_TYPE_ICONS[question.question_type];
        const correctKey = (question.correct_answer ?? "").trim().toLowerCase();

        return (
          <li
            key={question.question_id}
            className="rounded-2xl border border-border/70 bg-background p-4 shadow-premium-sm transition-colors hover:border-primary/25 sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold tabular-nums text-primary">
                  {index + 1}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  <TypeIcon className="h-3.5 w-3.5" />
                  {QUESTION_TYPE_LABELS[question.question_type]}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  <Trophy className="h-3 w-3 text-amber-500" />
                  {formatScore(question.max_score)}{" "}
                  {question.max_score === 1 ? "pt" : "pts"}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onEditQuestion(question)}
                  aria-label={`Edit question ${index + 1}`}
                  title="Edit question"
                  className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onDeleteQuestion(question)}
                  aria-label={`Delete question ${index + 1}`}
                  title="Delete question"
                  className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <p className="mt-3 whitespace-pre-wrap text-[15px] font-semibold leading-relaxed text-foreground sm:text-base">
              {question.question_text}
            </p>

            {question.question_type === "multiple_choice" &&
            question.question_choices?.length ? (
              <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {question.question_choices.map((choice, choiceIndex) => {
                  const correct =
                    choice.trim().toLowerCase() === correctKey;
                  return (
                    <li
                      key={`${choice}-${choiceIndex}`}
                      className={cn(
                        "flex items-start gap-2 rounded-xl border px-3 py-2 text-sm",
                        correct
                          ? "border-emerald-600/25 bg-emerald-500/[0.07] font-semibold text-emerald-900 dark:text-emerald-200"
                          : "border-border/60 bg-muted/20 text-muted-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold",
                          correct
                            ? "bg-emerald-600 text-white"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {getChoiceLabel(choiceIndex)}
                      </span>
                      <span className="min-w-0 break-words">{choice}</span>
                      {correct && (
                        <Check className="ml-auto mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : question.question_type === "true_false" ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {(["True", "False"] as const).map((value) => {
                  const correct = correctKey === value.toLowerCase();
                  return (
                    <span
                      key={value}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold",
                        correct
                          ? "border-emerald-600/25 bg-emerald-500/[0.07] text-emerald-900 dark:text-emerald-200"
                          : "border-border/60 bg-muted/20 text-muted-foreground",
                      )}
                    >
                      {correct ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                      {value}
                    </span>
                  );
                })}
              </div>
            ) : null}

            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-600/15 bg-emerald-500/[0.055] px-3.5 py-2.5">
              <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-700/80 dark:text-emerald-400/80">
                  Answer key
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm font-semibold leading-relaxed text-emerald-900 dark:text-emerald-200">
                  {question.correct_answer || "Not set"}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
