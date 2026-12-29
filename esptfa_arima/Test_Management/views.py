import logging
import math
import uuid
from enum import Enum
from typing import TypedDict, cast

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django_filters.rest_framework import DjangoFilterBackend
from pydantic import ValidationError as PydanticValidationError
from rest_framework import filters, permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from AI_Module.errors import AIConfigurationError, AIProviderError
from Authentication.models import Student, Teacher
from Authentication.permissions import IsAdminUser
from Test_Management.prompt_template import ActivityType

from .models import (
    ActualPostTest,
    AnalysisDocument,
    AnalysisDocumentInsights,
    AnalysisDocumentStatistic,
    AnalysisGroup,
    FormativeAssessmentScore,
    FormativeAssessmentStatistic,
    IdempotencyKey,
    OptionalActivity,
    OptionalActivityAnswer,
    OptionalActivityAttempt,
    OptionalActivityQuestion,
    PredictedScore,
    Quarter,
    Section,
    StudentScoresStatistic,
    Subject,
    TeacherAssignment,
    TestDraft,
    TestTopic,
    TestTopicMapping,
)
from .permissions.permissions import IsTeacher
from .serializers import (
    ActualPostTestSerializer,
    AnalysisDocumentInsightsSerializer,
    AnalysisDocumentSerializer,
    AnalysisDocumentStatisticSerializer,
    AnalysisGroupDetailSerializer,
    AnalysisGroupSerializer,
    FormativeAssessmentScoreSerializer,
    FormativeAssessmentStatisticSerializer,
    IdempotencyKeySerializer,
    OptionalActivityAnswerSerializer,
    OptionalActivityAttemptSerializer,
    OptionalActivityGenerationRequestSerializer,
    OptionalActivityQuestionSerializer,
    OptionalActivitySerializer,
    OptionalActivityWithQuestionsSerializer,
    PredictedScoreSerializer,
    QuarterSerializer,
    SectionSerializer,
    StudentScoresStatisticSerializer,
    SubjectSerializer,
    TeacherAssignmentSerializer,
    TestDraftCreateSerializer,
    TestDraftSerializer,
    TestTopicSerializer,
)
from .services.analysis_doc_service import (
    DEFAULT_POST_TEST_MAX_SCORE,
    create_analysis_document,
    start_arima_model,
)
from .services.optional_activity_generation_service import (
    generate_and_save_optional_activities,
    generate_remedial_activities_for_support_topics,
)

logger = logging.getLogger("arima_model")


def _document_queryset_for(user):
    """Return analysis documents the user is allowed to see."""
    queryset = AnalysisDocument.objects.select_related(
        "subject", "quarter", "section", "teacher"
    )
    if user.is_superuser:
        return queryset
    if hasattr(user, "student"):
        return queryset.filter(section=user.student.section)
    return queryset.filter(teacher=user)





class OptionalActivityGenerationRequestData(TypedDict):
    analysis_document_id: int
    topic_mapping_ids: list[int]
    activity_type: ActivityType
    question_count_per_topic: int
    attempt_limit: int
    teacher_instructions: str | None


class AutomaticRemedialActivityGenerationRequestSerializer(serializers.Serializer):
    analysis_document_id = serializers.IntegerField(min_value=1)


# enum for intervention
class InterventionEnum(Enum):
    REMEDIAL = "Remedial"
    RE_TEACHING = "Re-teaching"
    PRACTICE_ACTIVITY = "Practice Activity"
    TUTORIAL = "Tutorial"
    NA = "N/A"


def generate_automatic_remedial_activities(
    document: AnalysisDocument,
) -> dict[str, str | int]:
    logger.info(
        "Starting automatic remedial activity generation: document_id=%s",
        document.pk,
    )
    try:
        activities = generate_remedial_activities_for_support_topics(document)
    except AIConfigurationError as exc:
        logger.warning(
            "Automatic remedial activity generation is not configured: "
            "document_id=%s error=%s",
            document.pk,
            exc,
        )
        return {
            "status": "failed",
            "detail": "AI activity generation is not configured.",
        }
    except AIProviderError:
        logger.exception(
            "AI provider failed to generate remedial activities: document_id=%s",
            document.pk,
        )
        return {
            "status": "failed",
            "detail": "The AI provider could not generate remedial activities.",
        }
    except (PydanticValidationError, ValueError):
        logger.exception(
            "AI returned invalid automatic remedial activity content: "
            "document_id=%s",
            document.pk,
        )
        return {
            "status": "failed",
            "detail": "The AI returned invalid activity content.",
        }
    except Exception:
        logger.exception(
            "Unexpected failure while generating remedial activities: "
            "document_id=%s",
            document.pk,
        )
        return {
            "status": "failed",
            "detail": "Automatic remedial activity generation failed.",
        }

    activity_count = len(activities)
    result = {
        "status": "generated" if activities else "skipped",
        "count": activity_count,
    }
    logger.info(
        "Automatic remedial activity generation completed: document_id=%s "
        "status=%s activity_count=%d",
        document.pk,
        result["status"],
        activity_count,
    )
    return result


