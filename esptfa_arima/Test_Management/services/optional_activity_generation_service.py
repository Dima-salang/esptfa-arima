from django.db import transaction
from django.db.models import F

from AI_Module.services import generate_structured_response
from ..models import (
    AnalysisDocument,
    FormativeAssessmentScore,
    OptionalActivity,
    OptionalActivityQuestion,
    TestTopicMapping,
)
from ..prompt_template import (
    ActivityType,
    GeneratedOptionalActivities,
    PromptTemplate,
    TopicPromptContext,
)

AUTO_REMEDIAL_QUESTION_COUNT = 5


def generate_and_save_optional_activities(
    *,
    analysis_document: AnalysisDocument,
    topic_mappings: list[TestTopicMapping],
    activity_type: ActivityType,
    question_count_per_topic: int,
    attempt_limit: int,
    teacher_instructions: str | None,
) -> list[OptionalActivity]:
    topic_mappings_by_id = {
        topic_mapping.mapping_id: topic_mapping for topic_mapping in topic_mappings
    }
    prompt = PromptTemplate(
        activity_type=activity_type,
        topics=[
            TopicPromptContext(
                topic_mapping_id=mapping.mapping_id,
                topic_name=mapping.topic.topic_name,
                subject_name=(
                    mapping.topic.subject.subject_name
                    if mapping.topic.subject_id
                    else None
                ),
                test_number=mapping.topic.test_number,
                max_score=mapping.topic.max_score,
            )
            for mapping in topic_mappings
        ],
        question_count_per_topic=question_count_per_topic,
        teacher_instructions=teacher_instructions,
    )
    response_json = generate_structured_response(
        prompt.render(),
        GeneratedOptionalActivities,
    )
    generated_activities = GeneratedOptionalActivities.model_validate_json(
        response_json
    )
    generated_activities = prompt.validate_result(generated_activities)

    with transaction.atomic():
        created_activities: list[OptionalActivity] = []
        for generated_activity in generated_activities.activities:
            activity = OptionalActivity.objects.create(
                analysis_document=analysis_document,
                topic=topic_mappings_by_id[generated_activity.topic_mapping_id],
                activity_title=generated_activity.activity_title,
                activity_description=generated_activity.activity_description,
                activity_type=activity_type,
                attempt_limit=attempt_limit,
            )
            OptionalActivityQuestion.objects.bulk_create(
                [
                    OptionalActivityQuestion(
                        optional_activity=activity,
                        **question.model_dump(),
                    )
                    for question in generated_activity.questions
                ]
            )
            created_activities.append(activity)

    return created_activities


def generate_remedial_activities_for_support_topics(
    analysis_document: AnalysisDocument,
) -> list[OptionalActivity]:
    support_topic_mapping_ids = FormativeAssessmentScore.objects.filter(
        analysis_document=analysis_document,
        topic_mapping__isnull=False,
        score__lt=F("passing_threshold"),
    ).values_list("topic_mapping_id", flat=True)
    existing_remedial_topic_ids = OptionalActivity.objects.filter(
        analysis_document=analysis_document,
        activity_type="remedial",
    ).values_list("topic_id", flat=True)
    support_topics = list(
        TestTopicMapping.objects.filter(
            analysis_document=analysis_document,
            mapping_id__in=support_topic_mapping_ids,
        )
        .exclude(mapping_id__in=existing_remedial_topic_ids)
        .select_related("topic", "topic__subject")
        .order_by("mapping_id")
    )
    if not support_topics:
        return []

    return generate_and_save_optional_activities(
        analysis_document=analysis_document,
        topic_mappings=support_topics,
        activity_type="remedial",
        question_count_per_topic=AUTO_REMEDIAL_QUESTION_COUNT,
        attempt_limit=1,
        teacher_instructions=None,
    )
