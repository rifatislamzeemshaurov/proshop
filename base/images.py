import warnings
from io import BytesIO
from uuid import uuid4

from django.core.files.base import ContentFile
from PIL import Image, ImageOps

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 30_000_000
MAX_SIDE = 1400


class BadImage(Exception):
    pass


def optimize(upload):
    """Re-encode an uploaded picture as a compact WebP.

    Rebuilding it from pixels drops anything hidden in the original file (EXIF
    location, scripts, polyglot payloads), and the new random name means nothing
    the uploader typed ever reaches storage.
    """
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            # Naming the formats keeps Pillow's rarely used decoders out of reach.
            image = Image.open(upload, formats=('JPEG', 'PNG', 'WEBP'))
            if image.width * image.height > MAX_PIXELS:
                raise BadImage('That image has too many pixels.')
            image = ImageOps.exif_transpose(image)
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            transparent = image.mode in ('RGBA', 'LA', 'PA') or 'transparency' in image.info
            out = BytesIO()
            image.convert('RGBA' if transparent else 'RGB').save(out, 'WEBP', quality=84, method=5)
    except BadImage:
        raise
    except Exception as exc:
        raise BadImage('Use a valid JPG, PNG or WebP image.') from exc
    return ContentFile(out.getvalue(), name=f'{uuid4().hex}.webp')
