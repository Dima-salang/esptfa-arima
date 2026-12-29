import logging
import uuid
from typing import Dict, List

from django.contrib.auth.models import User
from django.db import IntegrityError, transaction

from Authentication.models import Student, Teacher
from Test_Management.models import (
    AnalysisDocument,
    FormativeAssessmentScore,
    IdempotencyKey,
    TestDraft,
    TestTopic,
    TestTopicMapping,
)

logger = logging.getLogger(__name__)

DEFAULT_POST_TEST_MAX_SCORE = 60.0
PASSING_PERCENTAGE = 0.70


# DRAFT
@transaction.atomic
def get_or_create_draft(idempotency_key: str, user: User, **kwargs):
    try:
        key = uuid.UUID(str(idempotency_key))
    except (ValueError, AttributeError, TypeError) as exc:
        raise ValueError("Idempotency key must be a valid UUID.") from exc

    existing_key = (
        IdempotencyKey.objects.filter(idempotency_key=key, user=user)
        .select_related("user")
        .first()
    )
    if existing_key:
        draft = TestDraft.objects.filter(
            test_draft_id=existing_key.returned_draft_key
        ).first()
        if draft is not None:
            return draft

    draft_kwargs = {
        "title": kwargs.get("title") or "Untitled Test",
        "quarter": kwargs.get("quarter"),
        "subject": kwargs.get("subject"),
        "section_id": kwargs.get("section_id"),
        "test_content": kwargs.get("test_content", {}),
        "status": kwargs.get("status", "draft"),
    }
    try:
        with transaction.atomic():
            draft = TestDraft.objects.create(user_teacher=user, **draft_kwargs)
            IdempotencyKey.objects.create(
                idempotency_key=key,
                user=user,
                returned_draft_key=draft.test_draft_id,
            )
    except IntegrityError:
        existing_key = IdempotencyKey.objects.filter(
            idempotency_key=key, user=user
        ).first()
        if existing_key:
            return TestDraft.objects.filter(
                test_draft_id=existing_key.returned_draft_key
            ).first()
        raise

    return draft


# ANALYSIS DOCUMENT
@transaction.atomic
def create_analysis_document(draft: TestDraft):
    if not Teacher.objects.filter(user_id=draft.user_teacher).exists():
        logger.error("User %s is not a teacher", draft.user_teacher_id)
        raise ValueError("User is not a teacher")

    content = draft.test_content
    if not isinstance(content, dict):
        raise ValueError("Draft content must be an object.")
    topics = content.get("topics")
    scores = content.get("scores")
    if not isinstance(topics, list) or not topics:
        raise ValueError("Draft must include at least one topic.")
    if not isinstance(scores, dict):
        raise ValueError("Draft must include student scores.")

    post_test_max_score = content.get(
        "post_test_max_score", DEFAULT_POST_TEST_MAX_SCORE
    )
    try:
        post_test_max_score = float(post_test_max_score)
    except (TypeError, ValueError) as exc:
        raise ValueError("post_test_max_score must be a number.") from exc

    document = AnalysisDocument.objects.create(
        analysis_doc_title=draft.title,
        quarter=draft.quarter,
        subject=draft.subject,
        teacher=draft.user_teacher,
        section=draft.section_id,
        status=False,
        post_test_max_score=post_test_max_score,
    )

    test_topic_mappings = create_topic_mappings(document, topics)
    process_formative_assessment_scores(document, scores, test_topic_mappings)
    return document


# STARTING ARIMA MODEL
def start_arima_model(document):
    from arima_model.arima_model import arima_driver

    try:
        arima_driver(document)
    except Exception as exc:
        logger.error("Error starting ARIMA model: %s", exc)
        raise


# FORMATIVE ASSESSMENT SCORES
def process_formative_assessment_scores(document, scores, test_topic_mappings):
    """Create the formative assessment scores for an analysis document."""
    mapping_lookup = {
        str(mapping.topic.test_number): mapping for mapping in test_topic_mappings
    }
    students = get_students_by_section(document.section.section_id)
    scores_arr = []

    for lrn, student_topics in scores.items():
        student = students.get(str(lrn))
        if not student:
            logger.error("Student with LRN %s not found in section.", lrn)
            raise Student.DoesNotExist(
                f"Student with LRN {lrn} not found in section."
            )
        if not isinstance(student_topics, dict):
            raise ValueError(f"Scores for student {lrn} must be an object.")

        for score_data in student_topics.values():
            test_num = str(score_data.get("test_number"))
            topic_mapping = mapping_lookup.get(test_num)
            score = _to_float(score_data.get("score"), default=0.0)
            max_score = _to_float(score_data.get("max_score"), default=0.0)
            passing_threshold = max_score * PASSING_PERCENTAGE if max_score > 0 else 0
            scores_arr.append(
                FormativeAssessmentScore(
                    analysis_document=document,
                    student_id=student,
                    test_number=test_num,
                    score=score,
                    topic_mapping=topic_mapping,
                    passing_threshold=passing_threshold,
                )
            )

    if scores_arr:
        FormativeAssessmentScore.objects.bulk_create(scores_arr)


def _to_float(value, default=0.0):
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid numeric score value: {value!r}") from exc


# UTILS
def get_students_by_section(section_id: int) -> Dict[str, Student]:
    students = Student.objects.filter(section_id=section_id)
    return {str(student.lrn): student for student in students}


# TEST TOPICS
def create_topic_mappings(document, topics: List[dict]):
    """Process user-provided topics and create mappings for the document."""
    test_topics = create_topics(document, topics)
    if test_topics is None:
        raise ValueError("Failed to create topics")

    test_mappings = [
        TestTopicMapping(analysis_document=document, topic=topic)
        for topic in test_topics
    ]
    return TestTopicMapping.objects.bulk_create(test_mappings)


def create_topics(document, topics: List[dict]):
    test_topics = []
    for topic in topics:
        if not isinstance(topic, dict):
            raise ValueError("Each topic must be an object.")
        name = str(topic.get("name") or "").strip()
        test_number = topic.get("test_number")
        max_score = topic.get("max_score")
        if not name:
            raise ValueError("Each topic requires a name.")
        if test_number is None or str(test_number).strip() == "":
            raise ValueError(f"Topic '{name}' requires a test number.")
        try:
            max_score = float(max_score)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Topic '{name}' requires a numeric max_score.") from exc
        test_topics.append(
            TestTopic(
                topic_name=name,
                subject=document.subject,
                max_score=max_score,
                test_number=str(test_number),
            )
        )
    return TestTopic.objects.bulk_create(test_topics)
