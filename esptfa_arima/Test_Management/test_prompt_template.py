from django.test import SimpleTestCase
from pydantic import ValidationError

from .prompt_template import (
    GeneratedActivityQuestion,
    GeneratedOptionalActivity,
    GeneratedOptionalActivities,
    PromptTemplate,
    TopicPromptContext,
)


class PromptTemplateTests(SimpleTestCase):
    def setUp(self):
        prompt = PromptTemplate(
            activity_type="remedial",
            topics=[
                TopicPromptContext(
                    topic_mapping_id=10,
                    topic_name="Fractions",
                    subject_name="Mathematics",
                ),
                TopicPromptContext(
                    topic_mapping_id=20,
                    topic_name="Decimals",
                    subject_name="Mathematics",
                ),
            ],
            question_count_per_topic=1,
        )
        self.prompt = prompt

    def test_response_schema_has_no_gemini_unsupported_defaults(self):
        schema = GeneratedOptionalActivities.model_json_schema()
        question_definition = schema["$defs"]["GeneratedActivityQuestion"]
        question_schema = question_definition["properties"]

        self.assertNotIn("default", question_schema["question_choices"])
        self.assertNotIn("default", question_schema["max_score"])
        self.assertIn("question_choices", question_definition["required"])
        self.assertIn("max_score", question_definition["required"])

    def test_render_includes_all_topics_and_bulk_requirements(self):
        rendered = self.prompt.render()

        self.assertIn('"subject_name": "Mathematics"', rendered)
        self.assertIn('"topic_name": "Fractions"', rendered)
        self.assertIn('"topic_name": "Decimals"', rendered)
        self.assertIn("exactly one activity per supplied topic", rendered)
        self.assertIn("exactly 1", rendered)

    def test_duplicate_topic_mappings_are_rejected(self):
        with self.assertRaises(ValidationError):
            PromptTemplate(
                activity_type="optional",
                topics=[
                    TopicPromptContext(topic_mapping_id=10, topic_name="Fractions"),
                    TopicPromptContext(topic_mapping_id=10, topic_name="Decimals"),
                ],
            )

    def test_multiple_choice_requires_matching_distinct_choices(self):
        valid_question = GeneratedActivityQuestion(
            question_type="multiple_choice",
            question_text="What is 1/2 as a decimal?",
            question_choices=["0.25", "0.5", "0.75"],
            correct_answer="0.5",
            max_score=1.0,
        )
        self.assertEqual(valid_question.max_score, 1.0)

        with self.assertRaises(ValidationError):
            GeneratedActivityQuestion(
                question_type="multiple_choice",
                question_text="Choose the answer.",
                question_choices=["A", "B"],
                correct_answer="C",
                max_score=1.0,
            )

        with self.assertRaises(ValidationError):
            GeneratedActivityQuestion(
                question_type="multiple_choice",
                question_text="Choose the answer.",
                question_choices=["A", "a"],
                correct_answer="A",
                max_score=1.0,
            )

    def test_true_false_requires_canonical_answer_and_no_choices(self):
        GeneratedActivityQuestion(
            question_type="true_false",
            question_text="A half is equal to two quarters.",
            question_choices=None,
            correct_answer="True",
            max_score=1.0,
        )

        with self.assertRaises(ValidationError):
            GeneratedActivityQuestion(
                question_type="true_false",
                question_text="A half is equal to two quarters.",
                question_choices=None,
                correct_answer="Yes",
                max_score=1.0,
            )

    def test_bulk_result_requires_one_activity_per_topic_and_orders_by_input(self):
        def activity(topic_mapping_id: int, title: str) -> GeneratedOptionalActivity:
            return GeneratedOptionalActivity(
                topic_mapping_id=topic_mapping_id,
                activity_title=title,
                activity_description="Practice the topic.",
                questions=[
                    {
                        "question_type": "short_answer",
                        "question_text": "Give one example.",
                        "question_choices": None,
                        "correct_answer": "A valid example.",
                        "max_score": 1.0,
                    }
                ],
            )

        generated = GeneratedOptionalActivities(
            activities=[
                activity(20, "Decimal practice"),
                activity(10, "Fraction practice"),
            ]
        )

        validated = self.prompt.validate_result(generated)
        self.assertEqual(
            [activity.topic_mapping_id for activity in validated.activities],
            [10, 20],
        )

        with self.assertRaises(ValueError):
            self.prompt.validate_result(
                GeneratedOptionalActivities(
                    activities=[
                        activity(10, "Fraction practice"),
                        activity(20, "Decimal practice"),
                        activity(30, "Unexpected activity"),
                    ]
                )
            )

        with self.assertRaises(ValueError):
            self.prompt.validate_result(
                GeneratedOptionalActivities(
                    activities=[
                        activity(10, "Fraction practice"),
                        activity(10, "Duplicate fraction activity"),
                    ]
                )
            )

        with self.assertRaises(ValueError):
            self.prompt.validate_result(
                GeneratedOptionalActivities(
                    activities=[activity(10, "Fraction practice")]
                )
            )

        two_questions_prompt = PromptTemplate(
            activity_type="remedial",
            topics=self.prompt.topics,
            question_count_per_topic=2,
        )
        with self.assertRaises(ValueError):
            two_questions_prompt.validate_result(
                GeneratedOptionalActivities(
                    activities=[
                        activity(10, "Fraction practice"),
                        activity(20, "Decimal practice"),
                    ]
                )
            )
