"""The engine's commands: a request in, an answer out. __main__ and web.py both call these."""
from datetime import date

from .calibration import Calibration, calibrate, forecast
from .cards import card_regulars
from .data import History
from .errors import InvalidChange, InvalidRequest, NotEnoughData
from .scenario import plan_status, run_scenario


def _whole(request: dict, key: str, default: int, low: int, high: int) -> int:
    value = request.get(key, default)
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise InvalidRequest(f"{key} must be a whole number from {low} to {high}.")
    return value


def handle(request: dict) -> dict:
    command = request.get("command")
    if command not in ("calibrate", "forecast", "plan", "scenario"):
        raise InvalidRequest("command must be calibrate, forecast, plan or scenario.")
    history = History.from_dict(request.get("history") or {})
    if command == "plan":
        as_of = date.fromisoformat(request["as_of"]) if request.get("as_of") else date.today()
        out = plan_status(history, as_of=as_of, changes=request.get("changes"))
        if request.get("card_visits") is not None:
            out["card_regulars"] = card_regulars(history.up_to(as_of), request["card_visits"], out["learning"],
                                                 request.get("untyped_cards") or [])
        return out
    if command == "calibrate":
        as_of = date.fromisoformat(request["as_of"]) if request.get("as_of") else date.today()
        return calibrate(history, as_of=as_of, seed=_whole(request, "seed", 0, 0, 2**31 - 1),
                         draws=_whole(request, "draws", 500, 50, 2000)).to_dict()
    calibration = Calibration.from_dict(request["calibration"])
    as_of = date.fromisoformat(request["as_of"]) if request.get("as_of") else date.today()
    weeks = _whole(request, "weeks", 12, 1, 52)
    if command == "scenario":
        return run_scenario(history, calibration, request.get("changes") or [], weeks=weeks, as_of=as_of)
    return forecast(history, calibration, weeks=weeks, as_of=as_of)


def answer(request: object) -> tuple[str, dict]:
    """Returns ("ok" | "not_enough_data" | "bad_request", body). The request is parsed JSON."""
    try:
        if not isinstance(request, dict):
            raise InvalidRequest("The request must be a JSON object.")
        return "ok", handle(request)
    except NotEnoughData as error:
        return "not_enough_data", {"error": {"code": "not_enough_data", "message": str(error), "missing": error.missing}}
    except InvalidChange as error:
        return "bad_request", {"error": {"code": "invalid_change", "message": str(error), "index": error.index}}
    except (InvalidRequest, KeyError, TypeError, ValueError) as error:
        return "bad_request", {"error": {"code": "invalid_request", "message": str(error)}}
