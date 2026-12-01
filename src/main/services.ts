// Weather (Open-Meteo, no API key), place search, and Windows location.
// Only coordinates are sent; never event titles or calendar data.

import type { Place, WeatherForecast } from "../shared/types";
import type { Fetch } from "./providers/graph";
import type { ScriptRunner } from "./providers/outlookDesktop";

const weatherCache = new Map<string, { at: number; value: WeatherForecast }>();

export async function fetchWeather(fetch: Fetch, latitude: number, longitude: number, timeZone: string): Promise<WeatherForecast> {
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.at < 20 * 60_000) return cached.value;
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: "temperature_2m,precipitation,precipitation_probability,cloud_cover,wind_speed_10m,weather_code,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max",
    timezone: timeZone,
    past_days: "3",
    forecast_days: "16",
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error(`Weather service returned ${response.status}.`);
  const j = await response.json();
  const h = j.hourly, d = j.daily;
  const value: WeatherForecast = {
    fetchedAt: new Date().toISOString(),
    hours: (h.time as string[]).map((time, i) => ({
      time, temperature: h.temperature_2m[i], precipitation: h.precipitation[i] ?? 0,
      precipitationProbability: h.precipitation_probability[i] ?? 0, cloudCover: h.cloud_cover[i] ?? 0,
      windSpeed: h.wind_speed_10m[i] ?? 0, code: h.weather_code[i] ?? 0, isDay: h.is_day[i] === 1,
    })),
    days: (d.time as string[]).map((date, i) => ({
      date, high: d.temperature_2m_max[i], low: d.temperature_2m_min[i], code: d.weather_code[i] ?? 0,
      precipitationProbability: d.precipitation_probability_max[i] ?? 0,
    })),
  };
  weatherCache.set(key, { at: Date.now(), value });
  return value;
}

export async function geocode(fetch: Fetch, query: string): Promise<Place[]> {
  if (!query.trim()) return [];
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&name=${encodeURIComponent(query.trim())}`);
  if (!response.ok) throw new Error(`Place search returned ${response.status}.`);
  const j = await response.json();
  return (j.results ?? []).map((r: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }) => ({
    name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
    latitude: r.latitude,
    longitude: r.longitude,
  }));
}

const LOCATION_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Device
$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::Default)
$w.Start()
$deadline = (Get-Date).AddSeconds(12)
while ($w.Status -ne 'Ready' -and $w.Permission -ne 'Denied' -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }
$c = $w.Position.Location
$w.Stop()
if ($w.Permission -eq 'Denied') { Write-Output '{"error":"denied"}' }
elseif ($c.IsUnknown) { Write-Output '{"error":"unknown"}' }
else { Write-Output ('{"latitude":' + $c.Latitude.ToString([Globalization.CultureInfo]::InvariantCulture) + ',"longitude":' + $c.Longitude.ToString([Globalization.CultureInfo]::InvariantCulture) + '}') }
`;

/** Uses Windows Location Services. Requires location access to be on for desktop apps. */
export async function locateWithWindows(run: ScriptRunner): Promise<Place | null> {
  if (process.platform !== "win32") return null;
  const out = JSON.parse((await run(LOCATION_SCRIPT, {})).replace(/^﻿/, "").trim());
  if (out.error === "denied") throw new Error("Windows location access is off. Turn on Settings → Privacy & security → Location → Let desktop apps access your location.");
  if (out.error) return null;
  return { name: "Current location", latitude: out.latitude, longitude: out.longitude };
}
