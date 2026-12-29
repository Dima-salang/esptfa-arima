import api from "./api";
import { useUserStore } from "@/store/useUserStore";

export interface Subject {
  subject_id: number;
  subject_name: string;
}

export interface Quarter {
  quarter_id: number;
  quarter_name: string;
}

export interface Section {
  section_id: number;
  section_name: string;
}

export interface User {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  email: string;
}

export interface Student {
  lrn: string;
  first_name: string;
  middle_name: string;
  last_name: string;
  user_id: User;
  section: number | Section;
  initial_password?: string;
  requires_password_change?: boolean;
}

export interface ActualPostTestScore {
  lrn: string;
  score: number;
  max_score: number;
}

export interface AnalysisDocument {
  analysis_document_id: number;
  analysis_doc_title: string;
  quarter: number | Quarter;
  subject: number | Subject;
  upload_date: string;
  test_start_date: string | null;
  status: boolean;
  section_id: number | Section;
  statistics?: {
    avg_class_score: number;
    predicted_mean: number;
    success_rate: number;
  };
}

export type RemedialActivityGenerationResult =
  | { status: "generated"; count: number }
  | { status: "skipped"; count: 0 }
  | { status: "failed"; detail: string };

export interface AnalysisDocumentCreationResult {
  analysis_document_id: number;
}

export interface AnalysisGroup {
  group_id: number;
  group_name: string;
  teacher: number | User;
  analysis_documents: number[];
  created_at: string;
  updated_at: string;
}

export interface AnalysisGroupDetail extends Omit<
  AnalysisGroup,
  "analysis_documents"
> {
  analysis_documents: AnalysisDocument[];
}

export interface TestDraft {
  test_draft_id: string;
  title: string;
  quarter: number | Quarter;
  subject: number | Subject;
  test_content: {
    topics?: Topic[];
    students?: any[];
    scores?: Record<string, Record<string, any>>;
    post_test_max_score?: number;
  };
  created_at: string;
  updated_at: string;
  status: string;
  section_id: number | Section;
}

export interface Topic {
  id: string;
  name: string;
  max_score: number;
  test_number?: number;
}

export interface OptionalActivity {
  optional_activity_id: number;
  analysis_document: number;
  topic: number;
  activity_title: string;
  activity_description: string;
  activity_type: "remedial" | "optional";
  attempt_limit: number;
  created_at: string;
  updated_at: string;
}

export interface OptionalActivityQuestion {
  question_id: number;
  optional_activity: number;
  question_type: "multiple_choice" | "true_false" | "short_answer";
  question_text: string;
  question_choices: string[] | null;
  correct_answer?: string;
  max_score: number;
}

export type OptionalActivityWithQuestions = OptionalActivity & {
  questions: OptionalActivityQuestion[];
};

export interface OptionalActivityQuestionInput {
  question_type: OptionalActivityQuestion["question_type"];
  question_text: string;
  question_choices: string[] | null;
  correct_answer: string;
  max_score: number;
}

export interface OptionalActivityQuestionCreateInput
  extends OptionalActivityQuestionInput {
  optional_activity: number;
}

export interface OptionalActivityDetailsInput {
  activity_title: string;
  activity_description: string;
  attempt_limit: number;
}

export interface OptionalActivityGenerationInput {
  analysis_document_id: number;
  topic_mapping_ids: number[];
  activity_type: "remedial" | "optional";
  question_count_per_topic: number;
  attempt_limit: number;
  teacher_instructions?: string;
}

export interface OptionalActivityAttempt {
  attempt_id: number;
  optional_activity: number;
  student: string;
  student_name: string;
  score: number | null;
  attempt_date: string;
}

export interface OptionalActivityAnswerInput {
  question_id: number;
  answer_text?: string;
  answer_choice?: string;
}

export const getAnalysisDocuments = async (filters?: Record<string, any>) => {
  const response = await api.get("/analysis-document/", { params: filters });
  return response.data.results || response.data;
};

