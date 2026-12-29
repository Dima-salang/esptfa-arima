import type {
  OptionalActivityAttempt,
  OptionalActivityQuestion,
} from "@/lib/api-teacher";

export const MIN_QUESTIONS_PER_TOPIC = 5;
export const MAX_QUESTIONS_PER_TOPIC = 10;
export const DEFAULT_QUESTIONS_PER_TOPIC = 5;
export const MIN_ATTEMPT_LIMIT = 1;
export const MAX_ATTEMPT_LIMIT = 10;
export const MIN_CHOICES = 2;
export const MAX_CHOICES = 6;

export const QUESTION_TYPES: OptionalActivityQuestion["question_type"][] = [
  "multiple_choice",
  "true_false",
  "short_answer",
];

export const QUESTION_TYPE_LABELS: Record<
  OptionalActivityQuestion["question_type"],
  string
> = {
  multiple_choice: "Multiple choice",
  true_false: "True or false",
  short_answer: "Short answer",
};

export const QUESTION_TYPE_HINTS: Record<
  OptionalActivityQuestion["question_type"],
  string
> = {
  multiple_choice: "Learners pick one answer from a list of choices.",
  true_false: "Learners decide whether a statement is true or false.",
  short_answer: "Learners type a written response.",
};

export function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function getActivityMaxScore(
  questions: Pick<OptionalActivityQuestion, "max_score">[],
): number {
  return questions.reduce((total, question) => total + (Number(question.max_score) || 0), 0);
}

export function formatScore(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Number.isInteger(value) ? String(value) : Number(value.toFixed(2)).toString();
}

export function getChoiceLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

export function formatLearnerName(student: {
  first_name: string;
  middle_name?: string;
  last_name: string;
}): string {
  return `${student.first_name} ${student.middle_name ? `${student.middle_name} ` : ""}${student.last_name}`.trim();
}

export function sortAttemptsNewestFirst(
  attempts: OptionalActivityAttempt[],
): OptionalActivityAttempt[] {
  return [...attempts].sort(
    (first, second) =>
      new Date(second.attempt_date).getTime() -
      new Date(first.attempt_date).getTime(),
  );
}

export function getPendingAttempt(
  attempts: OptionalActivityAttempt[],
): OptionalActivityAttempt | undefined {
  return sortAttemptsNewestFirst(attempts).find(
    (attempt) => attempt.score === null,
  );
}

export function getBestScore(
  attempts: OptionalActivityAttempt[],
): number | null {
  const scores = attempts
    .map((attempt) => attempt.score)
    .filter((score): score is number => score !== null);
  return scores.length ? Math.max(...scores) : null;
}

export function getPercent(score: number, maxScore: number): number {
  if (maxScore <= 0) return 0;
  return Math.min(100, Math.max(0, (score / maxScore) * 100));
}

/**
 * The API returns questions newest-first. Presenting them by creation order
 * keeps numbering stable for learners and teachers as questions are added.
 */
export function sortQuestionsByPosition(
  questions: OptionalActivityQuestion[],
): OptionalActivityQuestion[] {
  return [...questions].sort(
    (first, second) => first.question_id - second.question_id,
  );
}
