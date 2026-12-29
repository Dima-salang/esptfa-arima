import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Loader2, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import NumberField from "@/components/activities/NumberField";
import {
  MAX_ATTEMPT_LIMIT,
  MIN_ATTEMPT_LIMIT,
} from "@/lib/activity-utils";
import type {
  OptionalActivityDetailsInput,
  OptionalActivityWithQuestions,
} from "@/lib/api-teacher";

interface ActivityDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activity: OptionalActivityWithQuestions | null;
  attemptsUsed: number;
  /** Resolve with an error message to keep the dialog open, or null on success. */
  onSave: (
    activityId: number,
    input: OptionalActivityDetailsInput,
  ) => Promise<string | null>;
}

interface FormErrors {
  title?: string;
  description?: string;
  attemptLimit?: string;
  form?: string;
}

export default function ActivityDetailsDialog({
  open,
  onOpenChange,
  activity,
  attemptsUsed,
  onSave,
}: ActivityDetailsDialogProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attemptLimit, setAttemptLimit] = useState("1");
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open || !activity) return;
    setTitle(activity.activity_title);
    setDescription(activity.activity_description ?? "");
    setAttemptLimit(String(activity.attempt_limit));
    setErrors({});
  }, [activity, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return;
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activity || pending) return;

    const nextErrors: FormErrors = {};
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const parsedAttemptLimit =
      attemptLimit.trim() === "" ? Number.NaN : Number(attemptLimit);

    if (!trimmedTitle) {
      nextErrors.title = "Give this activity a clear title.";
    } else if (trimmedTitle.length > 100) {
      nextErrors.title = "Keep the title to 100 characters or fewer.";
    }
    if (!trimmedDescription) {
      nextErrors.description =
        "Add a short description so learners know what they are practicing.";
    }
    if (
      !Number.isInteger(parsedAttemptLimit) ||
      parsedAttemptLimit < MIN_ATTEMPT_LIMIT ||
      parsedAttemptLimit > MAX_ATTEMPT_LIMIT
    ) {
      nextErrors.attemptLimit = `Enter a number from ${MIN_ATTEMPT_LIMIT} to ${MAX_ATTEMPT_LIMIT}.`;
    }

    setErrors(nextErrors);
    if (
      nextErrors.title ||
      nextErrors.description ||
      nextErrors.attemptLimit ||
      !Number.isInteger(parsedAttemptLimit)
    ) {
      return;
    }

    setPending(true);
    try {
      const errorMessage = await onSave(activity.optional_activity_id, {
        activity_title: trimmedTitle,
        activity_description: trimmedDescription,
        attempt_limit: parsedAttemptLimit,
      });
      if (errorMessage) {
        setErrors({ form: errorMessage });
      } else {
        onOpenChange(false);
      }
    } catch (error) {
      console.error("Unexpected error saving activity details:", error);
      setErrors({
        form: "Could not save activity details. Please try again.",
      });
    } finally {
      setPending(false);
    }
  };

  const parsedLimit = Number(attemptLimit);
  const limitBelowRecordedAttempts =
    Number.isInteger(parsedLimit) && attemptsUsed > 0 && parsedLimit < attemptsUsed;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden border-border/70 p-0 sm:max-w-lg sm:rounded-3xl">
        <div className="relative shrink-0 border-b border-border/60 bg-muted/20 p-6 pr-12 sm:p-7 sm:pr-12">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <PencilLine className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                Activity details
              </p>
              <DialogTitle className="mt-0.5 font-display text-2xl font-semibold tracking-tight">
                Edit activity details
              </DialogTitle>
            </div>
          </div>
          <DialogDescription className="mt-3 text-sm leading-relaxed">
            Update the title, learner-facing description, and how many times
            this set may be submitted.
          </DialogDescription>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 sm:p-7">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label
                  htmlFor="activity-title"
                  className="text-sm font-bold text-foreground"
                >
                  Title
                </Label>
                <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                  {title.length} / 100
                </span>
              </div>
              <Input
                id="activity-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setErrors((current) => ({
                    ...current,
                    title: undefined,
                    form: undefined,
                  }));
                }}
                maxLength={100}
                placeholder="e.g. Equivalent fractions practice"
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errors.title ? "activity-title-error" : undefined}
                className="h-11 rounded-xl"
              />
              {errors.title && (
                <p
                  id="activity-title-error"
                  role="alert"
                  className="text-xs font-semibold text-destructive"
                >
                  {errors.title}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="activity-description"
                className="text-sm font-bold text-foreground"
              >
                Description
              </Label>
              <Textarea
                id="activity-description"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setErrors((current) => ({
                    ...current,
                    description: undefined,
                    form: undefined,
                  }));
                }}
                rows={4}
                placeholder="Explain what learners will practice in one or two sentences."
                aria-invalid={errors.description ? true : undefined}
                aria-describedby={
                  errors.description ? "activity-description-error" : undefined
                }
                className="min-h-28 resize-y rounded-2xl"
              />
              {errors.description && (
                <p
                  id="activity-description-error"
                  role="alert"
                  className="text-xs font-semibold text-destructive"
                >
                  {errors.description}
                </p>
              )}
            </div>

            <NumberField
              id="activity-attempt-limit"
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
              hint="How many times each learner may submit this set."
              error={errors.attemptLimit}
            />

            {limitBelowRecordedAttempts && (
              <p className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {attemptsUsed} learner{" "}
                {attemptsUsed === 1 ? "attempt is" : "attempts are"} already
                recorded. Lowering the limit stops new attempts but keeps
                existing results.
              </p>
            )}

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
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
