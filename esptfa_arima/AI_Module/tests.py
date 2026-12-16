from cryptography.fernet import Fernet
from django.core.exceptions import ImproperlyConfigured
from django.db import connection
from django.test import TestCase, override_settings

from .models import AIModel


class AIModelEncryptionTests(TestCase):
    def setUp(self):
        self.key = Fernet.generate_key()
        self.api_key = "provider-secret"

    def test_api_key_is_encrypted_in_database_and_decrypted_when_read(self):
        with override_settings(AI_MODEL_ENCRYPTION_KEY=self.key.decode("ascii")):
            model = AIModel.objects.create(
                name="Test model",
                provider="Google",
                description="Test provider",
                api_key=self.api_key,
            )

            key_column = connection.ops.quote_name(
                AIModel._meta.get_field("api_key").column
            )
            table = connection.ops.quote_name(AIModel._meta.db_table)
            pk_column = connection.ops.quote_name(AIModel._meta.pk.column)
            with connection.cursor() as cursor:
                cursor.execute(
                    f"SELECT {key_column} FROM {table} WHERE {pk_column} = %s",
                    [model.pk],
                )
                stored_value = cursor.fetchone()[0]

            self.assertNotEqual(stored_value, self.api_key)
            self.assertEqual(
                Fernet(self.key).decrypt(stored_value.encode("ascii")).decode("utf-8"),
                self.api_key,
            )
            self.assertEqual(AIModel.objects.get(pk=model.pk).api_key, self.api_key)

    def test_missing_encryption_key_fails_explicitly(self):
        field = AIModel._meta.get_field("api_key")
        with override_settings(AI_MODEL_ENCRYPTION_KEY=None):
            with self.assertRaises(ImproperlyConfigured):
                field.get_prep_value(self.api_key)

    def test_wrong_encryption_key_fails_explicitly(self):
        with override_settings(AI_MODEL_ENCRYPTION_KEY=self.key.decode("ascii")):
            model = AIModel.objects.create(
                name="Test model",
                provider="Google",
                description="Test provider",
                api_key=self.api_key,
            )

        with override_settings(
            AI_MODEL_ENCRYPTION_KEY=Fernet.generate_key().decode("ascii")
        ):
            with self.assertRaises(ImproperlyConfigured):
                AIModel.objects.get(pk=model.pk)
