"""Where Vercel finds the engine's web app. priors.yaml is read from beside the source, so import from there."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from regulars_forecast.web import app  # noqa: E402,F401
