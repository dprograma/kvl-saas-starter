from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    """Return every API error as {"error": {"code", "message", "fields"?}}."""
    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    data = response.data
    code = getattr(exc, "default_code", "error")
    if isinstance(data, dict) and "detail" in data and len(data) == 1:
        body = {"code": getattr(data["detail"], "code", code), "message": str(data["detail"])}
    else:
        body = {"code": "invalid", "message": "Please check the highlighted fields.", "fields": data}
    response.data = {"error": body}
    return response
