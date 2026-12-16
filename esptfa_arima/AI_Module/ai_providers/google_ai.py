from ai_provider_interface import AIProviderInterface, GenerateParams
from google import genai
from google.genai import types
from errors import OutputShapeValidationError
import pydantic



class GoogleAIProvider(AIProviderInterface):
    def __init__(self, api_key: str, model_name: str):
        super().__init__(api_key)
        self.client = genai.Client(api_key=api_key)
        self.model_name = model_name

    def generate_text(self, params: GenerateParams) -> str:
        """
        Generates text using the Google AI model based on the provided parameters.
        """
        response = self.client.models.generate_content( 
            model=self.model_name, 
            contents=params.prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=list[params.output_shape],
            ),
        )

        # validate the response
        try:
            response = params.output_shape.model_validate_json(response.model_dump_json())
        except pydantic.ValidationError as e:
            raise OutputShapeValidationError(f"Response validation failed. Please try again.")
        
        return response.model_dump_json()