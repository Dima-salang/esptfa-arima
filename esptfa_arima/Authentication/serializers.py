from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Student, Teacher


class UserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True, required=False, allow_blank=True, trim_whitespace=False
    )
    acc_type = serializers.CharField(required=False, allow_blank=True)
    lrn = serializers.CharField(
        write_only=True, required=False, allow_null=True, allow_blank=True
    )
    section = serializers.CharField(
        write_only=True, required=False, allow_null=True, allow_blank=True
    )
    middle_name = serializers.CharField(required=False, allow_blank=True)
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "first_name",
            "middle_name",
            "last_name",
            "password",
            "acc_type",
            "lrn",
            "section",
            "is_active",
            "is_superuser",
        ]
        read_only_fields = ["is_active", "is_superuser"]

    def validate_password(self, value):
        if not value:
            return value
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return value

    def validate(self, attrs):
        if self.instance is None and not attrs.get("password"):
            raise serializers.ValidationError(
                {"password": "This field is required."}
            )
        return attrs

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        teacher = getattr(instance, "teacher", None)
        student = getattr(instance, "student", None)

        if teacher is not None:
            ret["acc_type"] = "TEACHER"
            advising_section = getattr(instance, "advising_section", None)
            if advising_section:
                ret["advising_section"] = {
                    "id": advising_section.section_id,
                    "name": advising_section.section_name,
                }
            ret["teacher_id"] = teacher.id
        elif student is not None:
            ret["acc_type"] = "STUDENT"
            section = student.section
            ret["section_details"] = (
                {
                    "id": section.section_id,
                    "name": section.section_name,
                }
                if section
                else None
            )
            ret["student_lrn"] = student.lrn
            ret["requires_password_change"] = student.requires_password_change
        else:
            ret["acc_type"] = "ADMIN" if instance.is_superuser else "USER"

        return ret


class AdminUserSerializer(UserSerializer):
    is_active = serializers.BooleanField(required=False)
    is_superuser = serializers.BooleanField(required=False)

    class Meta(UserSerializer.Meta):
        fields = UserSerializer.Meta.fields + ["date_joined", "last_login"]
        read_only_fields = ["date_joined", "last_login"]

    def create(self, validated_data):
        from .services import register_user

        username = validated_data.pop("username")
        password = validated_data.pop("password")
        email = validated_data.pop("email", "")
        first_name = validated_data.pop("first_name", "")
        middle_name = validated_data.pop("middle_name", "")
        last_name = validated_data.pop("last_name", "")
        acc_type = validated_data.pop("acc_type", "ADMIN")
        lrn = validated_data.pop("lrn", None)
        section_id = validated_data.pop("section", None)
        is_active = validated_data.pop("is_active", True)
        is_superuser = validated_data.pop("is_superuser", False)

        try:
            user = register_user(
                username=username,
                password=password,
                first_name=first_name,
                middle_name=middle_name,
                last_name=last_name,
                email=email,
                acc_type=acc_type,
                lrn=lrn,
                section_id=section_id,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                exc.message_dict if hasattr(exc, "message_dict") else exc.messages
            ) from exc

        user.is_active = is_active
        user.is_superuser = is_superuser
        if is_superuser:
            user.is_staff = True
        user.save()

        return user

    def update(self, instance, validated_data):
        # Non-model registration fields are only meaningful during account creation.
        for field in ("acc_type", "middle_name", "lrn", "section"):
            validated_data.pop(field, None)

        password = validated_data.pop("password", None)
        if password:
            instance.set_password(password)
            student = getattr(instance, "student", None)
            if student is not None:
                student.initial_password = None
                student.requires_password_change = False
                student.save(
                    update_fields=["initial_password", "requires_password_change"]
                )
        return super().update(instance, validated_data)


class TeacherSerializer(serializers.ModelSerializer):
    user_id = UserSerializer(read_only=True)
    user_pk = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        source="user_id",
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Teacher
        fields = "__all__"
        depth = 1


class StudentSerializer(serializers.ModelSerializer):
    user_id = UserSerializer(read_only=True)
    user_pk = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        source="user_id",
        write_only=True,
        required=False,
        allow_null=True,
    )
    initial_password = serializers.SerializerMethodField()

    class Meta:
        model = Student
        fields = "__all__"
        depth = 1

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        from Test_Management.models import Section

        self.fields["section_id"] = serializers.PrimaryKeyRelatedField(
            queryset=Section.objects.all(),
            source="section",
            write_only=True,
            required=False,
        )

    def get_initial_password(self, obj):
        request = self.context.get("request")
        if not (request and request.user and request.user.is_authenticated):
            return None
        if request.user.is_superuser or obj.section.adviser_id == request.user.pk:
            return obj.initial_password
        return None

    def validate(self, attrs):
        lrn = attrs.get("lrn")
        if lrn is not None and len(lrn) != 12:
            raise serializers.ValidationError(
                {"lrn": "LRN must be 12 characters long."}
            )
        return attrs
