import hashlib

from rest_framework.exceptions import Throttled
from rest_framework.throttling import SimpleRateThrottle


class _Visitor(SimpleRateThrottle):
    scope = 'email'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class _Mailbox(SimpleRateThrottle):
    scope = 'email-address'

    def __init__(self, email):
        super().__init__()
        self.email = email

    def get_cache_key(self, request, view):
        ident = hashlib.sha256(self.email.lower().encode()).hexdigest()
        return self.cache_format % {'scope': self.scope, 'ident': ident}


def limit_emails(request, view, email):
    """Call right before sending, so mistyped forms don't use up the allowance."""
    for throttle in (_Visitor(), _Mailbox(email)):
        if not throttle.allow_request(request, view):
            raise Throttled(wait=throttle.wait())