export const getAnalysisGroups = async (filters?: Record<string, any>) => {
  const response = await api.get("/analysis-group/", { params: filters });
  return response.data.results || response.data;
};

export const getAnalysisGroupDetails = async (id: number | string) => {
  const response = await api.get(`/analysis-group/${id}/details/`);
  return response.data;
};

export const createAnalysisGroup = async (data: Partial<AnalysisGroup>) => {
  const response = await api.post("/analysis-group/", data);
  return response.data;
};

export const updateAnalysisGroup = async (
  id: number | string,
  data: Partial<AnalysisGroup>,
) => {
  const response = await api.patch(`/analysis-group/${id}/`, data);
  return response.data;
};

export const deleteAnalysisGroup = async (id: number | string) => {
  const response = await api.delete(`/analysis-group/${id}/`);
  return response.data;
};

export const getOptionalActivities = async (
  filters?: Record<string, string | number>,
): Promise<OptionalActivity[]> => {
  const response = await api.get("/optional-activity/", { params: filters });
  return response.data.results || response.data;
};

export const getOptionalActivitiesWithQuestions = async (
  filters?: Record<string, string | number>,
): Promise<OptionalActivityWithQuestions[]> => {
  const response = await api.get("/optional-activity/", {
    params: { ...filters, include_questions: "true" },
  });
  return response.data.results || response.data;
};

export const generateOptionalActivities = async (
  data: OptionalActivityGenerationInput,
): Promise<OptionalActivityWithQuestions[]> => {
  const response = await api.post("/optional-activity/ai_generate/", data);
  return response.data.activities as OptionalActivityWithQuestions[];
};

export const generateRemedialActivities = async (
  analysisDocumentId: number,
): Promise<RemedialActivityGenerationResult> => {
  const response = await api.post("/optional-activity/generate-remedial/", {
    analysis_document_id: analysisDocumentId,
  });
  return response.data;
};

export const deleteOptionalActivity = async (id: number) => {
  await api.delete(`/optional-activity/${id}/`);
};

export const updateOptionalActivity = async (
  id: number,
  data: Partial<OptionalActivityDetailsInput>,
): Promise<OptionalActivity> => {
  const response = await api.patch(`/optional-activity/${id}/`, data);
  return response.data as OptionalActivity;
};

export const getOptionalActivityQuestions = async (
  activityId: number,
): Promise<OptionalActivityQuestion[]> => {
  const response = await api.get("/optional-activity-question/", {
    params: { optional_activity_id: activityId },
  });
  return response.data.results || response.data;
};

export const createOptionalActivityQuestion = async (
  data: OptionalActivityQuestionCreateInput,
): Promise<OptionalActivityQuestion> => {
  const response = await api.post("/optional-activity-question/", data);
  return response.data as OptionalActivityQuestion;
};

export const updateOptionalActivityQuestion = async (
  questionId: number,
  data: Partial<OptionalActivityQuestionInput>,
): Promise<OptionalActivityQuestion> => {
  const response = await api.patch(
    `/optional-activity-question/${questionId}/`,
    data,
  );
  return response.data as OptionalActivityQuestion;
};

export const deleteOptionalActivityQuestion = async (
  questionId: number,
): Promise<void> => {
  await api.delete(`/optional-activity-question/${questionId}/`);
};

export const getOptionalActivityAttempts = async (
  filters?: { optional_activity_id?: number; analysis_document_id?: number },
): Promise<OptionalActivityAttempt[]> => {
  const response = await api.get("/optional-activity-attempt/", {
    params: filters,
  });
  return response.data.results || response.data;
};

export const startOptionalActivityAttempt = async (activityId: number) => {
  const response = await api.post("/optional-activity-attempt/", {
    optional_activity: activityId,
  });
  return response.data as OptionalActivityAttempt;
};

