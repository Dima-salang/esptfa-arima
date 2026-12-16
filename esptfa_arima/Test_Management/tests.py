from django.test import TestCase
from django.urls import reverse
from django.contrib.auth.models import User
from Authentication.models import Teacher
from Test_Management.models import AnalysisDocument, Section, Subject, Quarter
from Test_Management.forms import AnalysisDocumentForm
from django.core.files.uploadedfile import SimpleUploadedFile
import os
from django.conf import settings
from unittest.mock import patch
from typing import Any, cast
from celery import Task
from rest_framework.test import APIClient, APITestCase
from kombu.exceptions import OperationalError
from Test_Management.models import (
    TestTopic,
    TestTopicMapping,
    OptionalActivity,
    OptionalActivityQuestion,
    OptionalActivityGenerationJob,
)
from Test_Management.prompt_template import (
    GeneratedActivityQuestion,
    GeneratedOptionalActivities,
    GeneratedOptionalActivity,
)
from AI_Module.errors import AIProviderError
from Test_Management.tasks import generate_optional_activity_job


class OptionalActivityGenerationViewTests(APITestCase):
    def setUp(self):
        self.teacher_user = User.objects.create_user(username="teacher")
        Teacher.objects.create(user_id=self.teacher_user)
        self.api_client = APIClient()
        self.api_client.force_authenticate(user=self.teacher_user)

        self.subject = Subject.objects.create(subject_name="Mathematics")
        self.section = Section.objects.create(section_name="Class 1")
        self.document = AnalysisDocument.objects.create(
            analysis_doc_title="Assessment",
            teacher=self.teacher_user,
            section=self.section,
        )
        self.topic_mappings = []
        for topic_name, test_number in (
            ("Fractions", "1"),
            ("Decimals", "2"),
        ):
            topic = TestTopic.objects.create(
                topic_name=topic_name,
                subject=self.subject,
                test_number=test_number,
                max_score=10,
            )
            self.topic_mappings.append(
                TestTopicMapping.objects.create(
                    analysis_document=self.document,
                    topic=topic,
                )
            )

    def _post_generation_request(self, data: dict[str, object]) -> Any:
        return cast(
            Any,
            self.api_client.post(
                reverse("optional-activity-ai-generate"),
                data,
                format="json",
            ),
        )

    @staticmethod
    def _generated_activities(topic_mappings):
        return GeneratedOptionalActivities(
            activities=[
                GeneratedOptionalActivity(
                    topic_mapping_id=mapping.mapping_id,
                    activity_title=f"{mapping.topic.topic_name} practice",
                    activity_description="Practice the topic.",
                    questions=[
                        GeneratedActivityQuestion(
                            question_type="short_answer",
                            question_text=f"Explain {mapping.topic.topic_name}.",
                            correct_answer="A suitable explanation.",
                        )
                    ],
                )
                for mapping in topic_mappings
            ]
        )

    @patch("Test_Management.views.generate_optional_activity_job.delay")
    def test_generation_request_queues_job_without_blocking(self, enqueue):
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [
                    mapping.mapping_id for mapping in self.topic_mappings
                ],
                "activity_type": "optional",
                "question_count_per_topic": 1,
            }
        )

        self.assertEqual(response.status_code, 202)
        job = OptionalActivityGenerationJob.objects.get(
            pk=response.json()["job_id"]
        )
        self.assertEqual(job.status, OptionalActivityGenerationJob.Status.QUEUED)
        enqueue.assert_called_once_with(str(job.job_id))
        self.assertEqual(OptionalActivity.objects.count(), 0)

    @patch("Test_Management.tasks.generate_structured_response")
    def test_worker_generates_once_and_status_endpoint_returns_saved_activities(
        self, generate_response
    ):
        generate_response.return_value = self._generated_activities(
            self.topic_mappings
        ).model_dump_json()
        with patch("Test_Management.views.generate_optional_activity_job.delay"):
            queued_response = self._post_generation_request(
                {
                    "analysis_document_id": self.document.pk,
                    "topic_mapping_ids": [
                        mapping.mapping_id for mapping in self.topic_mappings
                    ],
                    "activity_type": "optional",
                    "question_count_per_topic": 1,
                }
            )

        job_id = queued_response.json()["job_id"]
        cast(Task, generate_optional_activity_job).run(job_id)

        job = OptionalActivityGenerationJob.objects.get(
            pk=job_id
        )
        self.assertEqual(job.status, OptionalActivityGenerationJob.Status.COMPLETED)
        self.assertEqual(OptionalActivity.objects.count(), 2)
        self.assertEqual(OptionalActivityQuestion.objects.count(), 2)
        generate_response.assert_called_once()

        status_response = cast(
            Any,
            self.api_client.get(
                reverse(
                    "optional-activity-generation-status",
                    kwargs={"job_id": job.job_id},
                )
            ),
        )
        self.assertEqual(status_response.status_code, 200)
        status_data = status_response.json()
        self.assertEqual(status_data["status"], "completed")
        self.assertEqual(len(status_data["activities"]), 2)
        self.assertEqual(
            [item["topic"] for item in status_data["activities"]],
            [mapping.mapping_id for mapping in self.topic_mappings],
        )

    @patch(
        "Test_Management.tasks.generate_structured_response",
        side_effect=AIProviderError("provider error"),
    )
    def test_worker_failure_is_reported_by_status_endpoint(self, generate_response):
        with patch("Test_Management.views.generate_optional_activity_job.delay"):
            queued_response = self._post_generation_request(
                {
                    "analysis_document_id": self.document.pk,
                    "topic_mapping_ids": [self.topic_mappings[0].mapping_id],
                    "activity_type": "optional",
                }
            )

        with self.assertRaises(AIProviderError):
            cast(Task, generate_optional_activity_job).run(
                queued_response.json()["job_id"]
            )

        status_response = cast(
            Any,
            self.api_client.get(
                reverse(
                    "optional-activity-generation-status",
                    kwargs={"job_id": queued_response.json()["job_id"]},
                )
            ),
        )
        self.assertEqual(status_response.status_code, 200)
        status_data = status_response.json()
        self.assertEqual(status_data["status"], "failed")
        self.assertIn("AI provider", status_data["error"])
        self.assertEqual(OptionalActivity.objects.count(), 0)
        generate_response.assert_called_once()

    def test_status_endpoint_does_not_expose_another_teachers_job(self):
        other_user = User.objects.create_user(username="other-teacher")
        Teacher.objects.create(user_id=other_user)
        other_document = AnalysisDocument.objects.create(
            analysis_doc_title="Other assessment",
            teacher=other_user,
            section=self.section,
        )
        job = OptionalActivityGenerationJob.objects.create(
            requested_by=other_user,
            analysis_document=other_document,
            request_data={
                "analysis_document_id": other_document.pk,
                "topic_mapping_ids": [self.topic_mappings[0].mapping_id],
                "activity_type": "optional",
                "question_count_per_topic": 5,
                "attempt_limit": 1,
                "teacher_instructions": None,
            },
        )

        response = cast(
            Any,
            self.api_client.get(
                reverse(
                    "optional-activity-generation-status",
                    kwargs={"job_id": job.job_id},
                )
            ),
        )

        self.assertEqual(response.status_code, 404)

    @patch(
        "Test_Management.views.generate_optional_activity_job.delay",
        side_effect=OperationalError("broker unavailable"),
    )
    def test_unavailable_broker_returns_service_unavailable(self, enqueue):
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [self.topic_mappings[0].mapping_id],
                "activity_type": "optional",
            }
        )

        self.assertEqual(response.status_code, 503)
        job = OptionalActivityGenerationJob.objects.get(
            pk=response.json()["job_id"],
            requested_by=self.teacher_user,
        )
        self.assertEqual(job.status, OptionalActivityGenerationJob.Status.FAILED)
        enqueue.assert_called_once()

    @patch("Test_Management.views.generate_optional_activity_job.delay")
    def test_unknown_topic_mapping_is_rejected_without_calling_ai(
        self, enqueue
    ):
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [999999],
                "activity_type": "optional",
            }
        )

        self.assertEqual(response.status_code, 400)
        enqueue.assert_not_called()
        self.assertEqual(OptionalActivity.objects.count(), 0)

    def test_duplicate_topic_mapping_ids_are_rejected(self):
        mapping_id = self.topic_mappings[0].mapping_id
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [mapping_id, mapping_id],
                "activity_type": "optional",
            }
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("topic_mapping_ids", response.json())


