"""JSON in on stdin, JSON out on stdout. The product API calls the engine this way.

Exit code 0 is success, 1 a bad request, 2 not enough data yet.
"""
import json
import sys
from datetime import date

from .calibration import Calibration, calibrate, forecast
from .data import History
from .errors import InvalidRequest, NotEnoughData


def _whole(request: dict, key: str, default: int, low: int, high: int) -> int:
    value = request.get(key, default)
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise InvalidRequest(f"{key} must be a whole number from {low} to {high}.")
    return value


def handle(request: dict) -> dict:
    command = request.get("command")
    if command not in ("calibrate", "forecast"):
        raise InvalidRequest("command must be calibrate or forecast.")
    history = History.from_dict(request.get("history") or {})
    if command == "calibrate":
        as_of = date.fromisoformat(request["as_of"]) if request.get("as_of") else date.today()
        return calibrate(history, as_of=as_of, seed=_whole(request, "seed", 0, 0, 2**31 - 1),
                         draws=_whole(request, "draws", 500, 50, 2000)).to_dict()
    calibration = Calibration.from_dict(request["calibration"])
    as_of = date.fromisoformat(request["as_of"]) if request.get("as_of") else date.today()
    return forecast(history, calibration, weeks=_whole(request, "weeks", 12, 1, 52), as_of=as_of)


def main() -> int:
    try:
        request = json.load(sys.stdin)
        if not isinstance(request, dict):
            raise InvalidRequest("The request must be a JSON object.")
        print(json.dumps(handle(request), allow_nan=False))
        return 0
    except NotEnoughData as error:
        print(json.dumps({"error": {"code": "not_enough_data", "message": str(error), "missing": error.missing}}))
        return 2
    except (InvalidRequest, KeyError, TypeError, ValueError) as error:
        print(json.dumps({"error": {"code": "invalid_request", "message": str(error)}}))
        return 1


sys.exit(main())
