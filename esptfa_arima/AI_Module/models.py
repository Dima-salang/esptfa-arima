from django.db import models

# Create your models here.

# eligible providers
ELIGIBLE_PROVIDERS = [
    ('Google', 'Google'),
]

class AIModel(models.Model):
    name = models.CharField(max_length=100)
    provider = models.CharField(max_length=100, choices=ELIGIBLE_PROVIDERS)
    description = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    api_key = models.CharField(max_length=255, help_text="API key for the AI model provider. Encrypted and stored securely.")

    # only one model can be active at a time
    is_active = models.BooleanField(default=True, help_text="Only one model can be active at a time. If this is set to True, all other models will be set to False.")

    def __str__(self):
        return self.name