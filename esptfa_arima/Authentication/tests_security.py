import os
import sqlite3
import tempfile
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from Authentication.models import Student, Teacher
from Authentication.services import process_manual_import
from Test_Management.models import Section


class RegisterViewSetSecurityTests(APITestCase):
    def setUp(self):
        self.section = Section.objects.create(section_name="Diamond")
        self.student_user = User.objects.create_user(
            username="student", password="StrongPass123!"
        )
        Student.objects.create(
            lrn="123456789012", user_id=self.student_user, section=self.section
        )
        self.client.force_authenticate(user=self.student_user)

    def test_authenticated_user_cannot_list_users_via_register_endpoint(self):
        response = self.client.get(reverse("register-list"))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_authenticated_user_cannot_update_or_delete_accounts(self):
        other = User.objects.create_user(username="other", password="StrongPass123!")

        patch_response = self.client.patch(
            reverse("register-detail", args=[other.pk]),
            {"password": "hacked-password"},
            format="json",
        )
        self.assertIn(patch_response.status_code, (403, 404, 405))

        delete_response = self.client.delete(
            reverse("register-detail", args=[other.pk])
        )
        self.assertIn(delete_response.status_code, (403, 404, 405))

        other.refresh_from_db()
        self.assertTrue(other.check_password("StrongPass123!"))

    def test_me_returns_own_profile(self):
        response = self.client.get(reverse("register-me"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["username"], "student")

    def test_admin_update_hashes_password_instead_of_storing_raw(self):
        admin = User.objects.create_superuser(
            username="admin", password="StrongPass123!"
        )
        target = User.objects.create_user(
            username="target", password="StrongPass123!"
        )
        self.client.force_authenticate(user=admin)

        response = self.client.patch(
            reverse("users-detail", args=[target.pk]),
            {"password": "NewStrongPass456!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        target.refresh_from_db()
        self.assertNotEqual(target.password, "NewStrongPass456!")
        self.assertTrue(target.check_password("NewStrongPass456!"))

    def test_public_registration_creates_inactive_teacher_account(self):
        self.client.force_authenticate(user=None)

        response = self.client.post(
            reverse("register-list"),
            {
                "username": "newteacher",
                "password": "StrongPass123!",
                "first_name": "New",
                "last_name": "Teacher",
                "email": "new@example.com",
                "acc_type": "TEACHER",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        user = User.objects.get(username="newteacher")
        self.assertFalse(user.is_active)
        self.assertTrue(Teacher.objects.filter(user_id=user).exists())

    def test_public_registration_rejects_weak_password(self):
        self.client.force_authenticate(user=None)

        response = self.client.post(
            reverse("register-list"),
            {
                "username": "weak",
                "password": "123",
                "first_name": "Weak",
                "last_name": "Password",
                "acc_type": "TEACHER",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class StudentAndTeacherPermissionTests(APITestCase):
    def setUp(self):
        self.section = Section.objects.create(section_name="Diamond")
        self.other_section = Section.objects.create(section_name="Emerald")
        self.adviser = User.objects.create_user(
            username="adviser", password="StrongPass123!"
        )
        Teacher.objects.create(user_id=self.adviser)
        self.section.adviser = self.adviser
        self.section.save()

        self.other_teacher = User.objects.create_user(
            username="otherteacher", password="StrongPass123!"
        )
        Teacher.objects.create(user_id=self.other_teacher)

        self.student_user = User.objects.create_user(
            username="student", password="StrongPass123!"
        )
        self.student = Student.objects.create(
            lrn="123456789012",
            user_id=self.student_user,
            section=self.section,
        )
        self.other_student_user = User.objects.create_user(
            username="otherstudent", password="StrongPass123!"
        )
        self.other_student = Student.objects.create(
            lrn="123456789013",
            user_id=self.other_student_user,
            section=self.other_section,
        )

    def test_student_cannot_list_students_or_teachers(self):
        self.client.force_authenticate(user=self.student_user)
        self.assertEqual(
            self.client.get(reverse("student-list")).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get(reverse("teacher-list")).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_student_cannot_delete_another_student(self):
        self.client.force_authenticate(user=self.student_user)
        response = self.client.delete(
            reverse("student-detail", args=[self.other_student.lrn])
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(
            Student.objects.filter(lrn=self.other_student.lrn).exists()
        )

    def test_student_can_access_own_profile(self):
        self.client.force_authenticate(user=self.student_user)
        response = self.client.get(reverse("student-me"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["lrn"], self.student.lrn)

    def test_adviser_can_list_students_in_advised_section(self):
        self.client.force_authenticate(user=self.adviser)
        response = self.client.get(
            reverse("student-students-for-section"),
            {"section": self.section.section_id},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["lrn"], self.student.lrn)

    def test_unassigned_teacher_cannot_list_other_section_students(self):
        self.client.force_authenticate(user=self.other_teacher)
        response = self.client.get(
            reverse("student-students-for-section"),
            {"section": self.section.section_id},
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class ForcePasswordResetTests(APITestCase):
    def setUp(self):
        self.section = Section.objects.create(section_name="Diamond")
        self.user = User.objects.create_user(
            username="student", password="OldPass123!"
        )
        self.student = Student.objects.create(
            lrn="123456789012",
            user_id=self.user,
            section=self.section,
            initial_password="OldPass123!",
            requires_password_change=True,
        )
        self.client.force_authenticate(user=self.user)

    def test_weak_password_is_rejected(self):
        response = self.client.post(
            reverse("student-force-password-reset"),
            {"new_password": "12345678"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_valid_password_updates_user_and_clears_flags(self):
        response = self.client.post(
            reverse("student-force-password-reset"),
            {"new_password": "NewStrongPass456!"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.student.refresh_from_db()
        self.assertTrue(self.user.check_password("NewStrongPass456!"))
        self.assertFalse(self.student.requires_password_change)
        self.assertIsNone(self.student.initial_password)

    def test_reset_requires_password_change_flag(self):
        self.student.requires_password_change = False
        self.student.save(update_fields=["requires_password_change"])
        response = self.client.post(
            reverse("student-force-password-reset"),
            {"new_password": "NewStrongPass456!"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class BackupViewTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username="admin", password="StrongPass123!"
        )
        self.client.force_authenticate(user=self.admin)

    def test_export_does_not_write_backup_into_public_media(self):
        media_temp = os.path.join(settings.MEDIA_ROOT, "temp_export.db")
        if os.path.exists(media_temp):
            os.remove(media_temp)
        with tempfile.TemporaryDirectory() as tmp_dir:
            source_path = os.path.join(tmp_dir, "source.db")
            sqlite3.connect(source_path).close()
            with patch(
                "Authentication.views.BackupViewSet._db_path",
                return_value=source_path,
            ):
                response = self.client.get(reverse("backup-export-db"))
                self.assertEqual(response.status_code, status.HTTP_200_OK)
                content = b"".join(response.streaming_content)
                response.close()

        self.assertTrue(content.startswith(b"SQLite format 3"))
        self.assertFalse(os.path.exists(media_temp))

    def test_import_rejects_invalid_database_and_leaves_no_temp_file(self):
        media_temp = os.path.join(settings.MEDIA_ROOT, "temp_import.db")
        if os.path.exists(media_temp):
            os.remove(media_temp)
        upload = SimpleUploadedFile(
            "broken.db", b"this is not a sqlite database", content_type="application/octet-stream"
        )

        response = self.client.post(
            reverse("backup-import-db"), {"backup_file": upload}, format="multipart"
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(os.path.exists(media_temp))

    def test_local_backup_round_trip_and_filename_validation(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            source_path = os.path.join(tmp_dir, "source.db")
            sqlite3.connect(source_path).close()
            with override_settings(BASE_DIR=tmp_dir), patch(
                "Authentication.views.BackupViewSet._db_path",
                return_value=source_path,
            ):
                create_response = self.client.post(
                    reverse("backup-create-local-backup"),
                    {"label": "Test Backup"},
                    format="json",
                )
                self.assertEqual(create_response.status_code, status.HTTP_200_OK)

                list_response = self.client.get(reverse("backup-list-local-backups"))
                self.assertEqual(list_response.status_code, status.HTTP_200_OK)
                self.assertEqual(len(list_response.data), 1)
                filename = list_response.data[0]["filename"]
                self.assertTrue(filename.startswith("backup_"))

                traversal_response = self.client.post(
                    reverse("backup-delete-local-backup"),
                    {"filename": "../esptfa_arima"},
                    format="json",
                )
                self.assertEqual(
                    traversal_response.status_code, status.HTTP_400_BAD_REQUEST
                )

                delete_response = self.client.post(
                    reverse("backup-delete-local-backup"),
                    {"filename": filename},
                    format="json",
                )
                self.assertEqual(delete_response.status_code, status.HTTP_200_OK)


class ManualImportAtomicityTests(APITestCase):
    def setUp(self):
        self.section = Section.objects.create(section_name="Diamond")

    def test_manual_import_validation_failure_rolls_back_all_rows(self):
        students = [
            {
                "lrn": "111111111111",
                "first_name": "John",
                "middle_name": "D",
                "last_name": "Doe",
                "section": self.section.section_id,
            },
            {
                "lrn": "SHORT",
                "first_name": "Jane",
                "middle_name": "E",
                "last_name": "Smith",
                "section": self.section.section_id,
            },
        ]

        with self.assertRaises(Exception):
            process_manual_import(students)

        self.assertEqual(Student.objects.count(), 0)
        self.assertEqual(User.objects.count(), 0)


class LoginThrottleTests(APITestCase):
    def test_login_view_has_scoped_throttle(self):
        from Authentication.views import LoginViewSet

        self.assertEqual(LoginViewSet.throttle_scope, "login")
        self.assertTrue(LoginViewSet.throttle_classes)
