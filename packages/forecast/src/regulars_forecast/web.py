"""The same commands over HTTP (WSGI), for a host where the API cannot start Python itself.

It has no sign-in of its own, so it must only be reachable by the API: see vercel.json.
"""
import json

from .commands import answer

STATUS = {"ok": "200 OK", "bad_request": "400 Bad Request", "not_enough_data": "422 Unprocessable Entity"}


def app(environ, start_response):
    if environ.get("REQUEST_METHOD") != "POST":
        return _send(start_response, "405 Method Not Allowed", {"error": {"code": "invalid_request", "message": "Use POST."}})
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
        request = json.loads(environ["wsgi.input"].read(length))
    except ValueError:
        outcome, body = "bad_request", {"error": {"code": "invalid_request", "message": "The request was not valid JSON."}}
    else:
        outcome, body = answer(request)
    return _send(start_response, STATUS[outcome], body)


def _send(start_response, status, body):
    raw = json.dumps(body, allow_nan=False).encode()
    start_response(status, [("Content-Type", "application/json"), ("Content-Length", str(len(raw)))])
    return [raw]
