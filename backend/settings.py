"""
Django settings for ProShop (Django 6.1).

Anything that differs between machines comes from environment variables, or from
the one .env file that holds every key, next to manage.py (on AWS the containers
get environment variables instead). See .env.example for every option.
"""

import os
from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from django.utils.csp import CSP

BASE_DIR = Path(__file__).resolve().parent.parent


# --- Environment -------------------------------------------------------------

def _read_env_file(path):
    values = {}
    if path.exists():
        for line in path.read_text(encoding='utf-8-sig').splitlines():
            key, sep, value = line.partition('=')
            value = value.strip().strip('\'"')
            if sep and value and not line.lstrip().startswith('#'):
                values[key.strip()] = value
    return values


_ENV_FILE = _read_env_file(BASE_DIR / '.env')


def env(name, default=''):
    """Real environment variables win over the .env file."""
    return os.environ.get(name) or _ENV_FILE.get(name) or default


def env_bool(name, default=False):
    return env(name, str(default)).strip().lower() in ('1', 'true', 'yes', 'on')


def env_list(name):
    return [v.strip() for v in env(name).split(',') if v.strip()]


# --- Core --------------------------------------------------------------------

DEBUG = env_bool('DJANGO_DEBUG')  # off unless explicitly enabled
SECRET_KEY = env('DJANGO_SECRET_KEY')
if not DEBUG and len(SECRET_KEY) < 50:
    raise ImproperlyConfigured('DJANGO_SECRET_KEY must be set to at least 50 random characters.')

# Public address of the storefront. Used for the links inside emails.
SITE_URL = env('SITE_URL', 'http://localhost:3000' if DEBUG else '').rstrip('/')
if not SITE_URL:
    raise ImproperlyConfigured('SITE_URL must be set, e.g. https://shop.example.com')

ALLOWED_HOSTS = env_list('DJANGO_ALLOWED_HOSTS')
CSRF_TRUSTED_ORIGINS = [SITE_URL]
if DEBUG:
    ALLOWED_HOSTS += ['localhost', '127.0.0.1']
    CSRF_TRUSTED_ORIGINS += ['http://localhost:3000', 'http://127.0.0.1:3000']

# Django's own admin. Not "/admin/", which belongs to the storefront dashboard.
DJANGO_ADMIN_PATH = env('DJANGO_ADMIN_PATH', 'django-admin').strip('/') + '/'

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    'rest_framework',
    'storages',

    'base.apps.BaseConfig',
]

MIDDLEWARE = [
    'base.middleware.HealthCheckMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.middleware.csp.ContentSecurityPolicyMiddleware',
    'base.middleware.PrivateApiMiddleware',
    'django.middleware.http.ConditionalGetMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'backend.urls'
WSGI_APPLICATION = 'backend.wsgi.application'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]


# --- Database ----------------------------------------------------------------

if env('DB_HOST'):
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'HOST': env('DB_HOST'),
            'PORT': env('DB_PORT', '5432'),
            'NAME': env('DB_NAME', 'proshop'),
            'USER': env('DB_USER', 'proshop'),
            'PASSWORD': env('DB_PASSWORD'),
            'OPTIONS': {
                # Reuse connections instead of opening one per request.
                'pool': {'min_size': 1, 'max_size': int(env('DB_POOL_SIZE', '4')), 'timeout': 10},
                'sslmode': env('DB_SSLMODE', 'prefer'),
                **({'sslrootcert': env('DB_SSLROOTCERT')} if env('DB_SSLROOTCERT') else {}),
                'connect_timeout': 5,
                'options': '-c statement_timeout=15000',
            },
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
            'OPTIONS': {
                'transaction_mode': 'IMMEDIATE',
                'init_command': 'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;',
            },
        }
    }

# Login and email limits must be shared by every worker, so they live in the
# database when running on PostgreSQL. A single dev process can use memory.
if env('DB_HOST'):
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.db.DatabaseCache',
            'LOCATION': 'django_cache',
            'OPTIONS': {'MAX_ENTRIES': 20000},
        }
    }


