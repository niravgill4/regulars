import json
import subprocess
import sys

from conftest import fixture_request


def run(payload):
    proc = subprocess.run([sys.executable, "-m", "regulars_forecast"], input=json.dumps(payload),
                          capture_output=True, text=True, timeout=300)
    return proc.returncode, json.loads(proc.stdout)


def test_calibrate_then_forecast_over_json():
    history = fixture_request("office-lunch")
    code, cal = run({"command": "calibrate", "history": history, "as_of": "2026-12-28", "seed": 7, "draws": 100})
    assert code == 0 and cal["record"]["status"] == "basic" and cal["parameter_draws"]
    code, out = run({"command": "forecast", "history": history, "calibration": cal, "weeks": 4})
    assert code == 0 and out["weekly"]["revenue_cents"]["p10"] <= out["weekly"]["revenue_cents"]["p90"]


def test_learning_returns_no_forecast_numbers():
    history = fixture_request("route-rotating")
    code, cal = run({"command": "calibrate", "history": history, "as_of": "2026-12-28", "seed": 7})
    assert code == 0 and cal["data_state"] == "learning" and cal["parameter_draws"] is None
    code, out = run({"command": "forecast", "history": history, "calibration": cal})
    assert code == 2 and out["error"]["code"] == "not_enough_data" and "weekly" not in out


def test_bad_input_is_an_error_not_a_crash():
    code, out = run({"command": "calibrate", "history": {"locations": []}})
    assert code == 1 and out["error"]["code"] == "invalid_request"
