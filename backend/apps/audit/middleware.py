from . import context


class AuditContextMiddleware:
    """Remember the current request so audit entries can name the user and IP.

    DRF authenticates JWT users inside the view and writes the user back onto
    this same request object, so it is available by the time anything is logged.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        token = context.set_request(request)
        try:
            return self.get_response(request)
        finally:
            context.reset_request(token)
