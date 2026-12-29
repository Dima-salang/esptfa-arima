import datetime
import logging
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import connections, transaction
from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.viewsets import ModelViewSet
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView

from Test_Management.models import AnalysisDocument, Section, Subject
from Test_Management.permissions.permissions import IsTeacher

from .models import Student, Teacher
from .permissions import IsAdminUser
from .serializers import (
    AdminUserSerializer,
    StudentSerializer,
    TeacherSerializer,
    UserSerializer,
)
from .services import process_csv_import, process_manual_import, register_user

logger = logging.getLogger(__name__)

USER_RELATED_FIELDS = (
    "teacher",
    "student",
    "student__section",
    "advising_section",
)


def _users_with_profiles():
    return User.objects.select_related(*USER_RELATED_FIELDS)


class UserViewSet(viewsets.ModelViewSet):
    serializer_class = AdminUserSerializer
    permission_classes = [permissions.IsAuthenticated, IsAdminUser]
    filter_backends = [
        DjangoFilterBackend,
        filters.SearchFilter,
        filters.OrderingFilter,
    ]
    filterset_fields = ["is_active", "is_superuser"]
    search_fields = ["username", "email", "first_name", "last_name"]
    ordering_fields = ["username", "email", "date_joined", "last_login"]

    def get_queryset(self):
        queryset = _users_with_profiles().order_by("-date_joined")
        acc_type = self.request.query_params.get("acc_type", None)
        if acc_type:
            acc_type_upper = acc_type.upper()
            if acc_type_upper == "TEACHER":
                queryset = queryset.filter(teacher__isnull=False)
            elif acc_type_upper == "STUDENT":
                queryset = queryset.filter(student__isnull=False)
            elif acc_type_upper == "ADMIN":
                queryset = queryset.filter(is_superuser=True)
        return queryset


