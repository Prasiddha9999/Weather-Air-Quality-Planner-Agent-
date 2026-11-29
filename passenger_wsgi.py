"""Passenger (cPanel Setup Python App) entry point: ADK API + the built React UI in one app."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(HERE, ".env"))

from a2wsgi import ASGIMiddleware  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from google.adk.cli.fast_api import get_fast_api_app  # noqa: E402

DATA_DIR = os.path.join(HERE, "data")
WEB_DIR = os.getenv("WEB_DIR", os.path.join(HERE, "frontend", "build"))
os.makedirs(DATA_DIR, exist_ok=True)

app = get_fast_api_app(
    agents_dir=HERE,
    session_service_uri=f"sqlite:///{os.path.join(DATA_DIR, 'sessions.db')}",
    use_local_storage=False,
    web=False,
)
if os.path.isdir(WEB_DIR):
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")

application = ASGIMiddleware(app)
