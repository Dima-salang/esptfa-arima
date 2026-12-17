from django.test import TestCase
from django.urls import reverse
from django.contrib.auth.models import User
from Authentication.models import Student, Teacher
from Test_Management.models import (
    AnalysisDocument,
    Quarter,
    Section,
    Subject,
    TestDraft,
)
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
    FormativeAssessmentScore,
    OptionalActivity,
    OptionalActivityAttempt,
    OptionalActivityQuestion,
)
from Test_Management.services.optional_activity_generation_service import (
    AUTO_REMEDIAL_QUESTION_COUNT,
    generate_remedial_activities_for_support_topics,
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
                            question_choices=None,
                            correct_answer="A suitable explanation.",
                            max_score=1.0,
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


class AutomaticRemedialActivityGenerationTests(APITestCase):
    def setUp(self):
        self.teacher_user = User.objects.create_user(username="teacher")
        self.student_user = User.objects.create_user(username="student")
        self.student = Student.objects.create(
            lrn="123456789012",
            first_name="Ari",
            last_name="Learner",
            user_id=self.student_user,
            section=Section.objects.create(section_name="Class 1"),
        )
        self.subject = Subject.objects.create(subject_name="Mathematics")
        self.document = AnalysisDocument.objects.create(
            analysis_doc_title="Assessment",
            teacher=self.teacher_user,
            section=self.student.section,
        )
        self.support_topic = self._create_topic_mapping("Fractions", "1")
        self.passing_topic = self._create_topic_mapping("Decimals", "2")

    def _create_topic_mapping(self, topic_name: str, test_number: str):
        topic = TestTopic.objects.create(
            topic_name=topic_name,
            subject=self.subject,
            test_number=test_number,
            max_score=10,
        )
        return TestTopicMapping.objects.create(
            analysis_document=self.document,
            topic=topic,
        )

    def _create_score(
        self, topic_mapping: TestTopicMapping, score: float, passing_threshold: float
    ):
        return FormativeAssessmentScore.objects.create(
            analysis_document=self.document,
            student_id=self.student,
            score=score,
            test_number=topic_mapping.topic.test_number,
            topic_mapping=topic_mapping,
            passing_threshold=passing_threshold,
        )

    @patch(
        "Test_Management.services.optional_activity_generation_service.generate_and_save_optional_activities"
    )
    def test_generates_once_for_topics_with_below_threshold_scores(
        self, generate_activities
    ):
        self._create_score(self.support_topic, score=6, passing_threshold=7)
        self._create_score(self.support_topic, score=5, passing_threshold=7)
        self._create_score(self.passing_topic, score=8, passing_threshold=7)
        generate_activities.return_value = []

        result = generate_remedial_activities_for_support_topics(self.document)

        self.assertEqual(result, [])
        generate_activities.assert_called_once_with(
            analysis_document=self.document,
            topic_mappings=[self.support_topic],
            activity_type="remedial",
            question_count_per_topic=AUTO_REMEDIAL_QUESTION_COUNT,
            attempt_limit=1,
            teacher_instructions=None,
        )

    @patch(
        "Test_Management.services.optional_activity_generation_service.generate_and_save_optional_activities"
    )
    def test_skips_generation_when_no_topic_needs_support(self, generate_activities):
        self._create_score(self.support_topic, score=7, passing_threshold=7)
        self._create_score(self.passing_topic, score=8, passing_threshold=7)

        result = generate_remedial_activities_for_support_topics(self.document)

        self.assertEqual(result, [])
        generate_activities.assert_not_called()

    @patch(
        "Test_Management.services.optional_activity_generation_service.generate_and_save_optional_activities"
    )
    def test_skips_topics_with_an_existing_remedial_activity(
        self, generate_activities
    ):
        self._create_score(self.support_topic, score=6, passing_threshold=7)
        OptionalActivity.objects.create(
            analysis_document=self.document,
            topic=self.support_topic,
            activity_title="Existing activity",
            activity_description="Already generated.",
            activity_type="remedial",
        )

        result = generate_remedial_activities_for_support_topics(self.document)

        self.assertEqual(result, [])
        generate_activities.assert_not_called()


class AnalysisDocumentCreationActivityTests(APITestCase):
    def setUp(self):
        self.teacher_user = User.objects.create_user(username="teacher")
        Teacher.objects.create(user_id=self.teacher_user)
        self.api_client = APIClient()
        self.api_client.force_authenticate(user=self.teacher_user)
        self.draft = TestDraft.objects.create(
            user_teacher=self.teacher_user,
            title="Assessment",
            quarter=Quarter.objects.create(quarter_name="Quarter 1"),
            subject=Subject.objects.create(subject_name="Mathematics"),
            section_id=Section.objects.create(section_name="Class 1"),
            test_content={},
        )
        self.document = AnalysisDocument.objects.create(
            analysis_doc_title=self.draft.title,
            teacher=self.teacher_user,
            section=self.draft.section_id,
        )

    def _create_report(self):
        return self.api_client.post(
            reverse("analysis-document-list"),
            {"test_draft_id": str(self.draft.pk)},
            format="json",
        )

    @patch("Test_Management.views.start_arima_model")
    @patch("Test_Management.views.create_analysis_document")
    @patch(
        "Test_Management.views.generate_remedial_activities_for_support_topics"
    )
    def test_report_creation_generates_remedial_activities(
        self, generate_activities, create_document, start_arima
    ):
        create_document.return_value = self.document
        generate_activities.return_value = [object(), object()]

        response = self._create_report()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json()["remedial_activity_generation"],
            {"status": "generated", "count": 2},
        )
        generate_activities.assert_called_once_with(self.document)
        start_arima.assert_called_once_with(self.document)

    @patch("Test_Management.views.start_arima_model")
    @patch("Test_Management.views.create_analysis_document")
    @patch(
        "Test_Management.views.generate_remedial_activities_for_support_topics",
        side_effect=AIProviderError("provider unavailable"),
    )
    def test_report_creation_succeeds_when_activity_generation_fails(
        self, generate_activities, create_document, start_arima
    ):
        create_document.return_value = self.document

        response = self._create_report()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json()["remedial_activity_generation"],
            {
                "status": "failed",
                "detail": "The AI provider could not generate remedial activities.",
            },
        )
        generate_activities.assert_called_once_with(self.document)
        start_arima.assert_called_once_with(self.document)


