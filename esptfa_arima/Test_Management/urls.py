from django.urls import path
from rest_framework.routers import DefaultRouter
from .views import *

urlpatterns = [
    path(
        "optional-activity-generation/<uuid:job_id>/",
        OptionalActivityGenerationStatusView.as_view(),
        name="optional-activity-generation-status",
    ),
]

# router for test management
router = DefaultRouter()
router.register(
    r"analysis-document", AnalysisDocumentViewSet, basename="analysis-document"
)
router.register(r"test-draft", TestDraftViewSet, basename="test-draft")
router.register(r"idempotency-key", IdempotencyKeyViewSet, basename="idempotency-key")
router.register(r"test-topic", TestTopicViewSet, basename="test-topic")
router.register(r"subject", SubjectViewSet, basename="subject")
router.register(r"section", SectionViewSet, basename="section")
router.register(r"quarter", QuarterViewSet, basename="quarter")
router.register(
    r"teacher-assignment", TeacherAssignmentViewSet, basename="teacher-assignment"
)

router.register(
    r"analysis-document-statistic",
    AnalysisDocumentStatisticViewSet,
    basename="analysis-document-statistic",
)
router.register(
    r"formative-assessment-statistic",
    FormativeAssessmentStatisticViewSet,
    basename="formative-assessment-statistic",
)
router.register(
    r"student-scores-statistic",
    StudentScoresStatisticViewSet,
    basename="student-scores-statistic",
)
router.register(r"predicted-score", PredictedScoreViewSet, basename="predicted-score")
router.register(r"actual-post-test", ActualPostTestViewSet, basename="actual-post-test")
router.register(r"analysis-group", AnalysisGroupViewSet, basename="analysis-group")
router.register(
    r"optional-activity",
    OptionalActivityViewSet,
    basename="optional-activity",
)
router.register(
    r"optional-activity-attempt",
    OptionalActivityAttemptViewSet,
    basename="optional-activity-attempt",
)
router.register(
    r"optional-activity-question",
    OptionalActivityQuestionViewSet,
    basename="optional-activity-question",
)
router.register(
    r"optional-activity-answer",
    OptionalActivityAnswerViewSet,
    basename="optional-activity-answer",
)
urlpatterns += router.urls
