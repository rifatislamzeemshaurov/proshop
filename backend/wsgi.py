import os

from django.core.wsgi import get_wsgi_application
from django.urls import get_resolver

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')

application = get_wsgi_application()

# Import every view now, before workers start, so no visitor waits for it later.
get_resolver().url_patterns  # noqa: B018
