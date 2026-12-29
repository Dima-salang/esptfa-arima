from pathlib import Path
import os
from dotenv import load_dotenv
from django.core.exceptions import ImproperlyConfigured
from datetime import timedelta


# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(os.path.join(BASE_DIR, ".env"))


# REACT DIR
REACT_DIST_DIR = os.path.join(BASE_DIR.parent, "frontend", "esptfa-arima-react", "dist")


# Quick-start development settings - unsuitable for production
# See https://docs.djangoproject.com/en/5.1/howto/deployment/checklist/

# ASGI
ASGI_APPLICATION = "esptfaARIMA.asgi.application"


# CORS
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]
CSRF_TRUSTED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]

# CORS headers
# we allow the idempotency key for test drafting
from corsheaders.defaults import default_headers

CORS_ALLOW_HEADERS = list(default_headers) + [
    "idempotency-key",
]


# DJANGO EVENTSTREAM
EVENTSTREAM_REDIS = {
    "host": "redis",
    "port": 6379,
    "db": 0,
}

# SECURITY WARNING: keep the secret key used in production secret!
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY")
AI_MODEL_ENCRYPTION_KEY = os.getenv("AI_MODEL_ENCRYPTION_KEY")

if not SECRET_KEY:
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY must be set in the environment or in .env."
    )

# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = os.getenv("DJANGO_DEBUG", "false").strip().lower() in {"1", "true", "yes", "on"}

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv(
        "DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1,testserver"
    ).split(",")
    if host.strip()
]

# JWT
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=1),
    "ROTATE_REFRESH_TOKENS": True,  # Good for security
    "BLACKLIST_AFTER_ROTATION": True,  # Requires 'rest_framework_simplejwt.token_blacklist' in INSTALLED_APPS
    "AUTH_COOKIE": "access",  # Cookie name for access token
    "AUTH_COOKIE_REFRESH": "refresh",  # Cookie name for refresh token
    "AUTH_COOKIE_HTTP_ONLY": True,  # HttpOnly
    "AUTH_COOKIE_SECURE": os.getenv("DJANGO_SECURE_COOKIES", "false")
    .strip()
    .lower()
    in {"1", "true", "yes", "on"},
    "AUTH_COOKIE_SAMESITE": "Lax",
}

LOGIN_URL = "/auth/login/"
LOGIN_REDIRECT_URL = "/formative-assessments/"
LOGOUT_REDIRECT_URL = "/auth/login/"


MEDIA_URL = "/media/"
# Media files will be stored in the "media" folder
MEDIA_ROOT = os.path.join(BASE_DIR, "media")

# Application definition

INSTALLED_APPS = [
    "daphne",
    "django_eventstream",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "django_filters",
    "corsheaders",
    # mine
    "arima_model",
    "Test_Management",
    "Authentication",
    "AI_Module",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "esptfaARIMA.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [REACT_DIST_DIR],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "esptfaARIMA.wsgi.application"


# REST
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "Authentication.authentication.CookieJWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "esptfaARIMA.pagination.StandardResultsSetPagination",
    "PAGE_SIZE": 60,
    "DEFAULT_THROTTLE_RATES": {
        "login": "20/min",
        "token_refresh": "60/min",
    },
}

# Database
# https://docs.djangoproject.com/en/5.1/ref/settings/#databases

DB_DIR = os.path.join(BASE_DIR, "db")
os.makedirs(DB_DIR, exist_ok=True)

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        # Explicit absolute path keeps the database in its own subdirectory.
        # This lets Docker mount ONLY the db/ folder as a volume, so the
        # application code in BASE_DIR is never shadowed by a volume mount.
        "NAME": os.path.join(DB_DIR, "esptfa_arima"),
        #'ENGINE': 'django.db.backends.postgresql',
        #'USER': 'postgres',
        #'PASSWORD': 'test',
        #'HOST': 'db',
        #'PORT': '5432',
    }
}


# Password validation
# https://docs.djangoproject.com/en/5.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]


ROTATING_FILE_HANDLER = "logging.handlers.RotatingFileHandler"
LOG_DIRECTORY = BASE_DIR / "logs"
for log_subdirectory in ("django", "arima"):
    (LOG_DIRECTORY / log_subdirectory).mkdir(parents=True, exist_ok=True)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "{asctime} | {levelname} | {module} | {message}",
            "style": "{",
        },
        "simple": {
            "format": "{levelname} | {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "level": "DEBUG",
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
        "file": {
            "level": "DEBUG",
            "class": ROTATING_FILE_HANDLER,
            "filename": LOG_DIRECTORY / "django" / "django_logs.log",
            "maxBytes": 1024 * 1024 * 5,  # 5 MB
            "backupCount": 3,
            "delay": True,
            "formatter": "verbose",
        },
        "file_INFO": {
            "level": "INFO",
            "class": ROTATING_FILE_HANDLER,
            "filename": LOG_DIRECTORY / "django" / "django_info_logs.log",
            "maxBytes": 1024 * 1024 * 5,  # 5 MB
            "backupCount": 2,
            "delay": True,
            "formatter": "verbose",
        },
        "file_arima_model": {
            "level": "DEBUG",
            "class": ROTATING_FILE_HANDLER,
            "filename": LOG_DIRECTORY / "arima" / "arima_model_logs.log",
            "formatter": "verbose",
            "delay": True,
            "maxBytes": 1024 * 1024 * 5,  # 5 MB
            "backupCount": 2,
        },
    },
    "loggers": {
        "django": {
            "handlers": ["file_INFO"],
            "level": "DEBUG",
            "propagate": True,
        },
        "django.request": {
            "level": "ERROR",
            "handlers": ["console", "file_INFO"],
            "propagate": False,
        },
        "arima_model": {
            "handlers": ["console", "file_arima_model"],
            "level": "DEBUG",
            "propagate": True,
        },
    },
}


# Internationalization
# https://docs.djangoproject.com/en/5.1/topics/i18n/

LANGUAGE_CODE = "en-us"

TIME_ZONE = "UTC"

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/5.1/howto/static-files/

STATIC_URL = "static/"
STATICFILES_DIRS = [REACT_DIST_DIR]
STATIC_ROOT = os.path.join(BASE_DIR, "staticfiles")
# Default primary key field type
# https://docs.djangoproject.com/en/5.1/ref/settings/#default-auto-field

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
