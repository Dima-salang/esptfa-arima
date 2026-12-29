import uuid

from django.contrib.auth.models import User
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from Authentication.models import Student, Teacher
from Test_Management.models import (
    ActualPostTest,
    AnalysisDocument,
    AnalysisDocumentStatistic,
    AnalysisGroup,
    FormativeAssessmentScore,
    FormativeAssessmentStatistic,
    OptionalActivity,
    OptionalActivityAttempt,
    OptionalActivityQuestion,
    Quarter,
    Section,
    StudentScoresStatistic,
    Subject,
    TeacherAssignment,
    TestDraft,
    TestTopic,
    TestTopicMapping,
)


class TestManagementFixtureMixin:
    def build_fixture(self):
        self.section = Section.objects.create(section_name="Diamond")
        self.other_section = Section.objects.create(section_name="Emerald")
        self.subject = Subject.objects.create(subject_name="Mathematics")
        self.quarter = Quarter.objects.create(quarter_name="Quarter 1")

        self.teacher = User.objects.create_user(
            username="teacher", password="StrongPass123!"
        )
        Teacher.objects.create(user_id=self.teacher)
        self.other_teacher = User.objects.create_user(
            username="otherteacher", password="StrongPass123!"
        )
        Teacher.objects.create(user_id=self.other_teacher)
        TeacherAssignment.objects.create(
            teacher=self.teacher, section=self.section, subject=self.subject
        )

        self.student_user = User.objects.create_user(
            username="student", password="StrongPass123!"
        )
        self.student = Student.objects.create(
            lrn="123456789012",
            first_name="Juan",
            last_name="Dela Cruz",
            user_id=self.student_user,
            section=self.section,
        )

        self.document = AnalysisDocument.objects.create(
            analysis_doc_title="First Quarter Math",
            teacher=self.teacher,
            section=self.section,
            subject=self.subject,
            quarter=self.quarter,
            post_test_max_score=60,
        )
        self.other_document = AnalysisDocument.objects.create(
            analysis_doc_title="Other Teacher Math",
            teacher=self.other_teacher,
            section=self.section,
            subject=self.subject,
            quarter=self.quarter,
            post_test_max_score=60,
        )
        self.topic = TestTopic.objects.create(
            topic_name="Algebra",
            subject=self.subject,
            max_score=50,
            test_number="1",
        )
        self.mapping = TestTopicMapping.objects.create(
            analysis_document=self.document, topic=self.topic
        )
        self.other_mapping = TestTopicMapping.objects.create(
            analysis_document=self.other_document, topic=self.topic
        )


