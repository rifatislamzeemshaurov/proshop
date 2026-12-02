from functools import lru_cache

import boto3
from botocore.config import Config
from django.core.mail.backends.base import BaseEmailBackend


@lru_cache
def _client(region):
    return boto3.client('sesv2', region_name=region, config=Config(
        connect_timeout=5, read_timeout=10, retries={'max_attempts': 3, 'mode': 'standard'}))


class SESBackend(BaseEmailBackend):
    """Amazon SES through the container's IAM role, so there are no mail passwords to store."""

    def __init__(self, *, region=None, **kwargs):
        super().__init__(**kwargs)
        self.region = region

    def send_messages(self, email_messages):
        for message in email_messages:
            _client(self.region).send_email(
                FromEmailAddress=message.from_email,
                Destination={'ToAddresses': message.recipients()},
                Content={'Raw': {'Data': message.message().as_bytes()}},
            )
        return len(email_messages)
