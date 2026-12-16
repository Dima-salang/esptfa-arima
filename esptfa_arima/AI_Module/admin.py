from django.contrib import admin
from django import forms
from django.core.exceptions import ValidationError
from django.db import transaction

from .models import AIModel


class AIModelAdminForm(forms.ModelForm):
    api_key = forms.CharField(
        required=False,
        widget=forms.PasswordInput(render_value=False),
        help_text="Enter a key to set or replace it. Leave blank to keep the current key.",
    )

    class Meta:
        model = AIModel
        fields = "__all__"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["api_key"].initial = ""

    def clean_api_key(self):
        api_key = self.cleaned_data.get("api_key")
        if api_key:
            return api_key
        if self.instance.pk:
            return self.instance.api_key
        raise ValidationError("An API key is required when adding an AI model.")


@admin.register(AIModel)
class AIModelAdmin(admin.ModelAdmin):
    form = AIModelAdminForm
    list_display = ("name", "provider", "is_active", "updated_at")
    list_filter = ("provider", "is_active")
    readonly_fields = ("created_at", "updated_at")

    @transaction.atomic
    def save_model(self, request, obj, form, change):
        if obj.is_active:
            AIModel.objects.exclude(pk=obj.pk).update(is_active=False)
        super().save_model(request, obj, form, change)
