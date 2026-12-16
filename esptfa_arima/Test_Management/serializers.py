from rest_framework import serializers
from .models import *
from Authentication.models import Teacher
from django.contrib.auth.models import User
from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Avg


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


class TestDraftSerializer(serializers.ModelSerializer):
    subject = SubjectSerializer(read_only=True)
    quarter = QuarterSerializer(read_only=True)
    section_id = SectionSerializer(read_only=True)

    class Meta:
        model = TestDraft
        fields = "__all__"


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
        try:
            stat = AnalysisDocumentStatistic.objects.get(analysis_document=obj)

            # Match the computation in AnalysisDetailPage.tsx:
            # { title: "Class Success %", value: (students with passing_rate >= 75) / (total students) * 100 }
            student_stats = StudentScoresStatistic.objects.filter(analysis_document=obj)
            total_students = student_stats.count()

            if total_students > 0:
                passing_students = student_stats.filter(passing_rate__gte=75).count()
                success_rate = (passing_students / total_students) * 100
            else:
                success_rate = 0

            # Predicted Mean match: average of all student predictions
            avg_predicted = PredictedScore.objects.filter(
                analysis_document=obj
            ).aggregate(avg=Avg("score"))["avg"]
            if avg_predicted is None:
                avg_predicted = stat.mean_passing_threshold

            return {
                "avg_class_score": round(stat.mean, 1),
                "predicted_mean": round(avg_predicted, 1),
                "success_rate": round(success_rate, 1),
            }
        except (AnalysisDocumentStatistic.DoesNotExist, AttributeError):
            return None


class FormativeAssessmentScoreSerializer(serializers.ModelSerializer):
    formative_assessment_number = serializers.ReadOnlyField(source="test_number")
    max_score = serializers.SerializerMethodField()

    class Meta:
        model = FormativeAssessmentScore
        fields = "__all__"

    def get_max_score(self, obj):
        if obj.topic_mapping and obj.topic_mapping.topic:
            return obj.topic_mapping.topic.max_score
        # Fallback to calculating from passing_threshold if topic_mapping is missing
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
    fa_topic_name = serializers.ReadOnlyField(source="fa_topic.topic_name")

    class Meta:
        model = FormativeAssessmentStatistic
        fields = "__all__"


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
