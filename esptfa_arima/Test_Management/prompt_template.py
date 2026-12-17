from __future__ import annotations

import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ActivityType = Literal["remedial", "optional"]
QuestionType = Literal["multiple_choice", "true_false", "short_answer"]


class TopicPromptContext(BaseModel):
    """Topic data supplied to the bulk activity-generation prompt."""

    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )

    topic_mapping_id: int = Field(
        gt=0,
        description="Existing TestTopicMapping ID used to associate the generated activity.",
    )
    topic_name: str = Field(min_length=1, max_length=100)
    subject_name: str | None = None
    test_number: str | None = Field(default=None, max_length=15)
    max_score: float | None = Field(default=None, ge=0)


class PromptTemplate(BaseModel):
    """Context and prompt builder for generating one activity per topic."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    activity_type: ActivityType
    topics: list[TopicPromptContext] = Field(min_length=1)
    question_count_per_topic: int = Field(default=5, ge=1, le=20)
    teacher_instructions: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_unique_topic_mappings(self) -> PromptTemplate:
        topic_mapping_ids = [topic.topic_mapping_id for topic in self.topics]
        if len(topic_mapping_ids) != len(set(topic_mapping_ids)):
            raise ValueError("Each topic mapping may only be included once.")
        return self

    def render(self) -> str:
        activity_goal = {
            "remedial": (
                "Provide scaffolded practice that helps students address "
                "misconceptions about each topic."
            ),
            "optional": (
                "Provide engaging enrichment that extends students' learning "
                "about each topic."
            ),
        }[self.activity_type]
        topics_json = json.dumps(
            [topic.model_dump(exclude_none=True) for topic in self.topics],
            ensure_ascii=False,
            indent=2,
        )
        teacher_instructions = self.teacher_instructions or "None"

        return (
            "Generate one student-facing learning activity for every supplied "
            "topic. Do not combine topics or omit any topic.\n"
            f"Activity type: {self.activity_type}\n"
            f"Goal: {activity_goal}\n"
            f"Questions per activity: exactly {self.question_count_per_topic}\n"
            f"Teacher instructions: {teacher_instructions}\n"
            "Use the supplied topic_mapping_id as a reference only. Copy it "
            "exactly into the corresponding generated activity; do not invent "
            "or change IDs.\n"
            f"Topics:\n{topics_json}\n\n"
            "Return one object matching the response schema, with an activities "
            "array containing exactly one activity per supplied topic. For each "
            "question, use one of these types: multiple_choice, true_false, or "
            "short_answer. Multiple-choice questions must have 2 to 5 distinct "
            "choices and a correct_answer that exactly matches one choice. "
            "True/false questions must use correct_answer 'True' or 'False' and "
            "set question_choices to null. Short-answer questions must provide "
            "an expected answer in correct_answer and set question_choices to "
            "null. Each question must include a positive max_score. Do not "
            "include database IDs other than "
            "the supplied topic_mapping_id, timestamps, student responses, or "
            "attempt records."
        )

    def validate_result(
        self, result: GeneratedOptionalActivities
    ) -> GeneratedOptionalActivities:
        expected_topic_ids = [topic.topic_mapping_id for topic in self.topics]
        generated_topic_ids = [
            activity.topic_mapping_id for activity in result.activities
        ]
        if (
            len(generated_topic_ids) != len(expected_topic_ids)
            or set(generated_topic_ids) != set(expected_topic_ids)
        ):
            raise ValueError(
                "Generation must return exactly one activity for every supplied topic."
            )

        for activity in result.activities:
            if len(activity.questions) != self.question_count_per_topic:
                raise ValueError(
                    "Each generated activity must contain exactly "
                    f"{self.question_count_per_topic} questions."
                )

        activities_by_topic = {
            activity.topic_mapping_id: activity for activity in result.activities
        }
        return result.model_copy(
            update={
                "activities": [
                    activities_by_topic[topic_id] for topic_id in expected_topic_ids
                ]
            }
        )


class GeneratedActivityQuestion(BaseModel):
    """One generated question, matching the content fields of the Django model."""

    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )

    question_type: QuestionType
    question_text: str = Field(min_length=1)
    question_choices: list[str] | None = Field(
        min_length=2,
        max_length=5,
        description="Distinct answer choices for multiple-choice questions only.",
    )
    correct_answer: str = Field(min_length=1)
    max_score: float = Field(gt=0)

    @model_validator(mode="after")
    def validate_answer_shape(self) -> GeneratedActivityQuestion:
        if self.question_type == "multiple_choice":
            if self.question_choices is None:
                raise ValueError("Multiple-choice questions require choices.")

            normalized_choices = [
                choice.casefold() for choice in self.question_choices
            ]
            if len(set(normalized_choices)) != len(normalized_choices):
                raise ValueError("Multiple-choice choices must be distinct.")
            if self.correct_answer not in self.question_choices:
                raise ValueError(
                    "The correct answer must exactly match one of the choices."
                )
        elif self.question_choices is not None:
            raise ValueError(
                "Only multiple-choice questions may include question_choices."
            )

        if (
            self.question_type == "true_false"
            and self.correct_answer.casefold() not in {"true", "false"}
        ):
            raise ValueError(
                "True/false questions must use 'True' or 'False' as the answer."
            )

        return self


class GeneratedOptionalActivity(BaseModel):
    """AI-generated content associated with one existing topic mapping."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    topic_mapping_id: int = Field(gt=0)
    activity_title: str = Field(min_length=1, max_length=100)
    activity_description: str = Field(min_length=1)
    questions: list[GeneratedActivityQuestion] = Field(min_length=1, max_length=20)


class GeneratedOptionalActivities(BaseModel):
    """The complete response from one bulk generation call."""

    model_config = ConfigDict(extra="forbid")

    activities: list[GeneratedOptionalActivity] = Field(min_length=1)
