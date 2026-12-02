from django.http import HttpResponse


class HealthCheckMiddleware:
    """Answers the load balancer before host checks: it calls tasks by raw IP."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path_info == '/healthz':
            return HttpResponse('ok', content_type='text/plain')
        return self.get_response(request)


class PrivateApiMiddleware:
    """API answers are never cached unless a view explicitly allows it."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path_info.startswith('/api/') and not response.has_header('Cache-Control'):
            response['Cache-Control'] = 'private, no-store'
        return response