class AnalysisDocumentViewSet(viewsets.ModelViewSet):
    queryset = AnalysisDocument.objects.all().order_by("-upload_date")
    serializer_class = AnalysisDocumentSerializer

    # define filtering
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]

    # define the filters
    filterset_fields = ["subject", "quarter", "section", "status"]
    search_fields = [
        "teacher__first_name",
        "teacher__last_name",
        "subject__subject_name",
        "quarter__quarter_name",
        "section__section_name",
        "analysis_doc_title",
    ]

    ordering_fields = ["upload_date", "status"]

    def get_queryset(self):
        queryset = _document_queryset_for(self.request.user).order_by("-upload_date")
        if self.action in {"list", "retrieve", "full_details"}:
            queryset = queryset.prefetch_related(
                "analysisdocumentstatistic_set",
                "studentscoresstatistic_set",
                "predictedscore_set",
            )
        return queryset

    def get_permissions(self):
        if self.action in ["list", "retrieve", "student_analysis_detail"]:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsTeacher()]

    def create(self, request, *args, **kwargs):
        raw_draft_id = request.data.get("test_draft_id")
        if not raw_draft_id:
            return Response(
                {"detail": "test_draft_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            draft_id = uuid.UUID(str(raw_draft_id))
        except (ValueError, AttributeError, TypeError):
            return Response(
                {"detail": "test_draft_id must be a valid UUID."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        drafts = TestDraft.objects.select_related("subject", "quarter", "section_id")
        if not request.user.is_superuser:
            drafts = drafts.filter(user_teacher=request.user)
        draft = drafts.filter(pk=draft_id).first()
        if draft is None:
            return Response(
                {"detail": "Draft not found."}, status=status.HTTP_404_NOT_FOUND
            )

        try:
            document = create_analysis_document(draft)
        except (ValueError, KeyError, TypeError, Student.DoesNotExist) as exc:
            logger.warning("Invalid analysis draft %s: %s", draft.pk, exc)
            return Response(
                {"detail": str(exc) if isinstance(exc, Student.DoesNotExist) else "Draft content is invalid and could not be analyzed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        start_arima_model(document)

        return Response(
            {
                "message": "Analysis document created successfully",
                "analysis_document_id": document.analysis_document_id,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"])
    def full_details(self, request, pk=None):
        document = self.get_object()
        if not document.status:
            return Response(
                {"message": "Document is still being processed"},
                status=status.HTTP_202_ACCEPTED,
            )

        doc_stats = AnalysisDocumentStatistic.objects.filter(
            analysis_document=document
        ).first()
        doc_stats_data = (
            AnalysisDocumentStatisticSerializer(doc_stats).data if doc_stats else None
        )

        topics_mapping = TestTopicMapping.objects.filter(
            analysis_document=document
        ).select_related("topic")
        topics_data = [
            {
                "mapping_id": mapping.mapping_id,
                "test_number": mapping.topic.test_number,
                "topic_name": mapping.topic.topic_name,
                "max_score": mapping.topic.max_score,
            }
            for mapping in topics_mapping
        ]

        fa_stats = FormativeAssessmentStatistic.objects.filter(
            analysis_document=document
        ).select_related("fa_topic").order_by("formative_assessment_number")
        fa_stats_data = FormativeAssessmentStatisticSerializer(
            fa_stats, many=True
        ).data

        student_stats = StudentScoresStatistic.objects.filter(
            analysis_document=document
        ).select_related("student", "student__user_id")
        predictions = PredictedScore.objects.filter(
            analysis_document=document
        ).select_related("student_id")
        all_scores = FormativeAssessmentScore.objects.filter(
            analysis_document=document
        ).values("student_id__lrn", "test_number", "score", "passing_threshold")

        pred_lookup = {prediction.student_id.lrn: prediction for prediction in predictions}
        actual_lookup = {
            actual.student.lrn: actual
            for actual in ActualPostTest.objects.filter(
                analysis_document=document
            ).select_related("student")
        }

        scores_by_student = {}
        for score in all_scores:
            scores_by_student.setdefault(score["student_id__lrn"], {})[
                score["test_number"]
            ] = score["score"]

        student_performance = []
        for stat in student_stats:
            lrn = stat.student.lrn
            pred = pred_lookup.get(lrn)
            prediction_score_percent = (
                (pred.score / pred.max_score) * 100 if pred and pred.max_score else 0
            )
            actual = actual_lookup.get(lrn)
            student_performance.append(
                {
                    "lrn": lrn,
                    "name": stat.student.full_name,
                    "mean": stat.mean,
                    "passing_rate": stat.passing_rate,
                    "failing_rate": stat.failing_rate,
                    "predicted_score": pred.score if pred else None,
                    "predicted_status": pred.predicted_status if pred else "N/A",
                    "prediction_score_percent": prediction_score_percent,
                    "actual_score": actual.score if actual else None,
                    "actual_max": actual.max_score if actual else None,
                    "actual_status": actual.status if actual else None,
                    "prediction_intervention": self.get_intervention(
                        prediction_score_percent, "analysis_document"
                    )
                    if pred
                    else {InterventionEnum.NA.value: "No data"},
                    "actual_intervention": self.get_intervention(
                        (actual.score / actual.max_score) * 100, "analysis_document"
                    )
                    if actual and actual.max_score
                    else {InterventionEnum.NA.value: "No data"},
                    "scores": scores_by_student.get(lrn, {}),
                    "sum_scores": stat.sum_scores,
                    "max_possible_score": stat.max_possible_score,
                }
            )

        insights_obj = AnalysisDocumentInsights.objects.filter(
            analysis_document=document
        ).first()
        insights_data = (
            AnalysisDocumentInsightsSerializer(insights_obj).data
            if insights_obj
            else None
        )

        return Response(
            {
                "document": AnalysisDocumentSerializer(document).data,
                "statistics": doc_stats_data,
                "topics": topics_data,
                "formative_assessments": fa_stats_data,
                "student_performance": student_performance,
                "insights": insights_data,
            }
        )

    @action(detail=True, methods=["get"])
    def student_analysis_detail(self, request, pk=None):
        document = self.get_object()
        lrn = request.query_params.get("lrn")
        if not lrn:
            return Response(
                {"detail": "LRN is required."}, status=status.HTTP_400_BAD_REQUEST
            )

        if hasattr(request.user, "student") and request.user.student.lrn != lrn:
            return Response(
                {
                    "detail": "You do not have permission to view other students' statistics."
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        student = get_object_or_404(
            Student.objects.select_related("section"),
            lrn=lrn,
            section=document.section,
        )

        ss_stats = StudentScoresStatistic.objects.filter(
            analysis_document=document, student=student
        ).first()
        prediction = PredictedScore.objects.filter(
            analysis_document=document, student_id=student
        ).first()
        actual = ActualPostTest.objects.filter(
            analysis_document=document, student=student
        ).first()
        scores_objs = (
            FormativeAssessmentScore.objects.filter(
                analysis_document=document, student_id=student
            )
            .select_related("topic_mapping__topic")
            .order_by("test_number")
        )
        fa_stats = list(
            FormativeAssessmentStatistic.objects.filter(
                analysis_document=document
            )
            .select_related("fa_topic")
            .order_by("formative_assessment_number")
        )
        fa_stats_by_number = {
            stat.formative_assessment_number: stat for stat in fa_stats
        }

        prediction_score_percent = 0
        if prediction and prediction.max_score:
            prediction_score_percent = (prediction.score / prediction.max_score) * 100

        scores_data = []
        for score in scores_objs:
            data = FormativeAssessmentScoreSerializer(score).data
            topic_stat = fa_stats_by_number.get(score.test_number)
            data["topic_name"] = (
                topic_stat.fa_topic.topic_name
                if topic_stat and topic_stat.fa_topic
                else f"Test {score.test_number}"
            )
            scores_data.append(data)

        return Response(
            {
                "student": {"lrn": student.lrn, "name": student.full_name},
                "student_stats": StudentScoresStatisticSerializer(ss_stats).data
                if ss_stats
                else None,
                "prediction": PredictedScoreSerializer(prediction).data
                if prediction
                else None,
                "prediction_score_percent": prediction_score_percent,
                "actual_post_test": ActualPostTestSerializer(actual).data
                if actual
                else None,
                "prediction_intervention": self.get_intervention(
                    prediction_score_percent, "student"
                )
                if prediction
                else "No intervention data available.",
                "actual_intervention": self.get_intervention(
                    (actual.score / actual.max_score) * 100, "student"
                )
                if actual and actual.max_score
                else "No actual Summative Test data available.",
                "scores": scores_data,
                "class_averages": FormativeAssessmentStatisticSerializer(
                    fa_stats, many=True
                ).data,
                "document": AnalysisDocumentSerializer(
                    document, context=self.get_serializer_context()
                ).data,
            }
        )

    def get_intervention(self, prediction_score_percent, type: str):
        if prediction_score_percent is None:
            return {InterventionEnum.NA.value: "N/A"}

        # based on type, return different intervention
        if type == "analysis_document":
            if prediction_score_percent < 75:
                return {
                    InterventionEnum.REMEDIAL.value: "Intensive Intervention Required: Immediate one-on-one session and remedial materials."
                }
            elif prediction_score_percent <= 79:
                return {
                    InterventionEnum.RE_TEACHING.value: "Targeted Support: Peer tutoring and additional practice exercises on weak topics."
                }
            elif prediction_score_percent <= 89:
                return {
                    InterventionEnum.PRACTICE_ACTIVITY.value: "Regular Monitoring: Continue standard instruction with occasional check-ins."
                }
            else:
                return {
                    InterventionEnum.TUTORIAL.value: "Enrichment Activities: Provide advanced materials to further challenge the student."
                }
        # if type is student
        elif type == "student":
            if prediction_score_percent < 75:
                return {
                    InterventionEnum.REMEDIAL.value: "You need additional support to understand the lesson. Please review the basics."
                }
            elif prediction_score_percent <= 79:
                return {
                    InterventionEnum.RE_TEACHING.value: "You need further clarification of some lesson parts."
                }
            elif prediction_score_percent <= 89:
                return {
                    InterventionEnum.PRACTICE_ACTIVITY.value: "You are doing well. More practice will help you improve further."
                }
            else:
                return {
                    InterventionEnum.TUTORIAL.value: "You are performing very well. Try guided or enrichment activities to challenge you further."
                }
        return {InterventionEnum.NA.value: "N/A"}


class PredictedScoreViewSet(viewsets.ModelViewSet):
    serializer_class = PredictedScoreSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        queryset = PredictedScore.objects.select_related(
            "student_id", "analysis_document"
        ).all()

        analysis_document_id = self.request.query_params.get(
            "analysis_document_id", None
        )
        if analysis_document_id:
            queryset = queryset.filter(analysis_document_id=analysis_document_id)

        if user.is_superuser:
            return queryset
        if hasattr(user, "student"):
            return queryset.filter(student_id=user.student)
        return queryset.filter(analysis_document__teacher=user)


class TestDraftViewSet(viewsets.ModelViewSet):
    queryset = TestDraft.objects.all()
    serializer_class = TestDraftSerializer

    # define the permissions
    permission_classes = [permissions.IsAuthenticated, IsTeacher]

    # filtering
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]

    # define the filters
    filterset_fields = ["subject", "quarter", "section_id", "status"]
    search_fields = [
        "title",
        "subject__subject_name",
        "quarter__quarter_name",
        "section_id__section_name",
    ]
    ordering_fields = ["created_at", "updated_at", "status"]

    def create(self, request, *args, **kwargs):
        raw_key = request.headers.get("Idempotency-Key")
        if not raw_key:
            return Response(
                {"detail": "Idempotency-Key header is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            idempotency_key = uuid.UUID(str(raw_key))
        except (ValueError, AttributeError, TypeError):
            return Response(
                {"detail": "Idempotency-Key must be a valid UUID."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        def existing_draft_response():
            existing = (
                IdempotencyKey.objects.select_related("user")
                .filter(idempotency_key=idempotency_key)
                .first()
            )
            if existing is None:
                return None
            if existing.user_id != request.user.pk:
                return Response(
                    {"detail": "This Idempotency-Key has already been used."},
                    status=status.HTTP_409_CONFLICT,
                )
            draft = (
                TestDraft.objects.select_related("subject", "quarter", "section_id")
                .filter(test_draft_id=existing.returned_draft_key)
                .first()
            )
            if draft is None:
                return Response(
                    {"detail": "The draft for this Idempotency-Key no longer exists."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            return Response(self.get_serializer(draft).data, status=status.HTTP_200_OK)

        replay_response = existing_draft_response()
        if replay_response is not None:
            return replay_response

        serializer = TestDraftCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            with transaction.atomic():
                replay_response = existing_draft_response()
                if replay_response is not None:
                    return replay_response
                draft = TestDraft.objects.create(
                    user_teacher=request.user, **serializer.validated_data
                )
                IdempotencyKey.objects.create(
                    idempotency_key=idempotency_key,
                    user=request.user,
                    returned_draft_key=draft.test_draft_id,
                )
        except IntegrityError:
            replay_response = existing_draft_response()
            if replay_response is not None:
                return replay_response
            raise

        return Response(self.get_serializer(draft).data, status=status.HTTP_201_CREATED)

    def get_queryset(self):
        return (
            TestDraft.objects.select_related("subject", "quarter", "section_id")
            .filter(user_teacher=self.request.user)
            .order_by("-created_at")
        )


class IdempotencyKeyViewSet(viewsets.ModelViewSet):
    queryset = IdempotencyKey.objects.all()
    serializer_class = IdempotencyKeySerializer
    permission_classes = [permissions.IsAuthenticated, IsAdminUser]


class TestTopicViewSet(viewsets.ModelViewSet):
    queryset = TestTopic.objects.all()
    serializer_class = TestTopicSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]


class SubjectViewSet(viewsets.ModelViewSet):
    queryset = Subject.objects.all()
    serializer_class = SubjectSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser or hasattr(user, "student"):
            return Subject.objects.all()
        if hasattr(user, "teacher"):
            teacher_assignments = TeacherAssignment.objects.filter(teacher=user)
            assigned = set(
                teacher_assignments.values_list("subject_id", flat=True)
            )
            return Subject.objects.filter(
                Q(pk__in=assigned)
                | Q(testtopic__testtopicmapping__analysis_document__teacher=user)
            ).distinct()
        return Subject.objects.none()


class SectionViewSet(viewsets.ModelViewSet):
    queryset = Section.objects.all()
    serializer_class = SectionSerializer
    permission_classes = [permissions.AllowAny]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return Section.objects.all()
        if user.is_superuser:
            return Section.objects.all()
        if hasattr(user, "student"):
            return Section.objects.filter(pk=user.student.section_id)
        if hasattr(user, "teacher"):
            return Section.objects.filter(
                Q(teacherassignment__teacher=user) | Q(adviser=user)
            ).distinct()
        return Section.objects.none()


class QuarterViewSet(viewsets.ModelViewSet):
    queryset = Quarter.objects.all()
    serializer_class = QuarterSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]


class TeacherAssignmentViewSet(viewsets.ModelViewSet):
    queryset = TeacherAssignment.objects.all()
    serializer_class = TeacherAssignmentSerializer
    permission_classes = [permissions.IsAuthenticated, IsTeacher]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated(), IsTeacher()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        queryset = TeacherAssignment.objects.select_related(
            "teacher", "subject", "section"
        )
        if user.is_superuser:
            return queryset.all()
        return queryset.filter(teacher=user)


class AnalysisDocumentStatisticViewSet(viewsets.ModelViewSet):
    serializer_class = AnalysisDocumentStatisticSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if not analysis_document_id:
            return AnalysisDocumentStatistic.objects.none()
        documents = _document_queryset_for(self.request.user)
        return AnalysisDocumentStatistic.objects.filter(
            analysis_document_id=analysis_document_id,
            analysis_document__in=documents,
        )


class FormativeAssessmentStatisticViewSet(viewsets.ModelViewSet):
    serializer_class = FormativeAssessmentStatisticSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if not analysis_document_id:
            return FormativeAssessmentStatistic.objects.none()
        documents = _document_queryset_for(self.request.user)
        return FormativeAssessmentStatistic.objects.select_related("fa_topic").filter(
            analysis_document_id=analysis_document_id,
            analysis_document__in=documents,
        )


class StudentScoresStatisticViewSet(viewsets.ModelViewSet):
    serializer_class = StudentScoresStatisticSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        queryset = StudentScoresStatistic.objects.select_related(
            "student", "analysis_document"
        ).all()

        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if analysis_document_id:
            queryset = queryset.filter(analysis_document_id=analysis_document_id)

        if user.is_superuser:
            return queryset
        if hasattr(user, "student"):
            return queryset.filter(student=user.student)
        return queryset.filter(analysis_document__teacher=user)


class ActualPostTestViewSet(viewsets.ModelViewSet):
    serializer_class = ActualPostTestSerializer
    permission_classes = [permissions.IsAuthenticated, IsTeacher]

    def get_queryset(self):
        user = self.request.user
        queryset = ActualPostTest.objects.select_related(
            "student", "analysis_document"
        ).all()
        if not user.is_superuser:
            queryset = queryset.filter(analysis_document__teacher=user)
        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if analysis_document_id:
            queryset = queryset.filter(analysis_document_id=analysis_document_id)
        return queryset

    def _validate_owned_document(self, serializer):
        document = serializer.validated_data.get(
            "analysis_document", getattr(serializer.instance, "analysis_document", None)
        )
        user = self.request.user
        if document is not None and not user.is_superuser and document.teacher_id != user.pk:
            raise PermissionDenied(
                "You can only record post-test scores for your own analysis documents."
            )
        student = serializer.validated_data.get(
            "student", getattr(serializer.instance, "student", None)
        )
        if document is not None and student is not None and student.section_id != document.section_id:
            raise serializers.ValidationError(
                {"student": "The student is not enrolled in this document's section."}
            )

    def perform_create(self, serializer):
        self._validate_owned_document(serializer)
        serializer.save()

    def perform_update(self, serializer):
        self._validate_owned_document(serializer)
        serializer.save()

    @action(detail=False, methods=["post"])
    def bulk_upload(self, request):
        analysis_document_id = request.data.get("analysis_document_id")
        scores = request.data.get("scores")
        if not analysis_document_id:
            return Response(
                {"detail": "analysis_document_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(scores, list) or not scores:
            return Response(
                {"detail": "scores must be a non-empty list."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        documents = AnalysisDocument.objects.filter(pk=analysis_document_id)
        if not request.user.is_superuser:
            documents = documents.filter(teacher=request.user)
        document = documents.first()
        if document is None:
            return Response(
                {"detail": "Analysis document not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        max_score = document.post_test_max_score or DEFAULT_POST_TEST_MAX_SCORE
        parsed_scores = {}
        for index, item in enumerate(scores):
            if not isinstance(item, dict):
                return Response(
                    {"detail": f"Row {index + 1}: each score must be an object."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            lrn = str(item.get("lrn") or "").strip()
            if len(lrn) != 12:
                return Response(
                    {"detail": f"Row {index + 1}: a valid 12-digit LRN is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if lrn in parsed_scores:
                return Response(
                    {"detail": f"Row {index + 1}: duplicate LRN '{lrn}'."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            raw_score = item.get("score")
            if isinstance(raw_score, bool) or raw_score is None:
                return Response(
                    {"detail": f"Row {index + 1}: score must be a number."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                score = float(raw_score)
            except (TypeError, ValueError):
                return Response(
                    {"detail": f"Row {index + 1}: score must be a number."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not math.isfinite(score) or score < 0 or score > max_score:
                return Response(
                    {
                        "detail": (
                            f"Row {index + 1}: score must be between 0 and {max_score}."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            parsed_scores[lrn] = score

        students = {
            student.lrn: student
            for student in Student.objects.filter(
                lrn__in=parsed_scores.keys(), section=document.section
            )
        }
        missing = sorted(set(parsed_scores) - set(students))
        if missing:
            return Response(
                {
                    "detail": (
                        "These LRNs are not enrolled in this document's section: "
                        + ", ".join(missing)
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            existing = {
                actual.student_id: actual
                for actual in ActualPostTest.objects.filter(
                    analysis_document=document, student_id__in=list(students)
                )
            }
            to_create = []
            to_update = []
            for lrn, score in parsed_scores.items():
                status_value = "Pass" if score >= (max_score * 0.75) else "Fail"
                actual = existing.get(lrn)
                if actual is None:
                    to_create.append(
                        ActualPostTest(
                            analysis_document=document,
                            student=students[lrn],
                            score=score,
                            max_score=max_score,
                            status=status_value,
                        )
                    )
                else:
                    actual.score = score
                    actual.max_score = max_score
                    actual.status = status_value
                    to_update.append(actual)
            if to_create:
                ActualPostTest.objects.bulk_create(to_create)
            if to_update:
                ActualPostTest.objects.bulk_update(
                    to_update, ["score", "max_score", "status"]
                )

        return Response(
            {"message": f"Successfully uploaded {len(parsed_scores)} scores"},
            status=status.HTTP_201_CREATED,
        )



class AnalysisGroupViewSet(viewsets.ModelViewSet):
    queryset = AnalysisGroup.objects.all().order_by("-created_at")
    serializer_class = AnalysisGroupSerializer
    permission_classes = [permissions.IsAuthenticated, IsTeacher]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    search_fields = ["group_name"]
    ordering_fields = ["created_at"]

    def get_queryset(self):
        queryset = AnalysisGroup.objects.select_related("teacher").all()
        if not self.request.user.is_superuser:
            queryset = queryset.filter(teacher=self.request.user)
        if self.action == "details":
            queryset = queryset.prefetch_related(
                "analysis_documents__subject",
                "analysis_documents__quarter",
                "analysis_documents__section",
                "analysis_documents__teacher",
                "analysis_documents__analysisdocumentstatistic_set",
                "analysis_documents__studentscoresstatistic_set",
                "analysis_documents__predictedscore_set",
            )
        return queryset.order_by("-created_at")

    def perform_create(self, serializer):
        serializer.save(teacher=self.request.user)

    @action(detail=True, methods=["get"])
    def details(self, request, pk=None):
        group = self.get_object()
        serializer = AnalysisGroupDetailSerializer(
            group, context=self.get_serializer_context()
        )
        return Response(serializer.data)


"""
OPTIONAL ACTIVITIES
"""

class OptionalActivityViewSet(viewsets.ModelViewSet):
    queryset = OptionalActivity.objects.all()
    serializer_class = OptionalActivitySerializer
    permission_classes = [permissions.IsAuthenticated, IsTeacher]

    def get_permissions(self):
        if self.action in ["list", "retrieve"] and hasattr(
            self.request.user, "student"
        ):
            return [permissions.IsAuthenticated()]
        return super().get_permissions()

    def get_serializer_class(self):
        include_questions = self.request.query_params.get(
            "include_questions", ""
        ).lower() in {"1", "true"}
        if self.action in ["list", "retrieve"] and include_questions:
            return OptionalActivityWithQuestionsSerializer
        return OptionalActivitySerializer

    def get_queryset(self):
        queryset = OptionalActivity.objects.all()
        include_questions = self.request.query_params.get(
            "include_questions", ""
        ).lower() in {"1", "true"}
        if include_questions:
            queryset = queryset.prefetch_related("activity_questions")

        if hasattr(self.request.user, "student"):
            queryset = queryset.filter(
                activity_type="remedial",
                analysis_document__section=self.request.user.student.section,
            )
        elif not self.request.user.is_superuser:
            queryset = queryset.filter(
                analysis_document__teacher=self.request.user
            )

        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if analysis_document_id:
            queryset = queryset.filter(
                analysis_document_id=analysis_document_id
            )
        activity_type = self.request.query_params.get("activity_type")
        if activity_type in {"remedial", "optional"}:
            queryset = queryset.filter(activity_type=activity_type)

        return queryset

    # create a new optional activity
    def create(self, request, *args, **kwargs):
        data = request.data.copy() if hasattr(request.data, "copy") else dict(request.data)
        if not data.get("activity_title") and data.get("activity_name"):
            data["activity_title"] = data["activity_name"]
        if not data.get("activity_description") and data.get("description"):
            data["activity_description"] = data["description"]

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        optional_activity = serializer.save()
        return Response(
            self.get_serializer(optional_activity).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=["post"], url_path="generate-remedial")
    def generate_remedial(self, request):
        request_serializer = AutomaticRemedialActivityGenerationRequestSerializer(
            data=request.data
        )
        request_serializer.is_valid(raise_exception=True)
        document_id = request_serializer.validated_data["analysis_document_id"]

        documents = AnalysisDocument.objects.all()
        if not request.user.is_superuser:
            documents = documents.filter(teacher=request.user)
        document = get_object_or_404(documents, pk=document_id)

        return Response(
            generate_automatic_remedial_activities(document),
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["post"])
    def ai_generate(self, request):
        request_serializer = OptionalActivityGenerationRequestSerializer(
            data=request.data
        )
        request_serializer.is_valid(raise_exception=True)
        request_data = cast(
            OptionalActivityGenerationRequestData,
            request_serializer.validated_data,
        )

        analysis_documents = AnalysisDocument.objects.all()
        if not request.user.is_superuser:
            analysis_documents = analysis_documents.filter(
                teacher_id=request.user.pk
            )
        analysis_document = get_object_or_404(
            analysis_documents, pk=request_data["analysis_document_id"]
        )

        topic_mappings_by_id = {
            topic_mapping.mapping_id: topic_mapping
            for topic_mapping in TestTopicMapping.objects.filter(
                analysis_document=analysis_document,
                mapping_id__in=request_data["topic_mapping_ids"],
            ).select_related("topic", "topic__subject")
        }
        if set(topic_mappings_by_id) != set(request_data["topic_mapping_ids"]):
            return Response(
                {"detail": "One or more topics do not belong to this document."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        topic_mappings = [
            topic_mappings_by_id[mapping_id]
            for mapping_id in request_data["topic_mapping_ids"]
        ]
        try:
            activities = generate_and_save_optional_activities(
                analysis_document=analysis_document,
                topic_mappings=topic_mappings,
                activity_type=request_data["activity_type"],
                question_count_per_topic=request_data[
                    "question_count_per_topic"
                ],
                attempt_limit=request_data["attempt_limit"],
                teacher_instructions=request_data["teacher_instructions"],
            )
        except AIConfigurationError as exc:
            logger.warning("AI activity generation is not configured: %s", exc)
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except AIProviderError:
            logger.exception("AI provider failed to generate optional activities.")
            return Response(
                {
                    "detail": (
                        "The AI provider could not generate the requested activities."
                    )
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except (PydanticValidationError, ValueError):
            logger.exception("AI returned invalid optional activity content.")
            return Response(
                {
                    "detail": (
                        "The AI returned invalid activity content; nothing was saved."
                    )
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception:
            logger.exception("Unexpected failure while generating optional activities.")
            return Response(
                {"detail": "Activity generation failed unexpectedly. Please try again."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(
            {
                "activities": OptionalActivityWithQuestionsSerializer(
                    activities, many=True
                ).data
            },
            status=status.HTTP_201_CREATED,
        )


class OptionalActivityAttemptViewSet(viewsets.ModelViewSet):
    queryset = OptionalActivityAttempt.objects.all()
    serializer_class = OptionalActivityAttemptSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ["list", "retrieve", "create", "submit"]:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsTeacher()]

    def get_queryset(self):
        user = self.request.user
        queryset = OptionalActivityAttempt.objects.all()

        optional_activity_id = self.request.query_params.get(
            "optional_activity_id"
        )
        if optional_activity_id:
            queryset = queryset.filter(optional_activity_id=optional_activity_id)
        analysis_document_id = self.request.query_params.get("analysis_document_id")
        if analysis_document_id:
            queryset = queryset.filter(
                optional_activity__analysis_document_id=analysis_document_id
            )

        if hasattr(user, "student"):
            return queryset.filter(student=user.student)
        if not user.is_superuser:
            return queryset.filter(
                optional_activity__analysis_document__teacher=user
            )
        return queryset

    def create(self, request, *args, **kwargs):
        if not hasattr(request.user, "student"):
            return Response(
                {"detail": "Only students can start an activity attempt."},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            activity = get_object_or_404(
                OptionalActivity.objects.select_for_update().filter(
                    activity_type="remedial",
                    analysis_document__section=request.user.student.section,
                ),
                pk=request.data.get("optional_activity"),
            )
            unfinished_attempt = OptionalActivityAttempt.objects.filter(
                optional_activity=activity,
                student=request.user.student,
                score__isnull=True,
            ).first()
            if unfinished_attempt:
                return Response(
                    self.get_serializer(unfinished_attempt).data,
                    status=status.HTTP_200_OK,
                )

            attempt_count = OptionalActivityAttempt.objects.filter(
                optional_activity=activity,
                student=request.user.student,
            ).count()
            if attempt_count >= activity.attempt_limit:
                return Response(
                    {"detail": "You have reached the attempt limit for this activity."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            attempt = OptionalActivityAttempt.objects.create(
                optional_activity=activity,
                student=request.user.student,
            )
        return Response(
            self.get_serializer(attempt).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        if not hasattr(request.user, "student"):
            return Response(
                {"detail": "Only students can submit an activity attempt."},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            attempt = get_object_or_404(
                OptionalActivityAttempt.objects.select_for_update(),
                pk=pk,
                student=request.user.student,
            )
            if attempt.score is not None:
                return Response(
                    {"detail": "This attempt has already been submitted."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            answers = request.data.get("answers")
            if not isinstance(answers, list):
                return Response(
                    {"answers": "A list of answers is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            questions = list(
                OptionalActivityQuestion.objects.filter(
                    optional_activity=attempt.optional_activity
                )
            )
            if not questions:
                return Response(
                    {"detail": "This activity does not have any questions yet."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            question_by_id = {
                question.question_id: question for question in questions
            }
            answer_by_id = {}
            for answer in answers:
                if not isinstance(answer, dict):
                    return Response(
                        {"answers": "Each answer must be an object."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                question_id = answer.get("question_id")
                if type(question_id) is not int:
                    return Response(
                        {"answers": "Each answer must include a valid question ID."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if (
                    question_id not in question_by_id
                    or question_id in answer_by_id
                ):
                    return Response(
                        {"answers": "Answers must include each activity question once."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                answer_by_id[question_id] = answer

            if set(answer_by_id) != set(question_by_id):
                return Response(
                    {"answers": "Please answer every question before submitting."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            saved_answers = []
            total_score = 0
            for question in questions:
                answer = answer_by_id[question.question_id]
                if question.question_type == "short_answer":
                    submitted_answer = answer.get("answer_text", "")
                    if (
                        not isinstance(submitted_answer, str)
                        or not submitted_answer.strip()
                    ):
                        return Response(
                            {"answers": "Enter a response for each written question."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                else:
                    submitted_answer = answer.get("answer_choice", "")
                    if not isinstance(submitted_answer, str):
                        return Response(
                            {"answers": "Choose an option for each question."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    valid_choices = question.question_choices or (
                        ["True", "False"]
                        if question.question_type == "true_false"
                        else []
                    )
                    if submitted_answer not in valid_choices:
                        return Response(
                            {"answers": "Choose one of the listed options."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                is_correct = str(submitted_answer).strip().casefold() == str(
                    question.correct_answer
                ).strip().casefold()
                score_awarded = question.max_score if is_correct else 0
                total_score += score_awarded
                saved_answers.append(
                    OptionalActivityAnswer(
                        optional_activity_question=question,
                        optional_activity_attempt=attempt,
                        student=request.user.student,
                        answer_text=answer.get("answer_text"),
                        answer_choice=answer.get("answer_choice"),
                        score_awarded=score_awarded,
                        is_correct=is_correct,
                    )
                )

            OptionalActivityAnswer.objects.bulk_create(saved_answers)
            attempt.score = total_score
            attempt.save(update_fields=["score", "updated_at"])

        return Response(self.get_serializer(attempt).data)

class OptionalActivityQuestionViewSet(viewsets.ModelViewSet):
    queryset = OptionalActivityQuestion.objects.all()
    serializer_class = OptionalActivityQuestionSerializer

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsTeacher()]

    def get_queryset(self):
        queryset = OptionalActivityQuestion.objects.all()
        optional_activity_id = self.request.query_params.get(
            "optional_activity_id"
        )
        if optional_activity_id:
            queryset = queryset.filter(optional_activity_id=optional_activity_id)

        if self.request.user.is_superuser:
            return queryset
        if hasattr(self.request.user, "student"):
            return queryset.filter(
                optional_activity__analysis_document__section=self.request.user.student.section,
                optional_activity__activity_type="remedial",
            )
        return queryset.filter(
            optional_activity__analysis_document__teacher=self.request.user
        )

    def perform_create(self, serializer):
        activity = serializer.validated_data["optional_activity"]
        user = self.request.user
        if (
            not user.is_superuser
            and activity.analysis_document.teacher_id != user.pk
        ):
            raise PermissionDenied(
                "You can only add questions to your own activities."
            )
        serializer.save()


class OptionalActivityAnswerViewSet(viewsets.ModelViewSet):
    queryset = OptionalActivityAnswer.objects.all()
    serializer_class = OptionalActivityAnswerSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ["list", "retrieve"]:
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsTeacher()]

    def get_queryset(self):
        user = self.request.user
        queryset = OptionalActivityAnswer.objects.all()

        attempt_id = self.request.query_params.get("optional_activity_attempt_id")
        if attempt_id:
            queryset = queryset.filter(optional_activity_attempt_id=attempt_id)

        if hasattr(user, "student"):
            return queryset.filter(student=user.student)
        if not user.is_superuser:
            return queryset.filter(
                optional_activity_attempt__optional_activity__analysis_document__teacher=user
            )
        return queryset

    def perform_create(self, serializer):
        if hasattr(self.request.user, "student"):
            serializer.save(student=self.request.user.student)
        else:
            serializer.save()

