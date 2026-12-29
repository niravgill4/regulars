# Forecast engine

Deterministic agent model and calibration. See `../../docs/FORECAST.md`.

    uv sync
    uv run pytest
    echo '{"command":"calibrate","history":{...}}' | uv run python -m regulars_forecast
