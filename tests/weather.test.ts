import { describe, expect, it } from "vitest";
import { fetchWeather, geocode } from "../src/main/services";

const forecast = {
  hourly: {
    time: ["2026-12-01T00:00", "2026-12-01T01:00"], temperature_2m: [9.5, 9.1], precipitation: [0, 0.4],
    precipitation_probability: [5, 60], cloud_cover: [10, 90], wind_speed_10m: [4, 6], weather_code: [0, 61], is_day: [0, 0],
  },
  daily: { time: ["2026-12-01"], temperature_2m_max: [18.2], temperature_2m_min: [7.9], weather_code: [61], precipitation_probability_max: [60] },
};

describe("Open-Meteo services", () => {
  it("requests only coordinates and maps the forecast", async () => {
    let requested = "";
    const fetch = async (url: string) => { requested = url; return new Response(JSON.stringify(forecast)); };
    const result = await fetchWeather(fetch, 34.2064, -118.2001, "America/Los_Angeles");
    expect(requested).toContain("latitude=34.2064");
    expect(requested).toContain("timezone=America%2FLos_Angeles");
    expect(result.hours[1]).toMatchObject({ time: "2026-12-01T01:00", precipitation: 0.4, precipitationProbability: 60, code: 61, isDay: false });
    expect(result.days[0]).toMatchObject({ date: "2026-12-01", high: 18.2, low: 7.9 });
  });

  it("formats place search results", async () => {
    const fetch = async () => new Response(JSON.stringify({ results: [{ name: "La Crescenta-Montrose", admin1: "California", country: "United States", latitude: 34.23, longitude: -118.24 }] }));
    expect(await geocode(fetch, "La Crescenta")).toEqual([{ name: "La Crescenta-Montrose, California, United States", latitude: 34.23, longitude: -118.24 }]);
  });
});
