from django.contrib.auth.models import User
from rest_framework import serializers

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
    Student,
    StudentScoresStatistic,
    Subject,
    TeacherAssignment,
    TestDraft,
    TestTopic,
    TestTopicMapping,
)


class SubjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = Subject
        fields = "__all__"


class QuarterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Quarter
        fields = "__all__"


class TeacherUserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "first_name", "last_name", "name"]

    def get_name(self, obj):
        return f"{obj.first_name} {obj.last_name}".strip() or obj.username


class SectionSerializer(serializers.ModelSerializer):
    adviser_details = TeacherUserSerializer(source="adviser", read_only=True)

    class Meta:
        model = Section
        fields = ["section_id", "section_name", "adviser", "adviser_details"]


class TeacherAssignmentSerializer(serializers.ModelSerializer):
    teacher_details = TeacherUserSerializer(source="teacher", read_only=True)
    subject_details = SubjectSerializer(source="subject", read_only=True)
    section_details = SectionSerializer(source="section", read_only=True)

    class Meta:
        model = TeacherAssignment
        fields = "__all__"


class TestDraftCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = TestDraft
        fields = [
            "title",
            "quarter",
            "subject",
            "section_id",
            "test_content",
            "status",
        ]

    def validate_title(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Title is required.")
        return value

    def validate_test_content(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("test_content must be an object.")
        return value


class TestDraftSerializer(serializers.ModelSerializer):
    subject = serializers.PrimaryKeyRelatedField(
        queryset=Subject.objects.all(), required=False
    )
    quarter = serializers.PrimaryKeyRelatedField(
        queryset=Quarter.objects.all(), required=False
    )
    section_id = serializers.PrimaryKeyRelatedField(
        queryset=Section.objects.all(), required=False
    )

    class Meta:
        model = TestDraft
        fields = "__all__"

    def validate_test_content(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("test_content must be an object.")
        return value

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["subject"] = (
            SubjectSerializer(instance.subject).data if instance.subject_id else None
        )
        data["quarter"] = (
            QuarterSerializer(instance.quarter).data if instance.quarter_id else None
        )
        data["section_id"] = (
            SectionSerializer(instance.section_id).data if instance.section_id else None
        )
        return data


class IdempotencyKeySerializer(serializers.ModelSerializer):
    class Meta:
        model = IdempotencyKey
        fields = "__all__"


class StudentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Student
        fields = "__all__"


class AnalysisDocumentSerializer(serializers.ModelSerializer):
    quarter = QuarterSerializer(read_only=True)
    subject = SubjectSerializer(read_only=True)
    section_id = SectionSerializer(source="section", read_only=True)
    statistics = serializers.SerializerMethodField()

    class Meta:
        model = AnalysisDocument
        fields = "__all__"

    def get_statistics(self, obj):
        stats = list(obj.analysisdocumentstatistic_set.all())
        if not stats:
            return None
        stat = stats[0]

        # Match AnalysisDetailPage.tsx: students with passing_rate >= 75 over total students.
        student_stats = list(obj.studentscoresstatistic_set.all())
        total_students = len(student_stats)
        passing_students = sum(
            1
            for entry in student_stats
            if entry.passing_rate is not None and entry.passing_rate >= 75
        )
        success_rate = (
            (passing_students / total_students) * 100 if total_students else 0
        )

        # Predicted mean: average of all student predictions, falling back to the threshold.
        predictions = list(obj.predictedscore_set.all())
        if predictions:
            avg_predicted = sum(prediction.score for prediction in predictions) / len(
                predictions
            )
        else:
            avg_predicted = stat.mean_passing_threshold

        return {
            "avg_class_score": round(stat.mean, 1),
            "predicted_mean": round(avg_predicted, 1),
            "success_rate": round(success_rate, 1),
        }


class FormativeAssessmentScoreSerializer(serializers.ModelSerializer):
    formative_assessment_number = serializers.ReadOnlyField(source="test_number")
    max_score = serializers.SerializerMethodField()

    class Meta:
        model = FormativeAssessmentScore
        fields = "__all__"

    def get_max_score(self, obj):
        if obj.topic_mapping and obj.topic_mapping.topic:
            return obj.topic_mapping.topic.max_score
        if obj.passing_threshold:
            return obj.passing_threshold / 0.75
        return 0


class PredictedScoreSerializer(serializers.ModelSerializer):
    formative_assessment_number = serializers.ReadOnlyField(source="test_number")

    class Meta:
        model = PredictedScore
        fields = "__all__"


class TestTopicSerializer(serializers.ModelSerializer):
    class Meta:
        model = TestTopic
        fields = "__all__"


class TestTopicMappingSerializer(serializers.ModelSerializer):
    class Meta:
        model = TestTopicMapping
        fields = "__all__"


class AnalysisDocumentStatisticSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnalysisDocumentStatistic
        fields = "__all__"


class AnalysisDocumentInsightsSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnalysisDocumentInsights
        fields = "__all__"


class FormativeAssessmentStatisticSerializer(serializers.ModelSerializer):
    id = serializers.ReadOnlyField(source="formative_assessment_statistic_id")
    fa_topic_name = serializers.SerializerMethodField()

    class Meta:
        model = FormativeAssessmentStatistic
        fields = "__all__"

    def get_fa_topic_name(self, obj):
        return obj.fa_topic.topic_name if obj.fa_topic_id else None


class StudentScoresStatisticSerializer(serializers.ModelSerializer):
    class Meta:
        model = StudentScoresStatistic
        fields = "__all__"


class ActualPostTestSerializer(serializers.ModelSerializer):
    student_name = serializers.ReadOnlyField(source="student.full_name")

    class Meta:
        model = ActualPostTest
        fields = "__all__"


class AnalysisGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = AnalysisGroup
        fields = "__all__"
        read_only_fields = ["teacher"]

    def validate_analysis_documents(self, documents):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated or user.is_superuser:
            return documents
        invalid = [
            document
            for document in documents
            if document.teacher_id != user.pk
        ]
        if invalid:
            raise serializers.ValidationError(
                "You can only add your own analysis documents to a group."
            )
        return documents


class AnalysisGroupDetailSerializer(serializers.ModelSerializer):
    analysis_documents = AnalysisDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = AnalysisGroup
        fields = "__all__"
        read_only_fields = ["teacher"]


"""
OPTIONAL ACTIVITIES
"""


class OptionalActivitySerializer(serializers.ModelSerializer):
    class Meta:
        model = OptionalActivity
        fields = "__all__"

    def validate_activity_title(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Activity title is required.")
        return value

    def validate_attempt_limit(self, value):
        if value < 1:
            raise serializers.ValidationError("Attempt limit must be at least 1.")
        return value

    def validate(self, attrs):
        instance = self.instance
        document = attrs.get(
            "analysis_document", getattr(instance, "analysis_document", None)
        )
        topic = attrs.get("topic", getattr(instance, "topic", None))

        request = self.context.get("request")
        user = getattr(request, "user", None)
        if (
            user
            and user.is_authenticated
            and not user.is_superuser
            and document is not None
            and document.teacher_id != user.pk
        ):
            raise serializers.ValidationError(
                {
                    "analysis_document": (
                        "You can only create activities for your own analysis documents."
                    )
                }
            )
        if topic is not None and document is not None:
            if topic.analysis_document_id != document.pk:
                raise serializers.ValidationError(
                    {
                        "topic": (
                            "The topic mapping does not belong to the selected analysis document."
                        )
                    }
                )
        return attrs


class OptionalActivityAttemptSerializer(serializers.ModelSerializer):
    student_name = serializers.ReadOnlyField(source="student.full_name")

    class Meta:
        model = OptionalActivityAttempt
        fields = "__all__"


class OptionalActivityQuestionSerializer(serializers.ModelSerializer):
    class Meta:
        model = OptionalActivityQuestion
        fields = "__all__"

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")
        if request and hasattr(request.user, "student"):
            fields.pop("correct_answer", None)
        return fields


class OptionalActivityWithQuestionsSerializer(serializers.ModelSerializer):
    questions = OptionalActivityQuestionSerializer(
        many=True, read_only=True, source="activity_questions"
    )

    class Meta:
        model = OptionalActivity
        fields = (
            "optional_activity_id",
            "analysis_document",
            "topic",
            "activity_title",
            "activity_description",
            "activity_type",
            "attempt_limit",
            "created_at",
            "updated_at",
            "questions",
        )


class OptionalActivityGenerationRequestSerializer(serializers.Serializer):
    analysis_document_id = serializers.IntegerField(min_value=1)
    topic_mapping_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), allow_empty=False
    )
    activity_type = serializers.ChoiceField(
        choices=(("remedial", "Remedial"), ("optional", "Optional"))
    )
    question_count_per_topic = serializers.IntegerField(
        min_value=1, max_value=20, default=5
    )
    attempt_limit = serializers.IntegerField(min_value=1, default=1)
    teacher_instructions = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=1000,
        default=None,
    )

    def validate_topic_mapping_ids(self, topic_mapping_ids):
        if len(topic_mapping_ids) != len(set(topic_mapping_ids)):
            raise serializers.ValidationError(
                "Each topic mapping may only be included once."
            )
        return topic_mapping_ids


class OptionalActivityAnswerSerializer(serializers.ModelSerializer):
    student_name = serializers.ReadOnlyField(source="student.full_name")

    class Meta:
        model = OptionalActivityAnswer
        fields = "__all__"