@method_decorator(csrf_exempt, name="dispatch")
class LoginViewSet(viewsets.ViewSet):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def create(self, request):
        username = request.data.get("username")
        password = request.data.get("password")

        logger.info("Login attempt for user: %s", username)

        user = authenticate(request, username=username, password=password)
        if user is None:
            # Distinguish a pending account from invalid credentials for UX.
            try:
                temp_user = User.objects.get(username=username)
                if temp_user.check_password(password) and not temp_user.is_active:
                    logger.warning(
                        "Login failed: user %s is pending approval.", username
                    )
                    return Response(
                        {"detail": "Your account is pending administrator approval."},
                        status=status.HTTP_403_FORBIDDEN,
                    )
            except User.DoesNotExist:
                pass

            logger.warning("Login failed: invalid credentials for user %s", username)
            return Response(
                {"detail": "Invalid credentials"}, status=status.HTTP_401_UNAUTHORIZED
            )

        if not user.is_active:
            logger.warning("Login failed: user %s account is disabled.", username)
            return Response(
                {"detail": "Your account is disabled."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            refresh = RefreshToken.for_user(user)
            user_data = UserSerializer(user).data
            response = Response({"user": user_data}, status=status.HTTP_200_OK)
            response.set_cookie(
                key=settings.SIMPLE_JWT["AUTH_COOKIE"],
                value=str(refresh.access_token),
                max_age=settings.SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"].total_seconds(),
                secure=settings.SIMPLE_JWT["AUTH_COOKIE_SECURE"],
                httponly=settings.SIMPLE_JWT["AUTH_COOKIE_HTTP_ONLY"],
                samesite=settings.SIMPLE_JWT["AUTH_COOKIE_SAMESITE"],
                path="/",
            )
            response.set_cookie(
                key=settings.SIMPLE_JWT["AUTH_COOKIE_REFRESH"],
                value=str(refresh),
                max_age=settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds(),
                secure=settings.SIMPLE_JWT["AUTH_COOKIE_SECURE"],
                httponly=settings.SIMPLE_JWT["AUTH_COOKIE_HTTP_ONLY"],
                samesite=settings.SIMPLE_JWT["AUTH_COOKIE_SAMESITE"],
                path="/",
            )
            logger.info("User %s logged in successfully.", username)
            return response
        except Exception:
            logger.exception("Token creation error for user %s", username)
            return Response(
                {"detail": "Unable to complete sign in. Please try again."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


@method_decorator(csrf_exempt, name="dispatch")
class RegisterViewSet(ModelViewSet):
    """Public registration plus the authenticated ``me`` endpoint."""

    serializer_class = UserSerializer
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return _users_with_profiles().order_by("-date_joined")

    def get_permissions(self):
        if self.action == "create":
            return [AllowAny()]
        if self.action == "me":
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    @action(
        detail=False, methods=["get"], permission_classes=[permissions.IsAuthenticated]
    )
    def me(self, request):
        serializer = self.get_serializer(request.user)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            register_user(
                serializer.validated_data.get("username"),
                serializer.validated_data.get("password"),
                serializer.validated_data.get("first_name"),
                serializer.validated_data.get("middle_name"),
                serializer.validated_data.get("last_name"),
                serializer.validated_data.get("email"),
                serializer.validated_data.get("acc_type"),
                serializer.validated_data.get("lrn"),
                serializer.validated_data.get("section"),
            )
        except ValidationError as exc:
            raise DRFValidationError(detail=exc.messages) from exc
        except Exception:
            logger.exception("Unexpected registration failure for %s", request.data.get("username"))
            return Response(
                {"detail": "Unable to create the account. Please try again later."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(
            {
                "message": "Your account has been created successfully. Please wait for approval from the administrator."
            },
            status=status.HTTP_201_CREATED,
        )


class TeacherViewSet(viewsets.ModelViewSet):
    serializer_class = TeacherSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Teacher.objects.select_related(
            "user_id",
            "user_id__teacher",
            "user_id__advising_section",
            "user_id__student",
        ).all()

    def get_permissions(self):
        if self.action == "me":
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    @action(detail=False, methods=["get"])
    def me(self, request):
        teacher = Teacher.objects.filter(user_id=request.user).first()
        if not teacher:
            return Response(
                {"detail": "Teacher profile not found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = self.get_serializer(teacher)
        return Response(serializer.data)


@method_decorator(csrf_exempt, name="dispatch")
class LogoutViewSet(viewsets.ViewSet):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def create(self, request):
        refresh_token = request.COOKIES.get(settings.SIMPLE_JWT["AUTH_COOKIE_REFRESH"])
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except TokenError:
                logger.info("Logout received an expired or invalid refresh token.")

        response = Response(
            {"detail": "Successfully logged out"}, status=status.HTTP_200_OK
        )
        response.delete_cookie(settings.SIMPLE_JWT["AUTH_COOKIE"], path="/")
        response.delete_cookie(settings.SIMPLE_JWT["AUTH_COOKIE_REFRESH"], path="/")
        logger.info("User %s logged out successfully.", request.user)
        return response


class SystemStatsViewSet(viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated, IsAdminUser]

    def list(self, request):
        return Response(
            {
                "total_students": Student.objects.count(),
                "total_teachers": Teacher.objects.count(),
                "total_sections": Section.objects.count(),
                "total_subjects": Subject.objects.count(),
                "total_documents": AnalysisDocument.objects.count(),
            }
        )


class StudentViewSet(ModelViewSet):
    serializer_class = StudentSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    filterset_fields = ["section"]
    search_fields = ["first_name", "last_name", "lrn", "user_id__email"]

    def get_queryset(self):
        return Student.objects.select_related(
            "section",
            "user_id",
            "user_id__student",
            "user_id__teacher",
            "user_id__advising_section",
        ).all()

    def get_permissions(self):
        if self.action in {"force_password_reset", "me"}:
            return [permissions.IsAuthenticated()]
        if self.action in {
            "students_for_section",
            "adviser_bulk_import_csv",
            "adviser_manual_import",
        }:
            return [permissions.IsAuthenticated(), IsTeacher()]
        return [permissions.IsAuthenticated(), IsAdminUser()]

    @action(
        detail=False, methods=["post"], permission_classes=[permissions.IsAuthenticated]
    )
    def force_password_reset(self, request):
        user = request.user
        student = Student.objects.filter(user_id=user).first()
        if not student:
            return Response(
                {"detail": "Only students can perform this action."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if not student.requires_password_change:
            return Response(
                {"detail": "A password change is not required for this account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_password = request.data.get("new_password")
        if not new_password:
            return Response(
                {"detail": "New password is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            validate_password(new_password, user=user)
        except ValidationError as exc:
            return Response(
                {"detail": " ".join(exc.messages)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            user.set_password(new_password)
            user.save(update_fields=["password"])
            student.initial_password = None
            student.requires_password_change = False
            student.save(
                update_fields=["initial_password", "requires_password_change"]
            )
            for token in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=token)

        return Response(
            {"detail": "Password reset successfully."}, status=status.HTTP_200_OK
        )

    @action(detail=False, methods=["get"], permission_classes=[IsTeacher])
    def students_for_section(self, request):
        section_id = request.query_params.get("section")
        if not section_id:
            return Response(
                {"detail": "Section is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        sections = Section.objects.all()
        if not request.user.is_superuser:
            sections = sections.filter(
                Q(adviser=request.user)
                | Q(teacherassignment__teacher=request.user)
                | Q(analysisdocument__teacher=request.user)
            ).distinct()
        section = get_object_or_404(sections, pk=section_id)

        students = Student.objects.filter(section=section).select_related(
            "section",
            "user_id",
            "user_id__student",
            "user_id__student__section",
            "user_id__teacher",
            "user_id__advising_section",
        )
        serializer = StudentSerializer(
            students, many=True, context={"request": request}
        )
        return Response(serializer.data)

    @action(detail=False, methods=["post"], permission_classes=[IsTeacher])
    def adviser_bulk_import_csv(self, request):
        file = request.FILES.get("student_import_file")
        if not file:
            return Response(
                {"detail": "No file provided"}, status=status.HTTP_400_BAD_REQUEST
            )

        # Check if the teacher has an advisory section
        advising_section = Section.objects.filter(adviser=request.user).first()
        if not advising_section:
            return Response(
                {"detail": "You are not an adviser of any section."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            # We pass the advising_section to ensure only students for this section are allowed
            process_csv_import(file, allowed_section=advising_section)
        except DRFValidationError as exc:
            logger.warning("Adviser CSV import rejected: %s", exc.detail)
            return Response(
                {"detail": exc.detail}, status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as exc:
            logger.exception("Adviser CSV import failed.")
            return Response(
                {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
            )

        return Response(
            {
                "detail": f"Students imported successfully to {advising_section.section_name}"
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["post"], permission_classes=[IsTeacher])
    def adviser_manual_import(self, request):
        students = request.data.get("students", [])
        if not students:
            return Response(
                {"detail": "No student data provided"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check if the teacher has an advisory section
        advising_section = Section.objects.filter(adviser=request.user).first()
        if not advising_section:
            return Response(
                {"detail": "You are not an adviser of any section."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            process_manual_import(students, allowed_section=advising_section)
        except DRFValidationError as exc:
            error_msg = exc.detail
            if isinstance(error_msg, list) and error_msg:
                error_msg = error_msg[0]
            return Response(
                {"detail": str(error_msg)}, status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as exc:
            logger.exception("Adviser manual import failed.")
            return Response(
                {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
            )

        return Response(
            {
                "detail": f"Students enrolled successfully to {advising_section.section_name}"
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["get"])
    def me(self, request):
        student = Student.objects.filter(user_id=request.user).first()
        if not student:
            return Response(
                {"detail": "Student profile not found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        serializer = self.get_serializer(student)
        return Response(serializer.data)

    # for csv convenience importing
    @action(detail=False, methods=["post"], permission_classes=[IsAdminUser])
    def bulk_import_csv(self, request):
        # get the file from the request
        file = request.FILES.get("student_import_file")
        if not file:
            return Response(
                {"detail": "No file provided"}, status=status.HTTP_400_BAD_REQUEST
            )

        # pass into services
        try:
            process_csv_import(file)
        except DRFValidationError as exc:
            error_msg = exc.detail
            if isinstance(error_msg, list) and error_msg:
                error_msg = error_msg[0]
            return Response(
                {"detail": str(error_msg)}, status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as exc:
            logger.exception("Bulk CSV import failed.")
            return Response(
                {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
            )
        return Response(
            {"detail": "Students imported successfully"}, status=status.HTTP_200_OK
        )

    # for manual importing
    # accepts array of students
    @action(detail=False, methods=["post"], permission_classes=[IsAdminUser])
    def manual_import(self, request):
        # get the students from the request
        students = request.data.get("students", [])

        # pass into services
        try:
            process_manual_import(students)
        except DRFValidationError as exc:
            error_msg = exc.detail
            if isinstance(error_msg, list) and error_msg:
                error_msg = error_msg[0]
            return Response(
                {"detail": str(error_msg)}, status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as exc:
            logger.exception("Manual import failed.")
            return Response(
                {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
            )
        return Response(
            {"detail": "Students imported successfully"}, status=status.HTTP_200_OK
        )


from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework_simplejwt.exceptions import TokenError



@method_decorator(csrf_exempt, name="dispatch")
class CookieTokenRefreshView(TokenRefreshView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "token_refresh"

    def post(self, request, *args, **kwargs):
        refresh_token = request.COOKIES.get(settings.SIMPLE_JWT["AUTH_COOKIE_REFRESH"])

        if not refresh_token:
            logger.error("Token refresh skipped: No refresh cookie found.")
            return Response(
                {"detail": "Authentication credentials were not provided."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        request.data["refresh"] = refresh_token

        try:
            response = super().post(request, *args, **kwargs)
        except Exception:
            logger.exception("Token refresh failed.")
            raise

        if response.status_code == 200:
            access_token = response.data.get("access")
            refresh_token = response.data.get("refresh")

            response.set_cookie(
                key=settings.SIMPLE_JWT["AUTH_COOKIE"],
                value=access_token,
                max_age=settings.SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"].total_seconds(),
                secure=settings.SIMPLE_JWT["AUTH_COOKIE_SECURE"],
                httponly=settings.SIMPLE_JWT["AUTH_COOKIE_HTTP_ONLY"],
                samesite=settings.SIMPLE_JWT["AUTH_COOKIE_SAMESITE"],
                path="/",
            )
            if refresh_token:
                response.set_cookie(
                    key=settings.SIMPLE_JWT["AUTH_COOKIE_REFRESH"],
                    value=refresh_token,
                    max_age=settings.SIMPLE_JWT[
                        "REFRESH_TOKEN_LIFETIME"
                    ].total_seconds(),
                    secure=settings.SIMPLE_JWT["AUTH_COOKIE_SECURE"],
                    httponly=settings.SIMPLE_JWT["AUTH_COOKIE_HTTP_ONLY"],
                    samesite=settings.SIMPLE_JWT["AUTH_COOKIE_SAMESITE"],
                    path="/",
                )

            # Remove tokens from response body for security
            response.data.pop("access", None)
            response.data.pop("refresh", None)
            logger.info("Successfully refreshed session cookies.")

        return response


class _DeletingFileResponse(FileResponse):
    """FileResponse that removes its temporary source file once closed."""

    def __init__(self, *args, delete_path=None, **kwargs):
        self._delete_path = delete_path
        super().__init__(*args, **kwargs)

    def close(self):
        super().close()
        path, self._delete_path = self._delete_path, None
        if path and os.path.exists(path):
            try:
                os.remove(path)
            except OSError:
                logger.warning("Could not remove temporary backup file %s", path)


class BackupViewSet(viewsets.ViewSet):
    """Database export, import, and local backup management (SQLite only)."""

    permission_classes = [permissions.IsAuthenticated, IsAdminUser]
    MAX_UPLOAD_BYTES = 100 * 1024 * 1024

    def _db_path(self):
        database = settings.DATABASES["default"]
        if "sqlite3" not in database.get("ENGINE", ""):
            raise RuntimeError("Database backup is only supported for SQLite.")
        return os.path.abspath(database["NAME"])

    @staticmethod
    def _backup_dir():
        return os.path.abspath(os.path.join(settings.BASE_DIR, "backups"))

    @staticmethod
    def _sqlite_backup(source_path, target_path):
        src = sqlite3.connect(source_path)
        try:
            dst = sqlite3.connect(target_path)
            try:
                with dst:
                    src.backup(dst)
            finally:
                dst.close()
        finally:
            src.close()

    @staticmethod
    def _validate_sqlite_backup(path):
        uri = f"{Path(path).resolve().as_uri()}?mode=ro"
        try:
            conn = sqlite3.connect(uri, uri=True)
            try:
                integrity = conn.execute("PRAGMA integrity_check").fetchone()
                tables = {
                    row[0]
                    for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table'"
                    )
                }
            finally:
                conn.close()
        except sqlite3.DatabaseError as exc:
            raise ValueError("Invalid database file format.") from exc

        if not integrity or integrity[0] != "ok":
            raise ValueError("Backup file failed the SQLite integrity check.")
        if "auth_user" not in tables or not any(
            table.startswith("Test_Management_") for table in tables
        ):
            raise ValueError(
                "Invalid backup file. Required application tables are missing."
            )

    def _restore_from_file(self, source_path):
        target_path = self._db_path()
        for connection in connections.all():
            connection.close()
        for suffix in ("-wal", "-shm"):
            sidecar = target_path + suffix
            if os.path.exists(sidecar):
                os.remove(sidecar)
        shutil.copyfile(source_path, target_path)

    def _local_backup_path(self, filename):
        filename = os.path.basename(str(filename or ""))
        if not (filename.startswith("backup_") and filename.endswith(".db")):
            return None
        backup_dir = self._backup_dir()
        path = os.path.abspath(os.path.join(backup_dir, filename))
        if os.path.commonpath([path, backup_dir]) != backup_dir:
            return None
        return path

    @action(detail=False, methods=["get"])
    def export_db(self, request):
        """Export the current database state as a downloadable backup file."""
        try:
            db_path = self._db_path()
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if not os.path.exists(db_path):
            return Response(
                {"detail": "Database file not found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        fd, temp_path = tempfile.mkstemp(prefix="esptfa_export_", suffix=".db")
        os.close(fd)
        try:
            self._sqlite_backup(db_path, temp_path)
            filename = (
                f"esptfa_backup_{datetime.datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
            )
            return _DeletingFileResponse(
                open(temp_path, "rb"),
                as_attachment=True,
                filename=filename,
                delete_path=temp_path,
            )
        except Exception:
            logger.exception("Database export failed.")
            if os.path.exists(temp_path):
                os.remove(temp_path)
            return Response(
                {"detail": "Database export failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=False, methods=["post"], parser_classes=[MultiPartParser])
    def import_db(self, request):
        """Upload a previously saved backup file to restore the database."""
        file_obj = request.FILES.get("backup_file")
        if not file_obj:
            return Response(
                {"detail": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST
            )
        if file_obj.size and file_obj.size > self.MAX_UPLOAD_BYTES:
            return Response(
                {"detail": "Backup file is too large."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with tempfile.TemporaryDirectory(prefix="esptfa_import_") as tmp_dir:
            temp_path = os.path.join(tmp_dir, "upload.db")
            with open(temp_path, "wb") as handle:
                for chunk in file_obj.chunks():
                    handle.write(chunk)
            try:
                self._validate_sqlite_backup(temp_path)
            except ValueError as exc:
                return Response(
                    {"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST
                )
            try:
                self._restore_from_file(temp_path)
            except Exception:
                logger.exception("Database restore from uploaded backup failed.")
                return Response(
                    {"detail": "Restore failed."},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR,
                )

        return Response({"detail": "Database restored successfully!"})

    @action(detail=False, methods=["post"])
    def create_local_backup(self, request):
        """Create a local backup file on the server."""
        try:
            db_path = self._db_path()
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        backup_dir = self._backup_dir()
        os.makedirs(backup_dir, exist_ok=True)

        timestamp = datetime.datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
        label = str(request.data.get("label", "") or "").strip()[:60]
        safe_label = "".join(
            character for character in label if character.isalnum() or character in " _-"
        ).strip()
        safe_label = safe_label.replace(" ", "_")

        filename = f"backup_{timestamp}"
        if safe_label:
            filename += f"_{safe_label}"
        filename += ".db"
        backup_path = os.path.join(backup_dir, filename)

        try:
            self._sqlite_backup(db_path, backup_path)
        except Exception:
            logger.exception("Failed to create local backup.")
            return Response(
                {"detail": "Failed to create local backup."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({"detail": f"Backup '{filename}' created successfully!"})

    @action(detail=False, methods=["get"])
    def list_local_backups(self, request):
        """List all local backup files available on the server."""
        backup_dir = self._backup_dir()
        if not os.path.exists(backup_dir):
            return Response([])

        backups = []
        for filename in os.listdir(backup_dir):
            if not (filename.endswith(".db") and filename.startswith("backup_")):
                continue
            path = os.path.join(backup_dir, filename)
            stat = os.stat(path)
            remainder = filename[len("backup_") : -len(".db")]
            parts = remainder.split("_", 2)
            date_part = parts[0] if parts else ""
            time_part = parts[1] if len(parts) > 1 else ""
            label = parts[2].replace("_", " ") if len(parts) > 2 else "Manual Save"
            formatted_date = " ".join(
                part for part in (date_part, time_part.replace("-", ":")) if part
            )
            backups.append(
                {
                    "filename": filename,
                    "created_at": formatted_date,
                    "label": label or "Manual Save",
                    "size_bytes": stat.st_size,
                }
            )

        backups.sort(key=lambda item: item["filename"], reverse=True)
        return Response(backups)

    @action(detail=False, methods=["post"])
    def restore_local_backup(self, request):
        """Restore the database from a local backup file."""
        filename = request.data.get("filename")
        if not filename:
            return Response(
                {"detail": "Filename is required"}, status=status.HTTP_400_BAD_REQUEST
            )
        backup_path = self._local_backup_path(filename)
        if not backup_path:
            return Response(
                {"detail": "Invalid backup filename"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not os.path.exists(backup_path):
            return Response(
                {"detail": "Backup file not found"}, status=status.HTTP_404_NOT_FOUND
            )
        try:
            self._validate_sqlite_backup(backup_path)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        try:
            self._restore_from_file(backup_path)
        except Exception:
            logger.exception("Restore from local backup failed.")
            return Response(
                {"detail": "Restore failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(
            {"detail": "Database restored successfully from local backup!"}
        )

    @action(detail=False, methods=["post"])
    def delete_local_backup(self, request):
        """Delete a local backup file from the server."""
        filename = request.data.get("filename")
        if not filename:
            return Response(
                {"detail": "Filename is required"}, status=status.HTTP_400_BAD_REQUEST
            )
        backup_path = self._local_backup_path(filename)
        if not backup_path:
            return Response(
                {"detail": "Invalid backup filename"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not os.path.exists(backup_path):
            return Response(
                {"detail": "Backup file not found"}, status=status.HTTP_404_NOT_FOUND
            )
        try:
            os.remove(backup_path)
        except OSError:
            logger.exception("Failed to delete local backup.")
            return Response(
                {"detail": "Delete failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({"detail": "Backup file deleted successfully!"})
