from fastapi.responses import JSONResponse

from app.core.config import get_settings


class BodySizeLimit:
    """Reject oversized requests from Content-Length before the multipart body is read.
    Requests without Content-Length (chunked) are not covered here; enforce a limit at the reverse proxy too."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] in {"POST", "PUT", "PATCH"}:
            length = dict(scope["headers"]).get(b"content-length")
            limit = get_settings().max_request_mb * 1024 * 1024
            if length and length.isdigit() and int(length) > limit:
                body = {"error": {"code": "file_too_large",
                                  "message": f"Request is larger than {get_settings().max_request_mb} MB", "details": []}}
                await JSONResponse(body, status_code=413)(scope, receive, send)
                return
        await self.app(scope, receive, send)
