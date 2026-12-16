import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getAnalysisDocuments,
  getOptionalActivities,
  getOptionalActivityAttempts,
  getStudents,
  type AnalysisDocument,
  type OptionalActivity,
  type OptionalActivityAttempt,
  type Student,
} from "@/lib/api-teacher";

interface ActivitySummary {
  activity: OptionalActivity;
  document: AnalysisDocument;
  studentCount: number;
  startedCount: number;
  completedCount: number;
  notStartedNames: string[];
}

const getSectionId = (document: AnalysisDocument) =>
  typeof document.section_id === "number"
    ? document.section_id
    : document.section_id?.section_id;

const getStudentName = (student: Student) =>
  `${student.first_name} ${student.middle_name ? `${student.middle_name} ` : ""}${student.last_name}`.trim();

export default function RemedialActivityOverview() {
  const [summaries, setSummaries] = useState<ActivitySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const loadSummaries = async () => {
      setLoadError(false);
      try {
        const [documents, activities, attempts] = await Promise.all([
          getAnalysisDocuments(),
          getOptionalActivities({ activity_type: "remedial" }),
          getOptionalActivityAttempts(),
        ]);
        const documentsById = new Map<number, AnalysisDocument>(
          documents.map((document: AnalysisDocument) => [document.analysis_document_id, document]),
        );
        const sectionIds = Array.from(
          new Set(
            activities
              .map((activity: OptionalActivity) => documentsById.get(activity.analysis_document)?.section_id)
              .map((section) => (typeof section === "number" ? section : section?.section_id))
              .filter((id): id is number => typeof id === "number"),
          ),
        );
        const rosters = await Promise.all(
          sectionIds.map(async (sectionId) => [sectionId, await getStudents(String(sectionId))] as const),
        );
        const rosterBySection = new Map<number, Student[]>(rosters);
        const attemptsByActivity = new Map<number, OptionalActivityAttempt[]>();
        for (const attempt of attempts as OptionalActivityAttempt[]) {
          const current = attemptsByActivity.get(attempt.optional_activity) || [];
          current.push(attempt);
          attemptsByActivity.set(attempt.optional_activity, current);
        }

        const activitySummaries = (activities as OptionalActivity[])
          .map((activity) => {
            const document = documentsById.get(activity.analysis_document);
            if (!document) return null;
            const roster = rosterBySection.get(getSectionId(document) || -1) || [];
            const activityAttempts = attemptsByActivity.get(activity.optional_activity_id) || [];
            const startedLearnerIds = new Set(activityAttempts.map((attempt) => attempt.student));
            const completedLearnerIds = new Set(
              activityAttempts.filter((attempt) => attempt.score !== null).map((attempt) => attempt.student),
            );
            return {
              activity,
              document,
              studentCount: roster.length,
              startedCount: startedLearnerIds.size,
              completedCount: completedLearnerIds.size,
              notStartedNames: roster
                .filter((student) => !startedLearnerIds.has(student.lrn))
                .map(getStudentName),
            };
          })
          .filter((summary): summary is ActivitySummary => summary !== null)
          .slice(0, 5);
        setSummaries(activitySummaries);
      } catch (error) {
        console.error("Failed to load remedial activity overview:", error);
        setLoadError(true);
        toast.error("Could not load remedial activity progress.");
      } finally {
        setLoading(false);
      }
    };

    void loadSummaries();
  }, []);

  return (
    <Card className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Activity className="h-5 w-5 text-primary" /> Remedial activity progress
          </CardTitle>
          <CardDescription className="mt-1">See which learners have started their assigned practice.</CardDescription>
        </div>
        <Link to="/dashboard/analysis">
          <Button variant="ghost" className="font-bold text-primary">
            Open reports <ArrowUpRight className="ml-1 h-4 w-4" />
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="h-20 animate-pulse rounded-2xl bg-muted/50" />
        ) : loadError ? (
          <div className="rounded-2xl border border-destructive/30 px-5 py-8 text-center">
            <p className="font-semibold">Activity progress could not be loaded.</p>
          </div>
        ) : summaries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-5 py-8 text-center">
            <p className="font-semibold">No remedial activities have been generated.</p>
            <p className="mt-1 text-sm text-muted-foreground">Open a completed report to create topic-based practice.</p>
          </div>
        ) : (
          summaries.map(({ activity, document, studentCount, startedCount, completedCount, notStartedNames }) => (
            <Link
              key={activity.optional_activity_id}
              to={`/dashboard/analysis/${document.analysis_document_id}/activities`}
              className="block rounded-2xl border border-border/70 p-4 transition-colors hover:bg-muted/30"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-bold">{activity.activity_title}</p>
                  <p className="mt-1 truncate text-sm text-muted-foreground">{document.analysis_doc_title}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Badge variant="outline">{startedCount}/{studentCount} started</Badge>
                  <Badge variant="secondary" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" /> {completedCount} complete
                  </Badge>
                </div>
              </div>
              {notStartedNames.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Not started: {notStartedNames.slice(0, 4).join(", ")}
                  {notStartedNames.length > 4 ? ` +${notStartedNames.length - 4} more` : ""}
                </p>
              )}
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  );
}