export const submitOptionalActivityAttempt = async (
  attemptId: number,
  answers: OptionalActivityAnswerInput[],
) => {
  const response = await api.post(
    `/optional-activity-attempt/${attemptId}/submit/`,
    { answers },
  );
  return response.data as OptionalActivityAttempt;
};

export const getTestDrafts = async (filters?: Record<string, any>) => {
  const response = await api.get("/test-draft/", { params: filters });
  return response.data.results || response.data;
};

export const getSubjects = async () => {
  const response = await api.get("/subject/");
  return response.data.results || response.data;
};

export const getQuarters = async () => {
  const response = await api.get("/quarter/");
  return response.data.results || response.data;
};

export const getSections = async () => {
  const response = await api.get("/section/");
  return response.data.results || response.data;
};

export const deleteAnalysisDocument = async (id: number) => {
  const response = await api.delete(`/analysis-document/${id}/`);
  return response.data;
};

export const deleteTestDraft = async (id: number | string) => {
  const response = await api.delete(`/test-draft/${id}/`);
  return response.data;
};

export const createTestDraft = async (
  data: Partial<TestDraft>,
  idempotencyKey: string,
) => {
  const response = await api.post("/test-draft/", data, {
    headers: {
      "Idempotency-Key": idempotencyKey,
    },
  });
  return response.data;
};

export const getTestDraft = async (id: string) => {
  const response = await api.get(`/test-draft/${id}/`);
  return response.data;
};

export const updateTestDraft = async (id: string, data: Partial<TestDraft>) => {
  const response = await api.patch(`/test-draft/${id}/`, data);
  return response.data;
};

export const createAnalysisDocument = async (
  testDraftId: string,
): Promise<AnalysisDocumentCreationResult> => {
  const response = await api.post("/analysis-document/", {
    test_draft_id: testDraftId,
  });
  return response.data;
};

export const getStudents = async (sectionId?: string) => {
  const params = sectionId ? { section: sectionId } : {};
  const response = await api.get("/student/students_for_section/", { params });
  return response.data.results || response.data;
};

export const getAnalysisFullDetails = async (id: string | number) => {
  const response = await api.get(`/analysis-document/${id}/full_details/`);
  return response.data;
};

export const getPredictedScores = async (
  analysisDocumentId: string | number,
) => {
  const response = await api.get("/predicted-score/", {
    params: { analysis_document_id: analysisDocumentId },
  });
  return response.data.results || response.data;
};

export const getStudentAnalysisDetail = async (
  docId: string | number,
  lrn: string,
) => {
  const response = await api.get(
    `/analysis-document/${docId}/student_analysis_detail/`,
    {
      params: { lrn },
    },
  );
  return response.data;
};

export const bulkUploadActualScores = async (
  analysisDocumentId: number,
  scores: ActualPostTestScore[],
) => {
  const response = await api.post("/actual-post-test/bulk_upload/", {
    analysis_document_id: analysisDocumentId,
    scores,
  });
  return response.data;
};

export const getTeacherProfile = async () => {
  const response = await api.get("/teacher/me/");
  return response.data;
};

export const getCurrentUser = async () => {
  const response = await api.get("/register/me/");
  return response.data;
};

export const getStudentProfile = async () => {
  const response = await api.get("/student/me/");
  return response.data;
};

export const adviserBulkImportCSV = async (file: File) => {
  const formData = new FormData();
  formData.append("student_import_file", file);
  const response = await api.post(
    "/student/adviser_bulk_import_csv/",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response.data;
};

export const adviserManualImportStudents = async (students: any[]) => {
  const response = await api.post("/student/adviser_manual_import/", {
    students,
  });
  return response.data;
};
export const forcePasswordReset = async (newPassword: string) => {
  const response = await api.post("/student/force_password_reset/", {
    new_password: newPassword,
  });
  return response.data;
};

export const logoutUser = async () => {
  useUserStore.getState().clearProfile();

  try {
    await api.post("/logout/");
  } catch (error) {
    console.error("Logout error:", error);
  } finally {
    globalThis.location.replace("/login");
  }
};