# --- Authentication ----------------------------------------------------------

AUTHENTICATION_BACKENDS = ['base.auth.EmailBackend']

# Argon2id first: stronger than PBKDF2 and far cheaper on a small container.
# The others stay listed so existing passwords keep working; each is upgraded
# the next time its owner signs in.
PASSWORD_HASHERS = [
    'base.auth.PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher',
    'django.contrib.auth.hashers.ScryptPasswordHasher',
]

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# Short-lived access token (kept in memory by the browser) plus a longer-lived
# refresh token that only ever travels in an HttpOnly cookie.
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=15),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=14),
    'SIGNING_KEY': SECRET_KEY,
    'CHECK_REVOKE_TOKEN': True,  # changing the password signs out every device
}
REFRESH_COOKIE = {
    'name': 'proshop_refresh' if DEBUG else '__Secure-proshop_refresh',
    'path': '/api/users/',
    'secure': not DEBUG,
}

# How long emailed links stay valid, in seconds.
EMAIL_LINK_MAX_AGE = {'activate': 24 * 3600, 'email': 24 * 3600, 'reset': 30 * 60}

# Created by "manage.py bootstrap" when the database has no superuser yet.
FIRST_ADMIN_EMAIL = env('ADMIN_EMAIL')
FIRST_ADMIN_PASSWORD = env('ADMIN_PASSWORD')

# Failed sign-ins allowed per account before it is paused.
LOGIN_MAX_FAILURES = 10
LOGIN_LOCKOUT_SECONDS = 15 * 60


# --- API ---------------------------------------------------------------------

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['rest_framework_simplejwt.authentication.JWTAuthentication'],
    # Closed by default: a view is only public when it says so.
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': ['rest_framework.parsers.JSONParser'],
    'DEFAULT_METADATA_CLASS': None,
    'EXCEPTION_HANDLER': 'base.errors.exception_handler',
    'DEFAULT_THROTTLE_CLASSES': ['rest_framework.throttling.ScopedRateThrottle'],
    'DEFAULT_THROTTLE_RATES': {
        'login': '20/min',
        'refresh': '60/min',
        'register': '60/hour',
        'email': '10/hour',          # emails sent per visitor
        'email-address': '4/hour',   # per mailbox, so nobody can be mail-bombed
        'link': '30/min',
        'profile': '20/hour',
        'review': '20/hour',
        'saved': '600/hour',
        'checkout': '30/hour',
        'pay': '120/hour',
        'upload': '120/hour',
    },
    # Proxies in front of Django (CloudFront + load balancer = 2). Without this,
    # a forged X-Forwarded-For header would bypass every limit above.
    'NUM_PROXIES': int(env('TRUSTED_PROXIES', '0')),
    'TEST_REQUEST_DEFAULT_FORMAT': 'json',
}

DATA_UPLOAD_MAX_MEMORY_SIZE = 512 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024


# --- HTTPS and browser protections -------------------------------------------

SECURE_CSP = {
    'default-src': [CSP.NONE],
    'script-src': [CSP.SELF],
    'style-src': [CSP.SELF],
    'img-src': [CSP.SELF, 'data:'],
    'font-src': [CSP.SELF],
    'connect-src': [CSP.SELF],
    'form-action': [CSP.SELF],
    'base-uri': [CSP.NONE],
    'frame-ancestors': [CSP.NONE],
}
SECURE_REFERRER_POLICY = 'same-origin'
X_FRAME_OPTIONS = 'DENY'

if not DEBUG:
    # CloudFront is the only way in, always over HTTPS, and stamps this header.
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_VIEWER_PROTO', 'https')
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SESSION_COOKIE_NAME = '__Secure-sessionid'
    CSRF_COOKIE_NAME = '__Secure-csrftoken'
    SECURE_HSTS_SECONDS = 365 * 24 * 3600
    # Only this host: other rifatai.com subdomains make their own choice.
    SECURE_HSTS_INCLUDE_SUBDOMAINS = False
    # CloudFront already redirects HTTP to HTTPS at the edge.
    SECURE_SSL_REDIRECT = False
    SILENCED_SYSTEM_CHECKS = ['security.W005', 'security.W008', 'security.W021']

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_AGE = 12 * 3600  # Django admin only
CSRF_COOKIE_SAMESITE = 'Lax'


