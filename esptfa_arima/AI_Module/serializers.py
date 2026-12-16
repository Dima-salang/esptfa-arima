from rest_framework import serializers

from .models import AIModel


class AIModelSerializer(serializers.ModelSerializer):
    api_key = serializers.CharField(
        write_only=True,
        required=False,
        allow_blank=False,
        trim_whitespace=False,
    )
    has_api_key = serializers.SerializerMethodField()

    class Meta:
        model = AIModel
        fields = (
            "id",
            "name",
            "provider",
            "description",
            "is_active",
            "has_api_key",
            "api_key",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "has_api_key", "created_at", "updated_at")

    def get_has_api_key(self, instance):
        return bool(instance.api_key)

    def validate(self, attrs):
        if self.instance is None and not attrs.get("api_key"):
            raise serializers.ValidationError(
                {"api_key": "An API key is required when creating a model."}
            )
        return attrs
