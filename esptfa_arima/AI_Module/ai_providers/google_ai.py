from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import ValidationError

from ..errors import AIProviderError, OutputShapeValidationError
from .ai_provider_interface import AIProviderInterface, GenerateParams


class GoogleAIProvider(AIProviderInterface):
    def __init__(self, api_key: str, model_name: str):
        super().__init__(api_key)
        self.client = genai.Client(api_key=api_key)
        self.model_name = model_name

    def generate_text(self, params: GenerateParams) -> str:
        try:
            response = self.client.models.generate_content(
                model=self.model_name,
                contents=params.prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=params.output_shape,
                    max_output_tokens=params.max_tokens,
                    temperature=params.temperature,
                ),
            )
        except APIError as exc:
            raise AIProviderError("The Google AI request failed.") from exc

        if response.text is None:
            raise AIProviderError("Google AI returned no text for the structured response.")

        try:
            validated_response = params.output_shape.model_validate_json(response.text)
        except ValidationError as exc:
            raise OutputShapeValidationError(
                "Google AI returned content that did not match the requested schema."
            ) from exc

        return validated_response.model_dump_json()