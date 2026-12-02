"""One error shape for the whole API: {"detail": "a sentence a person can read"}."""
from django.http import HttpResponseNotFound, HttpResponseServerError, JsonResponse
from rest_framework import exceptions
from rest_framework.views import exception_handler as drf_exception_handler


def _first(data, label=''):
    """The first message inside DRF's nested error structure."""
    while isinstance(data, (dict, list, tuple)):
        if not data:
            return 'Invalid request.'
        if isinstance(data, dict):
            key, data = next(iter(data.items()))
            if isinstance(key, str) and key not in ('non_field_errors', 'detail'):
                label = key
        else:
            data = data[0]
    text = str(data)
    if label:  # "This field is required." -> "Postal code is required."
        words = ''.join(f' {c.lower()}' if c.isupper() else c for c in label)
        text = text.replace('This field', words[:1].upper() + words[1:]).replace('this field', words)
    return text


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, exceptions.Throttled):
        wait = int(exc.wait or 0)
        when = 'in a moment' if not wait else f'in {wait} seconds' if wait < 120 else f'in {wait // 60} minutes'
        detail = f'Too many attempts. Please try again {when}.'
    else:
        detail = _first(response.data)
    body = {'detail': detail}
    code = getattr(getattr(exc, 'detail', None), 'code', None)
    if code:
        body['code'] = code
    response.data = body
    return response


def not_found(request, exception):
    if request.path_info.startswith('/api/'):
        return JsonResponse({'detail': 'Not found.'}, status=404)
    return HttpResponseNotFound('Not found')


def server_error(request):
    if request.path_info.startswith('/api/'):
        return JsonResponse({'detail': 'Something went wrong on our side. Please try again.'}, status=500)
    return HttpResponseServerError('Server error')
