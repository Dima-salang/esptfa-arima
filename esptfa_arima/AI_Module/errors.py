
class AIConfigurationError(Exception):
    """Raised when no usable AI provider configuration is available."""


class AIProviderError(Exception):
    """Raised when an AI provider cannot complete a generation request."""


class OutputShapeValidationError(AIProviderError):
    """Raised when the AI model's output does not match the expected shape."""