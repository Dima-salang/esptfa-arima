from cryptography.fernet import Fernet
from django.core.exceptions import ImproperlyConfigured
from django.db import connection
from django.test import TestCase, override_settings
from django.contrib.auth.models import User
from django.urls import reverse
from rest_framework.test import APITestCase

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


class AIModelAPITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username="admin", is_staff=True)
        self.client.force_authenticate(self.admin)
        self.encryption_key = Fernet.generate_key().decode("ascii")
        self.url = reverse("ai-model-list")

    def test_api_key_is_write_only_and_active_model_is_unique(self):
        with override_settings(AI_MODEL_ENCRYPTION_KEY=self.encryption_key):
            first = self.client.post(
                self.url,
                {
                    "name": "Gemini Flash",
                    "provider": "Google",
                    "description": "Classroom activity generation",
                    "api_key": "first-secret",
                    "is_active": True,
                },
                format="json",
            )
            second = self.client.post(
                self.url,
                {
                    "name": "Gemini Pro",
                    "provider": "Google",
                    "description": "Backup model",
                    "api_key": "second-secret",
                    "is_active": True,
                },
                format="json",
            )
            self.assertEqual(first.status_code, 201)
            self.assertEqual(second.status_code, 201)
            self.assertNotIn("api_key", first.data)
            self.assertTrue(first.data["has_api_key"])
            self.assertFalse(AIModel.objects.get(pk=first.data["id"]).is_active)
            self.assertTrue(AIModel.objects.get(pk=second.data["id"]).is_active)

    def test_model_management_is_limited_to_staff(self):
        self.client.force_authenticate(User.objects.create_user(username="teacher"))

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 403)
