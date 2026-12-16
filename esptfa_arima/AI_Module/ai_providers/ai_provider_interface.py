from abc import ABC, abstractmethod

from pydantic import BaseModel, Field


class GenerateParams(BaseModel):
    prompt: str = Field(min_length=1)
    max_tokens: int = Field(gt=0)
    temperature: float = Field(default=0.3, ge=0, le=2)
    output_shape: type[BaseModel]


# provider interface
class AIProviderInterface(ABC):
    def __init__(self, api_key: str):
        self.api_key = api_key

    @abstractmethod
    def generate_text(self, params: GenerateParams) -> str:
        ...