import { Check, Clock3, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatLearnerName,
  formatScore,
  getBestScore,
  getPendingAttempt,
} from "@/lib/activity-utils";
import type {
  OptionalActivityAttempt,
  OptionalActivityWithQuestions,
  Student,
} from "@/lib/api-teacher";
import { cn } from "@/lib/utils";

type LearnerStatus = "completed" | "in_progress" | "not_started";

const LEARNER_STATUS_META: Record<
  LearnerStatus,
  { label: string; badgeClass: string }
> = {
  completed: {
    label: "Completed",
    badgeClass:
      "border-emerald-600/20 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  },
  in_progress: {
    label: "In progress",
    badgeClass:
      "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  not_started: {
    label: "Not started",
    badgeClass: "border-border bg-background text-muted-foreground",
  },
};

interface ActivityParticipationTabProps {
  activity: OptionalActivityWithQuestions;
  students: Student[];
  attemptsByStudent: Map<string, OptionalActivityAttempt[]>;
  maxScore: number;
}

export default function ActivityParticipationTab({
  activity,
  students,
  attemptsByStudent,
  maxScore,
}: ActivityParticipationTabProps) {
  if (students.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-3xl border border-dashed border-border/80 bg-muted/10 px-6 py-12 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Users className="h-6 w-6" />
        </span>
        <h3 className="mt-4 font-display text-xl font-semibold tracking-tight text-foreground">
          No learners in this section
        </h3>
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Enroll learners in this report&apos;s section to track who starts and
          completes the activity.
        </p>
      </div>
    );
  }

  const learnerRows = students.map((student) => {
    const studentAttempts = attemptsByStudent.get(student.lrn) ?? [];
    const pendingAttempt = getPendingAttempt(studentAttempts);
    const completedStudentAttempts = studentAttempts.filter(
      (attempt) => attempt.score !== null,
    );
    const status: LearnerStatus = pendingAttempt
      ? "in_progress"
      : completedStudentAttempts.length > 0
        ? "completed"
        : "not_started";

    return {
      student,
      attempts: studentAttempts,
      latestAttempt: studentAttempts[0],
      bestScore: getBestScore(studentAttempts),
      status,
    };
  });

  const completedCount = learnerRows.filter(
    (row) => row.status === "completed",
  ).length;
  const inProgressCount = learnerRows.filter(
    (row) => row.status === "in_progress",
  ).length;
  const notStartedCount = learnerRows.filter(
    (row) => row.status === "not_started",
  ).length;

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 rounded-full px-3 py-1 font-bold",
            LEARNER_STATUS_META.completed.badgeClass,
          )}
        >
          <Check className="h-3.5 w-3.5" />
          {completedCount} completed
        </Badge>
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 rounded-full px-3 py-1 font-bold",
            LEARNER_STATUS_META.in_progress.badgeClass,
          )}
        >
          <Clock3 className="h-3.5 w-3.5" />
          {inProgressCount} in progress
        </Badge>
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 rounded-full px-3 py-1 font-bold",
            LEARNER_STATUS_META.not_started.badgeClass,
          )}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-current"
          />
          {notStartedCount} not started
        </Badge>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border/70">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/25 hover:bg-muted/25">
              <TableHead className="h-11 px-4 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                Learner
              </TableHead>
              <TableHead className="h-11 px-4 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                Status
              </TableHead>
              <TableHead className="h-11 px-4 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                Attempts
              </TableHead>
              <TableHead className="h-11 px-4 text-right text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                Latest score
              </TableHead>
              <TableHead className="h-11 px-4 text-right text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                Best
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {learnerRows.map((row) => {
              const statusMeta = LEARNER_STATUS_META[row.status];
              const latestScore = row.latestAttempt?.score;
              return (
                <TableRow key={row.student.lrn}>
                  <TableCell className="px-4 py-3">
                    <p className="font-bold text-foreground">
                      {formatLearnerName(row.student)}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                      LRN {row.student.lrn}
                    </p>
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        "gap-1.5 rounded-full font-bold",
                        statusMeta.badgeClass,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-current"
                      />
                      {statusMeta.label}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-sm font-semibold tabular-nums text-foreground">
                    {row.attempts.length}
                    <span className="font-medium text-muted-foreground">
                      {" "}
                      / {activity.attempt_limit}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right text-sm tabular-nums">
                    {latestScore !== null && latestScore !== undefined ? (
                      <>
                        <span className="font-bold text-foreground">
                          {formatScore(latestScore)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          / {formatScore(maxScore)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right text-sm font-semibold tabular-nums text-muted-foreground">
                    {row.bestScore !== null ? formatScore(row.bestScore) : "—"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
