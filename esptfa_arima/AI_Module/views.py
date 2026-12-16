from django.db import transaction
from rest_framework import permissions, viewsets

from .models import AIModel
from .serializers import AIModelSerializer


class AIModelViewSet(viewsets.ModelViewSet):
    queryset = AIModel.objects.all().order_by("name")
    serializer_class = AIModelSerializer
    permission_classes = [permissions.IsAdminUser]

    def perform_create(self, serializer):
        with transaction.atomic():
            instance = serializer.save()
            if instance.is_active:
                AIModel.objects.exclude(pk=instance.pk).update(is_active=False)

    def perform_update(self, serializer):
        with transaction.atomic():
            instance = serializer.save()
            if instance.is_active:
                AIModel.objects.exclude(pk=instance.pk).update(is_active=False)
