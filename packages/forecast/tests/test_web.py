"""The engine over HTTP, as the hosted API calls it."""
import io
import json

from regulars_forecast.web import app


def call(body, method="POST"):
    raw = body if isinstance(body, bytes) else json.dumps(body).encode()
    seen = {}

    def start_response(status, headers):
        seen["status"] = int(status.split()[0])

    environ = {"REQUEST_METHOD": method, "CONTENT_LENGTH": str(len(raw)), "wsgi.input": io.BytesIO(raw)}
    answer = json.loads(b"".join(app(environ, start_response)))
    return seen["status"], answer


def test_answers_a_plan():
    status, answer = call({"command": "plan", "history": {"locations": [], "trucks": [], "stops": []}, "as_of": "2026-12-29"})
    assert status == 200
    assert answer["slots"] == []


def test_says_what_was_wrong_with_the_request():
    for body in (b"not json", b"[1]", {"command": "nope"}):
        status, answer = call(body)
        assert (status, answer["error"]["code"]) == (400, "invalid_request")


def test_says_when_there_is_not_enough_data():
    history = {"locations": [], "trucks": [], "stops": []}
    _, calibration = call({"command": "calibrate", "history": history, "as_of": "2026-12-29"})
    status, answer = call({"command": "forecast", "history": history, "calibration": calibration, "as_of": "2026-12-29"})
    assert (status, answer["error"]["code"]) == (422, "not_enough_data")
    assert answer["error"]["missing"]["stops"] > 0


def test_only_takes_posts():
    assert call({}, method="GET")[0] == 405