class TestDraftSecurityTests(TestManagementFixtureMixin, APITestCase):
    def setUp(self):
        self.build_fixture()
        self.client.force_authenticate(user=self.teacher)

    def _payload(self):
        return {
            "title": "Unit Test",
            "quarter": self.quarter.pk,
            "subject": self.subject.pk,
            "section_id": self.section.pk,
            "test_content": {"topics": [], "scores": {}},
            "status": "draft",
        }

    def test_create_draft_is_idempotent_and_does_not_overwrite_replay(self):
        key = str(uuid.uuid4())
        first = self.client.post(
            reverse("test-draft-list"),
            self._payload(),
            format="json",
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED, first.data)

        changed = self._payload()
        changed["title"] = "Overwritten?"
        replay = self.client.post(
            reverse("test-draft-list"),
            changed,
            format="json",
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.assertEqual(replay.status_code, status.HTTP_200_OK)
        self.assertEqual(str(replay.data["test_draft_id"]), str(first.data["test_draft_id"]))
        draft = TestDraft.objects.get(test_draft_id=first.data["test_draft_id"])
        self.assertEqual(draft.title, "Unit Test")
        self.assertEqual(TestDraft.objects.count(), 1)

    def test_invalid_idempotency_key_is_rejected(self):
        response = self.client.post(
            reverse("test-draft-list"),
            self._payload(),
            format="json",
            HTTP_IDEMPOTENCY_KEY="not-a-uuid",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_idempotency_key_from_other_user_conflicts(self):
        key = str(uuid.uuid4())
        self.client.post(
            reverse("test-draft-list"),
            self._payload(),
            format="json",
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.client.force_authenticate(user=self.other_teacher)
        response = self.client.post(
            reverse("test-draft-list"),
            self._payload(),
            format="json",
            HTTP_IDEMPOTENCY_KEY=key,
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_create_document_validates_ownership_and_content(self):
        from unittest.mock import patch

        draft = TestDraft.objects.create(
            user_teacher=self.teacher,
            title="Valid Draft",
            quarter=self.quarter,
            subject=self.subject,
            section_id=self.section,
            test_content={"topics": [], "scores": {}},
        )
        with patch("Test_Management.views.start_arima_model"):
            response = self.client.post(
                reverse("analysis-document-list"),
                {"test_draft_id": str(draft.pk)},
                format="json",
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.client.force_authenticate(user=self.other_teacher)
        with patch("Test_Management.views.start_arima_model"):
            forbidden = self.client.post(
                reverse("analysis-document-list"),
                {"test_draft_id": str(draft.pk)},
                format="json",
            )
        self.assertEqual(forbidden.status_code, status.HTTP_404_NOT_FOUND)


class StatisticsAccessTests(TestManagementFixtureMixin, APITestCase):
    def setUp(self):
        self.build_fixture()
        AnalysisDocumentStatistic.objects.create(
            analysis_document=self.document,
            mean=80,
            standard_deviation=5,
            median=80,
            minimum=60,
            maximum=100,
            mode=80,
            total_students=1,
            mean_passing_threshold=70,
        )
        FormativeAssessmentStatistic.objects.create(
            formative_assessment_number="1",
            analysis_document=self.document,
            fa_topic=self.topic,
            mean=80,
            standard_deviation=5,
            median=80,
            minimum=60,
            maximum=100,
            mode=80,
            passing_rate=100,
            failing_rate=0,
            passing_threshold=35,
            max_score=50,
        )
        StudentScoresStatistic.objects.create(
            analysis_document=self.document,
            student=self.student,
            mean=80,
            standard_deviation=5,
            median=80,
            minimum=60,
            maximum=100,
            mode=80,
            passing_rate=100,
            failing_rate=0,
            sum_scores=40,
            max_possible_score=50,
        )
        FormativeAssessmentScore.objects.create(
            analysis_document=self.document,
            student_id=self.student,
            test_number="1",
            score=40,
            topic_mapping=self.mapping,
            passing_threshold=35,
        )

    def test_other_teacher_cannot_read_document_statistics(self):
        self.client.force_authenticate(user=self.other_teacher)
        for url_name in (
            "analysis-document-statistic-list",
            "formative-assessment-statistic-list",
            "student-scores-statistic-list",
        ):
            response = self.client.get(
                reverse(url_name), {"analysis_document_id": self.document.pk}
            )
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertEqual(response.data["results"], [], url_name)

    def test_teacher_cannot_write_statistics(self):
        self.client.force_authenticate(user=self.teacher)
        response = self.client.post(
            reverse("analysis-document-statistic-list"),
            {
                "analysis_document": self.document.pk,
                "mean": 1,
                "standard_deviation": 1,
                "median": 1,
                "minimum": 1,
                "maximum": 1,
                "mode": 1,
                "total_students": 1,
                "mean_passing_threshold": 1,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_document_statistics_are_aggregated_without_extra_queries(self):
        self.client.force_authenticate(user=self.teacher)
        # Session user lookup, document, and three prefetched statistic tables.
        with self.assertNumQueries(5):
            response = self.client.get(
                reverse("analysis-document-detail", args=[self.document.pk])
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertAlmostEqual(response.data["statistics"]["avg_class_score"], 80.0)
        self.assertAlmostEqual(response.data["statistics"]["success_rate"], 100.0)


class ActualPostTestTests(TestManagementFixtureMixin, APITestCase):
    def setUp(self):
        self.build_fixture()
        self.client.force_authenticate(user=self.teacher)

    def test_bulk_upload_rejects_other_teachers_document(self):
        response = self.client.post(
            reverse("actual-post-test-bulk-upload"),
            {
                "analysis_document_id": self.other_document.pk,
                "scores": [{"lrn": self.student.lrn, "score": 40}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(ActualPostTest.objects.exists())

    def test_bulk_upload_rejects_out_of_range_score(self):
        response = self.client.post(
            reverse("actual-post-test-bulk-upload"),
            {
                "analysis_document_id": self.document.pk,
                "scores": [{"lrn": self.student.lrn, "score": 61}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        response = self.client.post(
            reverse("actual-post-test-bulk-upload"),
            {
                "analysis_document_id": self.document.pk,
                "scores": [{"lrn": self.student.lrn, "score": -1}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_bulk_upload_creates_then_updates_scores(self):
        first = self.client.post(
            reverse("actual-post-test-bulk-upload"),
            {
                "analysis_document_id": self.document.pk,
                "scores": [{"lrn": self.student.lrn, "score": 40}],
            },
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        second = self.client.post(
            reverse("actual-post-test-bulk-upload"),
            {
                "analysis_document_id": self.document.pk,
                "scores": [{"lrn": self.student.lrn, "score": 50}],
            },
            format="json",
        )
        self.assertEqual(second.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ActualPostTest.objects.count(), 1)
        self.assertEqual(ActualPostTest.objects.get().score, 50)

    def test_teacher_cannot_create_actual_score_for_other_document_via_crud(self):
        response = self.client.post(
            reverse("actual-post-test-list"),
            {
                "analysis_document": self.other_document.pk,
                "student": self.student.lrn,
                "score": 40,
                "max_score": 60,
                "status": "Pass",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(ActualPostTest.objects.exists())


class OptionalActivityTests(TestManagementFixtureMixin, APITestCase):
    def setUp(self):
        self.build_fixture()

    def test_teacher_cannot_create_activity_for_other_teachers_document(self):
        self.client.force_authenticate(user=self.other_teacher)
        response = self.client.post(
            reverse("optional-activity-list"),
            {
                "analysis_document": self.document.pk,
                "topic": self.mapping.pk,
                "activity_title": "Practice",
                "activity_description": "Practice algebra",
                "activity_type": "optional",
                "attempt_limit": 1,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_teacher_can_create_activity_for_own_document(self):
        self.client.force_authenticate(user=self.teacher)
        response = self.client.post(
            reverse("optional-activity-list"),
            {
                "analysis_document": self.document.pk,
                "topic": self.mapping.pk,
                "activity_title": "Practice",
                "activity_description": "Practice algebra",
                "activity_type": "optional",
                "attempt_limit": 1,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_activity_topic_must_belong_to_document(self):
        self.client.force_authenticate(user=self.teacher)
        response = self.client.post(
            reverse("optional-activity-list"),
            {
                "analysis_document": self.document.pk,
                "topic": self.other_mapping.pk,
                "activity_title": "Practice",
                "activity_description": "Practice algebra",
                "activity_type": "optional",
                "attempt_limit": 0,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_activity_attempt_can_only_be_submitted_once(self):
        activity = OptionalActivity.objects.create(
            analysis_document=self.document,
            topic=self.mapping,
            activity_title="Practice",
            activity_description="Practice algebra",
            activity_type="remedial",
            attempt_limit=2,
        )
        question = OptionalActivityQuestion.objects.create(
            optional_activity=activity,
            question_type="multiple_choice",
            question_text="2 + 2?",
            question_choices=["3", "4"],
            correct_answer="4",
            max_score=1,
        )
        attempt = OptionalActivityAttempt.objects.create(
            optional_activity=activity, student=self.student
        )
        self.client.force_authenticate(user=self.student_user)
        payload = {
            "answers": [{"question_id": question.question_id, "answer_choice": "4"}]
        }
        first = self.client.post(
            reverse("optional-activity-attempt-submit", args=[attempt.pk]),
            payload,
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK, first.data)
        self.assertEqual(first.data["score"], 1)
        second = self.client.post(
            reverse("optional-activity-attempt-submit", args=[attempt.pk]),
            payload,
            format="json",
        )
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(attempt.attempt_answers.count(), 1)


class MiscPermissionTests(TestManagementFixtureMixin, APITestCase):
    def setUp(self):
        self.build_fixture()

    def test_section_list_is_public_but_writes_require_admin(self):
        response = self.client.get(reverse("section-list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.post(
            reverse("section-list"), {"section_name": "Ruby"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.client.force_authenticate(user=self.teacher)
        response = self.client.post(
            reverse("section-list"), {"section_name": "Ruby"}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_teacher_can_read_own_and_assigned_subjects_but_not_write(self):
        other_subject = Subject.objects.create(subject_name="Science")
        self.client.force_authenticate(user=self.student_user)
        student_response = self.client.get(reverse("subject-list"))
        self.assertIn(
            other_subject.pk,
            [item["subject_id"] for item in student_response.data["results"]],
        )

        self.client.force_authenticate(user=self.teacher)
        teacher_response = self.client.get(reverse("subject-list"))
        self.assertEqual(
            [item["subject_id"] for item in teacher_response.data["results"]],
            [self.subject.pk],
        )
        write_response = self.client.post(
            reverse("subject-list"), {"subject_name": "English"}, format="json"
        )
        self.assertEqual(write_response.status_code, status.HTTP_403_FORBIDDEN)

    def test_analysis_group_rejects_other_teachers_documents(self):
        self.client.force_authenticate(user=self.teacher)
        response = self.client.post(
            reverse("analysis-group-list"),
            {
                "group_name": "Cross Teacher",
                "analysis_documents": [self.other_document.pk],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        response = self.client.post(
            reverse("analysis-group-list"),
            {
                "group_name": "Own Group",
                "analysis_documents": [self.document.pk],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertTrue(AnalysisGroup.objects.filter(group_name="Own Group").exists())

    def test_pagination_page_size_is_honored(self):
        Section.objects.create(section_name="Ruby")
        self.client.force_authenticate(user=self.teacher)
        response = self.client.get(reverse("subject-list"), {"page_size": 1})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(len(response.data["results"]), 1)
