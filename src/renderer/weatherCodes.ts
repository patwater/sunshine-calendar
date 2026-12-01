// WMO weather interpretation codes used by Open-Meteo.
export function weatherEmoji(code: number, isDay = true): string {
  if (code === 0) return isDay ? "☀️" : "🌙";
  if (code <= 2) return isDay ? "🌤️" : "☁️";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 51 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "🌨️";
  if (code >= 80 && code <= 82) return "🌦️";
  if (code === 85 || code === 86) return "🌨️";
  if (code >= 95) return "⛈️";
  return "🌡️";
}

export function weatherLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code >= 95) return "Thunderstorms";
  return "Weather";
}

const fahrenheit = (c: number) => Math.round((c * 9) / 5 + 32);

/** Both units; Fahrenheit leads for US English, Celsius elsewhere (as in the Mac app). */
export function temperature(c: number): string {
  const f = `${fahrenheit(c)}°F`, celsius = `${Math.round(c)}°C`;
  return navigator.language === "en-US" ? `${f} / ${celsius}` : `${celsius} / ${f}`;
}

export function shortTemperature(c: number): string {
  return navigator.language === "en-US" ? `${fahrenheit(c)}°` : `${Math.round(c)}°`;
}