class StudentRemedialActivityViewTests(APITestCase):
    def setUp(self):
        self.teacher_user = User.objects.create_user(username="teacher")
        Teacher.objects.create(user_id=self.teacher_user)
        self.student_user = User.objects.create_user(username="student")
        self.section = Section.objects.create(section_name="Class 1")
        self.student = Student.objects.create(
            lrn="123456789012",
            first_name="Ari",
            last_name="Learner",
            user_id=self.student_user,
            section=self.section,
        )
        self.document = AnalysisDocument.objects.create(
            analysis_doc_title="Assessment",
            teacher=self.teacher_user,
            section=self.section,
        )
        self.topic = TestTopic.objects.create(topic_name="Fractions")
        self.mapping = TestTopicMapping.objects.create(
            analysis_document=self.document,
            topic=self.topic,
        )
        self.activity = OptionalActivity.objects.create(
            analysis_document=self.document,
            topic=self.mapping,
            activity_title="Fraction practice",
            activity_description="Practice equivalent fractions.",
            activity_type="remedial",
            attempt_limit=1,
        )
        self.question = OptionalActivityQuestion.objects.create(
            optional_activity=self.activity,
            question_type="multiple_choice",
            question_text="Which fraction is equivalent to 1/2?",
            question_choices=["1/3", "2/4"],
            correct_answer="2/4",
            max_score=2,
        )
        self.api_client = APIClient()
        self.api_client.force_authenticate(user=self.student_user)

    def test_student_can_read_activities_without_exposing_answer_keys(self):
        activity_response = self.api_client.get(reverse("optional-activity-list"))
        question_response = self.api_client.get(
            reverse("optional-activity-question-list"),
            {"optional_activity_id": self.activity.pk},
        )

        self.assertEqual(activity_response.status_code, 200)
        self.assertEqual(len(activity_response.data["results"]), 1)
        self.assertEqual(question_response.status_code, 200)
        self.assertNotIn("correct_answer", question_response.data["results"][0])

    def test_student_submission_is_graded_by_the_server_and_attempt_limit_is_enforced(self):
        attempt_response = self.api_client.post(
            reverse("optional-activity-attempt-list"),
            {"optional_activity": self.activity.pk},
            format="json",
        )
        attempt_id = attempt_response.data["attempt_id"]
        submit_response = self.api_client.post(
            reverse("optional-activity-attempt-submit", args=[attempt_id]),
            {
                "answers": [
                    {
                        "question_id": self.question.pk,
                        "answer_choice": "2/4",
                        "is_correct": False,
                        "score_awarded": 0,
                    }
                ]
            },
            format="json",
        )

        self.assertEqual(attempt_response.status_code, 201)
        self.assertEqual(submit_response.status_code, 200)
        self.assertEqual(submit_response.data["score"], 2)
        self.assertTrue(
            OptionalActivityAttempt.objects.get(
                pk=attempt_id
            ).attempt_answers.first().is_correct
        )

        retry_response = self.api_client.post(
            reverse("optional-activity-attempt-list"),
            {"optional_activity": self.activity.pk},
            format="json",
        )
        self.assertEqual(retry_response.status_code, 400)


