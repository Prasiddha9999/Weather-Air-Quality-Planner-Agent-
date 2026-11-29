"""Weather and air-quality tools for the ADK agent (Open-Meteo, optional OpenWeatherMap)."""
import os
from datetime import date

import httpx

_TIMEOUT = httpx.Timeout(15.0)
_AQ_LABELS = ["Good", "Fair", "Moderate", "Poor", "Very Poor"]


async def _geocode(client: httpx.AsyncClient, location: str) -> dict:
    parts = [p.strip() for p in location.split(",")]
    if len(parts) == 2:
        try:
            return {"name": location, "lat": float(parts[0]), "lon": float(parts[1])}
        except ValueError:
            pass
    r = await client.get(
        "https://geocoding-api.open-meteo.com/v1/search",
        params={"name": parts[0], "count": 1, "language": "en", "format": "json"},
    )
    r.raise_for_status()
    results = r.json().get("results") or []
    if not results:
        raise ValueError(f"Location not found: {location}")
    g = results[0]
    name = ", ".join(x for x in (g.get("name"), g.get("admin1"), g.get("country")) if x)
    return {"name": name, "lat": g["latitude"], "lon": g["longitude"]}


async def get_weather(location: str, start: str = "", end: str = "") -> dict:
    """Get the daily and hourly weather forecast for a place.

    Args:
        location: City name (e.g. "Kathmandu") or "lat,lon".
        start: First date, YYYY-MM-DD. Defaults to today.
        end: Last date, YYYY-MM-DD. Defaults to start. Forecasts reach about 15 days ahead.

    Returns:
        Resolved location, daily min/max temperature (°C), precipitation (mm),
        max wind (kph) and dominant wind direction (degrees), plus hourly values.
    """
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            place = await _geocode(client, location)
            start = (start or date.today().isoformat())[:10]
            end = (end or start)[:10]
            r = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": place["lat"],
                    "longitude": place["lon"],
                    "daily": "temperature_2m_min,temperature_2m_max,precipitation_sum,"
                    "wind_speed_10m_max,wind_direction_10m_dominant",
                    "hourly": "temperature_2m,precipitation,wind_speed_10m",
                    "wind_speed_unit": "kmh",
                    "timezone": "auto",
                    "start_date": start,
                    "end_date": end,
                },
            )
            r.raise_for_status()
            d = r.json()
    except Exception as e:  # surfaced to the model so it can apply the fallback wording
        return {"status": "error", "error": str(e)}

    daily = d.get("daily", {})
    hourly = d.get("hourly", {})
    return {
        "status": "ok",
        "source": "Open-Meteo API",
        "location": place["name"],
        "timezone": d.get("timezone"),
        "daily": [
            {
                "date": t,
                "tmin_c": daily["temperature_2m_min"][i],
                "tmax_c": daily["temperature_2m_max"][i],
                "precip_mm": daily["precipitation_sum"][i],
                "wind_max_kph": daily["wind_speed_10m_max"][i],
                "wind_dir_deg": daily["wind_direction_10m_dominant"][i],
            }
            for i, t in enumerate(daily.get("time", []))
        ],
        "hourly": [
            {
                "time": t,
                "temp_c": hourly["temperature_2m"][i],
                "precip_mm": hourly["precipitation"][i],
                "wind_kph": hourly["wind_speed_10m"][i],
            }
            for i, t in enumerate(hourly.get("time", []))
        ][:72],
    }


async def get_air_quality(location: str) -> dict:
    """Get current air quality (PM2.5, PM10, AQI category) for a place.

    Args:
        location: City name (e.g. "Kathmandu") or "lat,lon".

    Returns:
        Resolved location, PM2.5 and PM10 in µg/m³, an AQI category and the data source.
    """
    owm_key = os.getenv("OPENWEATHER_API_KEY")
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            place = await _geocode(client, location)
            if owm_key:
                r = await client.get(
                    "https://api.openweathermap.org/data/2.5/air_pollution",
                    params={"lat": place["lat"], "lon": place["lon"], "appid": owm_key},
                )
                r.raise_for_status()
                item = r.json()["list"][0]
                c = item.get("components", {})
                aqi = item["main"]["aqi"]
                return {
                    "status": "ok",
                    "source": "OpenWeatherMap API",
                    "location": place["name"],
                    "pm2_5": c.get("pm2_5"),
                    "pm10": c.get("pm10"),
                    "category": _AQ_LABELS[aqi - 1] if 1 <= aqi <= 5 else "Unknown",
                }
            r = await client.get(
                "https://air-quality-api.open-meteo.com/v1/air-quality",
                params={"latitude": place["lat"], "longitude": place["lon"], "current": "pm2_5,pm10,us_aqi"},
            )
            r.raise_for_status()
            cur = r.json().get("current", {})
    except Exception as e:
        return {"status": "error", "error": str(e)}
    return {
        "status": "ok",
        "source": "Open-Meteo Air Quality API",
        "location": place["name"],
        "pm2_5": cur.get("pm2_5"),
        "pm10": cur.get("pm10"),
        "us_aqi": cur.get("us_aqi"),
    }

