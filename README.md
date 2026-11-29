# Weather & Air Quality Planner

Chat assistant for weather forecasts and air quality, built with Google ADK and Gemini. It answers questions like "Weather in Kathmandu", "Is it safe to run at 6am Sunday?" or "Compare today vs tomorrow for a picnic", resolves dates such as "tomorrow" or a weekday, and keeps context across follow-up messages. The agent is in `weather_agent/` and its tools in `weather_agent/tools.py`. The React chat UI is in `frontend/`.

Live: https://weatheragent.regmicode.com

Data sources: weather and geocoding from Open-Meteo (no key). Air quality from OpenWeatherMap when `OPENWEATHER_API_KEY` is set, otherwise from the Open-Meteo air-quality API.

## Requirements

- Python 3.11 (the server runs 3.11, and 3.12 also works)
- Node.js 20 (the deploy workflow builds with 20)
- A Google Gemini API key

## Local setup

1. Clone and enter the repo (private, so you need access):
   ```bash
   git clone https://github.com/Prasiddha9999/Weather-Air-Quality-Planner-Agent-.git
   cd Weather-Air-Quality-Planner-Agent-
   ```
2. Create a virtual environment and install dependencies:
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```
3. Create your `.env` and fill it in. Set `GOOGLE_GENAI_USE_VERTEXAI=FALSE` to use a Gemini API key rather than Vertex AI.
   ```bash
   cp .env.example .env
   ```
4. Start the backend on port 8000. This runs the same app as production (`passenger_wsgi.py`), with chat sessions stored in `data/sessions.db`:
   ```bash
   uvicorn passenger_wsgi:app --host 127.0.0.1 --port 8000
   ```
5. In a second terminal, start the frontend:
   ```bash
   cd frontend
   npm install
   npm start
   ```
   Open http://localhost:3000. `frontend/src/setupProxy.js` forwards `/run` and `/apps` to `127.0.0.1:8000`.

To serve the built UI from the backend as production does, run `npm run build` in `frontend/` and restart step 4. The backend then serves `frontend/build` at http://127.0.0.1:8000.

### Tests

```bash
pip install -r tests/requirements.txt
pytest tests/test_mcp_validation.py -v
pytest tests/test_integration.py -v -s   # needs the backend running on port 8000
```

`mcp-server/` is the earlier Node MCP server. The agent no longer uses it. Its tools now live in `weather_agent/tools.py`. `health.py` still checks for that server and treats `OPENWEATHER_API_KEY` as required, so expect it to report those as missing. API examples are in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `GOOGLE_API_KEY` | Required | Gemini API key, read by the Google GenAI SDK. |
| `GOOGLE_GENAI_USE_VERTEXAI` | Required | Set to `FALSE` to use the Gemini API key instead of Vertex AI. |
| `OPENWEATHER_API_KEY` | Optional | OpenWeatherMap key for air quality. Without it the agent uses Open-Meteo. |
| `GEMINI_MODEL` | Optional | Model name. Default `gemini-2.5-flash`. |
| `WEB_DIR` | Optional | Folder of the built UI to serve. Default `frontend/build`. |
| `ADK_SERVER_URL` | Optional | Backend URL used by `health.py` and the integration tests. Default `http://localhost:8000`. |
| `FRONTEND_SERVER_URL` | Optional | Frontend URL used by `health.py`. Default `http://localhost:3000`. |

## Deploy

Open a PR into `main`. To release, merge `main` → `production` with a merge commit. GitHub Actions deploys to the cPanel server automatically: it builds the frontend, pushes the runtime files (`weather_agent/`, `passenger_wsgi.py`, `requirements.txt` and the build) to the `deploy` branch, and the server pulls that branch. Never commit to `deploy` by hand. Secrets live only in the server's `.env` and are never committed.

## Contributing

Fork the repo, create a branch, and open a PR into `main`. Only the owner merges.
