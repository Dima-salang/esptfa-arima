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
from rest_framework.test import APIClient, APITestCase
from Test_Management.models import (
    TestTopic,
    TestTopicMapping,
    OptionalActivity,
    OptionalActivityQuestion,
)
from Test_Management.prompt_template import (
    GeneratedActivityQuestion,
    GeneratedOptionalActivities,
    GeneratedOptionalActivity,
)
from AI_Module.errors import AIProviderError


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

    @patch(
        "Test_Management.services.optional_activity_generation_service.generate_structured_response"
    )
    def test_generation_request_returns_saved_activities(self, generate_response):
        generate_response.return_value = self._generated_activities(
            self.topic_mappings
        ).model_dump_json()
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

        self.assertEqual(response.status_code, 201)
        self.assertEqual(OptionalActivity.objects.count(), 2)
        self.assertEqual(OptionalActivityQuestion.objects.count(), 2)
        generate_response.assert_called_once()

        activities = response.json()["activities"]
        self.assertEqual(len(activities), 2)
        self.assertEqual(
            [item["topic"] for item in activities],
            [mapping.mapping_id for mapping in self.topic_mappings],
        )
        self.assertEqual(len(activities[0]["questions"]), 1)

    @patch(
        "Test_Management.services.optional_activity_generation_service.generate_structured_response",
        side_effect=AIProviderError("provider error"),
    )
    def test_provider_failure_returns_error_without_saving_activities(
        self, generate_response
    ):
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [self.topic_mappings[0].mapping_id],
                "activity_type": "optional",
            }
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("AI provider", response.json()["detail"])
        self.assertEqual(OptionalActivity.objects.count(), 0)
        generate_response.assert_called_once()

    @patch("Test_Management.views.generate_and_save_optional_activities")
    def test_unknown_topic_mapping_is_rejected_without_calling_ai(
        self, generate_activities
    ):
        response = self._post_generation_request(
            {
                "analysis_document_id": self.document.pk,
                "topic_mapping_ids": [999999],
                "activity_type": "optional",
            }
        )

        self.assertEqual(response.status_code, 400)
        generate_activities.assert_not_called()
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


