import os

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import models


class EncryptedTextField(models.TextField):
    description = "Text encrypted with Fernet before being stored"

    @staticmethod
    def _fernet():
        key = getattr(settings, "AI_MODEL_ENCRYPTION_KEY", None) or os.environ.get(
            "AI_MODEL_ENCRYPTION_KEY"
        )
        if not key:
            raise ImproperlyConfigured(
                "Set AI_MODEL_ENCRYPTION_KEY to a Fernet key before storing or "
                "reading AI model API keys."
            )

        try:
            return Fernet(key.encode("ascii") if isinstance(key, str) else key)
        except (TypeError, ValueError, UnicodeError) as exc:
            raise ImproperlyConfigured(
                "AI_MODEL_ENCRYPTION_KEY must be a valid Fernet key."
            ) from exc

    def get_prep_value(self, value):
        value = super().get_prep_value(value)
        if value is None:
            return None
        return self._fernet().encrypt(value.encode("utf-8")).decode("ascii")

    def from_db_value(self, value, expression, connection):
        if value is None:
            return value

        try:
            return self._fernet().decrypt(value.encode("ascii")).decode("utf-8")
        except (InvalidToken, UnicodeError) as exc:
            raise ImproperlyConfigured(
                "Could not decrypt an AI model API key. Check "
                "AI_MODEL_ENCRYPTION_KEY and database integrity."
            ) from exc