# --- Files -------------------------------------------------------------------

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# The same URL in every environment: Django serves it in development, CloudFront
# serves it straight from the private media bucket on AWS.
MEDIA_URL = '/images/'
MEDIA_ROOT = BASE_DIR / 'media'

STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {
        'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage' if DEBUG
        else 'whitenoise.storage.CompressedManifestStaticFilesStorage',
    },
}
if env('MEDIA_BUCKET'):
    STORAGES['default'] = {
        'BACKEND': 'base.storage.MediaStorage',
        'OPTIONS': {
            'bucket_name': env('MEDIA_BUCKET'),
            'region_name': env('AWS_REGION') or None,
            'location': MEDIA_URL.strip('/'),
            'default_acl': None,
            'file_overwrite': False,
            'object_parameters': {'CacheControl': 'public, max-age=31536000, immutable'},
        },
    }


# --- Email -------------------------------------------------------------------
# On AWS (EMAIL_PROVIDER=ses) everything goes through Amazon SES with the
# container's IAM role. Locally the SMTP_* values are used, and until those are
# filled in, messages are printed in the console instead.

_SMTP_READY = bool(env('SMTP_USERNAME') and env('SMTP_PASSWORD')) and not (
    env('SMTP_USERNAME').startswith('your.') or env('SMTP_PASSWORD').startswith('your_'))
EMAIL_PROVIDER = env('EMAIL_PROVIDER', 'smtp' if _SMTP_READY else 'console')

if EMAIL_PROVIDER == 'ses':
    MAILERS = {
        'default': {
            'BACKEND': 'base.mail_backend.SESBackend',
            'OPTIONS': {'region': env('AWS_REGION') or None},
        }
    }
elif EMAIL_PROVIDER == 'smtp':
    MAILERS = {
        'default': {
            'BACKEND': 'django.core.mail.backends.smtp.EmailBackend',
            'OPTIONS': {
                'host': env('SMTP_HOST', 'smtp.gmail.com'),
                'port': int(env('SMTP_PORT', '587')),
                'username': env('SMTP_USERNAME'),
                'password': env('SMTP_PASSWORD').replace(' ', ''),  # Google shows it in groups of four
                'use_tls': True,
                'timeout': 15,
            },
        }
    }
else:
    MAILERS = {'default': {'BACKEND': 'django.core.mail.backends.console.EmailBackend'}}

# Gmail only sends as the signed-in address.
DEFAULT_FROM_EMAIL = env('EMAIL_FROM') or (
    f"ProShop <{env('SMTP_USERNAME')}>" if EMAIL_PROVIDER == 'smtp' else 'ProShop <no-reply@localhost>')


# --- Payments ----------------------------------------------------------------

STRIPE_SECRET_KEY = env('STRIPE_SECRET_KEY')
STRIPE_WEBHOOK_SECRET = env('STRIPE_WEBHOOK_SECRET')


# --- Internationalisation ----------------------------------------------------

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = False
USE_TZ = True


# --- Logging -----------------------------------------------------------------

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'line': {'format': '%(asctime)s %(levelname)s %(name)s %(message)s'}},
    'handlers': {'console': {'class': 'logging.StreamHandler', 'formatter': 'line'}},
    'root': {'handlers': ['console'], 'level': 'INFO'},
    'loggers': {
        'django': {'handlers': ['console'], 'level': 'INFO', 'propagate': False},
        'stripe': {'level': 'WARNING'},
        'botocore': {'level': 'WARNING'},
        # Scanners probing random hostnames are not worth an alert each.
        'django.security.DisallowedHost': {'handlers': [], 'propagate': False},
    },
}
