from django.conf import settings
from django.utils.encoding import filepath_to_uri
from storages.backends.s3 import S3Storage


class MediaStorage(S3Storage):
    """Product images in a private bucket that only CloudFront may read.

    URLs stay relative (/images/...), exactly as in development, so nothing in
    the database depends on the bucket or the domain.
    """

    def url(self, name, *args, **kwargs):
        return settings.MEDIA_URL + filepath_to_uri(name).lstrip('/')
