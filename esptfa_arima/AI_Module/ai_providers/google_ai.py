from ai_provider_interface import AIProviderInterface, GenerateParams
from google import genai



class GoogleAIProvider(AIProviderInterface):
    def __init__(self, api_key: str, model_name: str):
        super().__init__(api_key)
        self.client = genai.Client(api_key=api_key)
        self.model_name = model_name

    def generate_text(self, params: GenerateParams) -> str:
        response = self.client.generate_text(model=self.model_name, 
                                             prompt=params.prompt,
                                             max_output_tokens=params.max_tokens, 
                                             temperature=params.temperature)

        # validate the response
        response = params.output_shape.model_validate(response.text)
        
        return response.text