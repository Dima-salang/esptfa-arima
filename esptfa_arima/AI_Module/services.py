import logging

from pydantic import BaseModel
from django.core.exceptions import ImproperlyConfigured

from .ai_providers.ai_provider_interface import GenerateParams
from .ai_providers.google_ai import GoogleAIProvider
from .errors import AIConfigurationError
from .models import AIModel

logger = logging.getLogger("arima_model")

DEFAULT_MAX_OUTPUT_TOKENS = 8192


def _get_active_model() -> AIModel:
    try:
        active_models = list(
            AIModel.objects.filter(is_active=True).order_by("pk")[:2]
        )
    except ImproperlyConfigured as exc:
        raise AIConfigurationError(
            "The AI model encryption key is missing or invalid."
        ) from exc

    if not active_models:
        raise AIConfigurationError("No active AI model is configured.")
    if len(active_models) > 1:
        raise AIConfigurationError(
            "More than one AI model is active; activate exactly one model."
        )
    return active_models[0]


def generate_structured_response(
    prompt: str,
    output_shape: type[BaseModel],
    *,
    max_tokens: int = DEFAULT_MAX_OUTPUT_TOKENS,
    temperature: float = 0.3,
) -> str:
    logger.info(
        "Starting structured AI generation: output_model=%s prompt_chars=%d",
        output_shape.__name__,
        len(prompt),
    )
    model = _get_active_model()
    if model.provider != "Google":
        logger.error(
            "Unsupported AI provider for structured generation: provider=%s output_model=%s",
            model.provider,
            output_shape.__name__,
        )
        raise AIConfigurationError(
            f"The configured AI provider '{model.provider}' is not supported."
        )

    logger.info(
        "Resolved active AI model: provider=%s model=%s output_model=%s",
        model.provider,
        model.name,
        output_shape.__name__,
    )
    try:
        provider = GoogleAIProvider(api_key=model.api_key, model_name=model.name)
    except ImproperlyConfigured as exc:
        raise AIConfigurationError(
            "The AI model encryption key is missing or invalid."
        ) from exc

    return provider.generate_text(
        GenerateParams(
            prompt=prompt,
            max_tokens=max_tokens,
            temperature=temperature,
            output_shape=output_shape,
        )
    )
