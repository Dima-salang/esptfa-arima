import logging
from typing import TypedDict, cast

from celery import shared_task
from django.db import transaction
from django.utils import timezone
from pydantic import ValidationError as PydanticValidationError

from AI_Module.errors import AIConfigurationError, AIProviderError
from AI_Module.services import generate_structured_response
from .models import (
    AnalysisDocument,
    OptionalActivity,
    OptionalActivityGenerationJob,
    OptionalActivityQuestion,
    TestTopicMapping,
)
from .prompt_template import (
    ActivityType,
    GeneratedOptionalActivities,
    PromptTemplate,
    TopicPromptContext,
)
from .serializers import OptionalActivityGenerationRequestSerializer

logger = logging.getLogger(__name__)


class OptionalActivityGenerationRequestData(TypedDict):
    analysis_document_id: int
    topic_mapping_ids: list[int]
    activity_type: ActivityType
    question_count_per_topic: int
    attempt_limit: int
    teacher_instructions: str | None


def _mark_job_failed(job_id: str, message: str) -> None:
    now = timezone.now()
    OptionalActivityGenerationJob.objects.filter(pk=job_id).update(
        status=OptionalActivityGenerationJob.Status.FAILED,
        error_message=message,
        completed_at=now,
        updated_at=now,
    )


@shared_task(
    bind=True,
    acks_late=True,
    reject_on_worker_lost=True,
    name="Test_Management.generate_optional_activity_job",
)
def generate_optional_activity_job(self, job_id: str) -> None:
    did_start = OptionalActivityGenerationJob.objects.filter(
        pk=job_id, status=OptionalActivityGenerationJob.Status.QUEUED
    ).update(
        status=OptionalActivityGenerationJob.Status.RUNNING,
        celery_task_id=self.request.id,
        updated_at=timezone.now(),
    )
    if not did_start:
        job_state = OptionalActivityGenerationJob.objects.filter(pk=job_id).values(
            "status", "celery_task_id"
        ).first()
        if (
            job_state is None
            or job_state["status"] != OptionalActivityGenerationJob.Status.RUNNING
            or job_state["celery_task_id"] != self.request.id
        ):
            return

    try:
        job = OptionalActivityGenerationJob.objects.select_related(
            "analysis_document"
        ).get(pk=job_id)
        request_serializer = OptionalActivityGenerationRequestSerializer(
            data=job.request_data
        )
        request_serializer.is_valid(raise_exception=True)
        request_data = cast(
            OptionalActivityGenerationRequestData,
            request_serializer.validated_data,
        )

        analysis_document = AnalysisDocument.objects.get(
            pk=request_data["analysis_document_id"]
        )
        topic_mappings = list(
            TestTopicMapping.objects.filter(
                analysis_document=analysis_document,
                mapping_id__in=request_data["topic_mapping_ids"],
            ).select_related("topic", "topic__subject")
        )
        topic_mappings_by_id = {
            topic_mapping.mapping_id: topic_mapping
            for topic_mapping in topic_mappings
        }
        if len(topic_mappings_by_id) != len(request_data["topic_mapping_ids"]):
            raise ValueError(
                "One or more topics no longer belong to this analysis document."
            )

        prompt = PromptTemplate(
            activity_type=request_data["activity_type"],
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
                for mapping in (
                    topic_mappings_by_id[topic_id]
                    for topic_id in request_data["topic_mapping_ids"]
                )
            ],
            question_count_per_topic=request_data["question_count_per_topic"],
            teacher_instructions=request_data["teacher_instructions"],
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
            created_activities = []
            for generated_activity in generated_activities.activities:
                activity = OptionalActivity.objects.create(
                    analysis_document=analysis_document,
                    topic=topic_mappings_by_id[
                        generated_activity.topic_mapping_id
                    ],
                    activity_title=generated_activity.activity_title,
                    activity_description=generated_activity.activity_description,
                    activity_type=request_data["activity_type"],
                    attempt_limit=request_data["attempt_limit"],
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

            job.status = OptionalActivityGenerationJob.Status.COMPLETED
            job.result_activity_ids = [
                activity.pk for activity in created_activities
            ]
            job.error_message = ""
            job.completed_at = timezone.now()
            job.save(
                update_fields=[
                    "status",
                    "result_activity_ids",
                    "error_message",
                    "completed_at",
                    "updated_at",
                ]
            )
    except AIConfigurationError as exc:
        _mark_job_failed(job_id, str(exc))
        raise
    except AIProviderError:
        _mark_job_failed(
            job_id,
            "The AI provider could not generate the requested activities.",
        )
        logger.exception("AI provider failed to generate optional activities.")
        raise
    except (PydanticValidationError, ValueError):
        _mark_job_failed(
            job_id,
            "The AI returned invalid activity content; nothing was saved.",
        )
        logger.exception("AI returned invalid optional activity content.")
        raise
    except Exception:
        _mark_job_failed(
            job_id,
            "Activity generation failed unexpectedly. Please try again.",
        )
        logger.exception(
            "Unexpected failure while generating activities for job %s.", job_id
        )
        raise
