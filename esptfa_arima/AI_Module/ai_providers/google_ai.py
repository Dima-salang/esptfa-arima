import json
import logging
from typing import Any

from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import ValidationError

from ..errors import AIProviderError, OutputShapeValidationError
from .ai_provider_interface import AIProviderInterface, GenerateParams

logger = logging.getLogger("arima_model")


def _gemini_compatible_response_schema(
    schema: dict[str, Any],
) -> dict[str, Any]:
    _adapt_gemini_schema(schema)
    return schema


def _adapt_gemini_schema(node: Any) -> None:
    if isinstance(node, dict):
        # Gemini's schema model is narrower; Pydantic still validates the full response.
        node.pop("additionalProperties", None)
        node.pop("default", None)
        if "exclusiveMinimum" in node:
            node["minimum"] = node.pop("exclusiveMinimum")
        if "exclusiveMaximum" in node:
            node["maximum"] = node.pop("exclusiveMaximum")
        for value in node.values():
            _adapt_gemini_schema(value)
    elif isinstance(node, list):
        for value in node:
            _adapt_gemini_schema(value)


class GoogleAIProvider(AIProviderInterface):
    def __init__(self, api_key: str, model_name: str):
        super().__init__(api_key)
        self.client = genai.Client(api_key=api_key)
        self.model_name = model_name

    def generate_text(self, params: GenerateParams) -> str:
        response_schema = params.output_shape.model_json_schema()
        logger.debug(
            "Pydantic response schema: output_model=%s schema=%s",
            params.output_shape.__name__,
            json.dumps(response_schema, sort_keys=True),
        )
        response_schema = _gemini_compatible_response_schema(response_schema)
        logger.debug(
            "Gemini-compatible response schema: output_model=%s schema=%s",
            params.output_shape.__name__,
            json.dumps(response_schema, sort_keys=True),
        )
        logger.info(
            "Submitting Google AI request: model=%s output_model=%s prompt_chars=%d "
            "max_output_tokens=%d temperature=%s",
            self.model_name,
            params.output_shape.__name__,
            len(params.prompt),
            params.max_tokens,
            params.temperature,
        )
        try:
            response = self.client.models.generate_content(
                model=self.model_name,
                contents=params.prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=response_schema,
                    max_output_tokens=params.max_tokens,
                    temperature=params.temperature,
                ),
            )
        except APIError as exc:
            logger.exception(
                "Google AI API request failed: model=%s output_model=%s",
                self.model_name,
                params.output_shape.__name__,
            )
            raise AIProviderError("The Google AI request failed.") from exc
        except Exception:
            logger.exception(
                "Google AI request construction or generation failed: model=%s "
                "output_model=%s",
                self.model_name,
                params.output_shape.__name__,
            )
            raise

        if response.text is None:
            logger.error(
                "Google AI returned an empty response: model=%s output_model=%s",
                self.model_name,
                params.output_shape.__name__,
            )
            raise AIProviderError("Google AI returned no text for the structured response.")

        logger.info(
            "Received Google AI response: model=%s output_model=%s response_chars=%d",
            self.model_name,
            params.output_shape.__name__,
            len(response.text),
        )
        logger.debug("Google AI raw response: %s", response.text)

        try:
            validated_response = params.output_shape.model_validate_json(response.text)
        except ValidationError as exc:
            logger.exception(
                "Google AI response failed Pydantic validation: model=%s "
                "output_model=%s response_chars=%d",
                self.model_name,
                params.output_shape.__name__,
                len(response.text),
            )
            raise OutputShapeValidationError(
                "Google AI returned content that did not match the requested schema."
            ) from exc

        logger.info(
            "Google AI response passed Pydantic validation: model=%s output_model=%s "
            "root_fields=%s",
            self.model_name,
            params.output_shape.__name__,
            sorted(validated_response.model_fields_set),
        )
        return validated_response.model_dump_json()