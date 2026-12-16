from rest_framework.routers import DefaultRouter

from .views import AIModelViewSet

router = DefaultRouter()
router.register("ai-model", AIModelViewSet, basename="ai-model")

urlpatterns = router.urls
