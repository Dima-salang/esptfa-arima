from django.db import transaction

from AI_Module.services import generate_structured_response
from ..models import (
    AnalysisDocument,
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
