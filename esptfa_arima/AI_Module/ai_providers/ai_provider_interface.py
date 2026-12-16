import pydantic
from typing import Optional, Annotated
from abc import ABC, abstractmethod

# generate params
class GenerateParams(pydantic.BaseModel):
    prompt: str
    max_tokens:  Annotated[int, pydantic.Field(..., description="The maximum number of tokens to generate.")]
    temperature: Annotated[float, pydantic.Field(..., description="The temperature for text generation.")] = 0.3

    # what the ai should output
    output_shape: type[pydantic.BaseModel] = pydantic.Field(..., description="The expected output shape of the AI model.")


# provider interface
class AIProviderInterface(ABC):
    def __init__(self, api_key: str):
        self.api_key = api_key

    @abstractmethod
    def generate_text(self, params: GenerateParams) -> str:
        raise NotImplementedError("Subclasses must implement this method.")