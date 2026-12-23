import { NextResponse } from "next/server";

export interface PortConditionsPayload {
  portName: string;
  coordinates: string;
  source: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK";
  temperatureC: number;
  windSpeedKmh: number;
  windGustsKmh: number;
  precipitationMm: number;
  advisory: "CLEAR" | "MODERATE_SWELL" | "HIGH_GUST_DELAY_RISK";
  observedAtIso: string;
}

const FALLBACK_CONDITIONS: PortConditionsPayload = {
  portName: "Ennore Port (Kamarajar Port)",
  coordinates: "13.21°N, 80.32°E",
  source: "DETERMINISTIC_FALLBACK",
  temperatureC: 29.4,
  windSpeedKmh: 18.5,
  windGustsKmh: 28.0,
  precipitationMm: 0,
  advisory: "MODERATE_SWELL",
  observedAtIso: "2026-12-23T00:00:00.000Z",
};

export async function GET() {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, 2500);
  try {
    const url =
      "https://api.open-meteo.com/v1/forecast?latitude=13.21&longitude=80.32&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation&timezone=Asia%2FKolkata";
    const res = await fetch(url, {
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        wind_speed_10m?: number;
        wind_gusts_10m?: number;
        precipitation?: number;
      };
    };
    const c = json.current;
    if (!c || typeof c.wind_speed_10m !== "number") {
      throw new Error("Incomplete Open-Meteo payload");
    }
    const gusts = c.wind_gusts_10m ?? c.wind_speed_10m;
    const precip = c.precipitation ?? 0;
    const advisory: PortConditionsPayload["advisory"] =
      gusts >= 40 || precip >= 10
        ? "HIGH_GUST_DELAY_RISK"
        : gusts >= 22 || precip >= 2
          ? "MODERATE_SWELL"
          : "CLEAR";

    const payload: PortConditionsPayload = {
      portName: "Ennore Port (Kamarajar Port)",
      coordinates: "13.21°N, 80.32°E",
      source: "OPEN_METEO_LIVE",
      temperatureC: c.temperature_2m ?? 29,
      windSpeedKmh: c.wind_speed_10m,
      windGustsKmh: gusts,
      precipitationMm: precip,
      advisory,
      observedAtIso: c.time ?? new Date().toISOString(),
    };
    return NextResponse.json(
      { ok: true, data: payload },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch {
    return NextResponse.json(
      { ok: true, data: { ...FALLBACK_CONDITIONS, observedAtIso: new Date().toISOString() } },
      { headers: { "Cache-Control": "public, s-maxage=60" } }
    );
  } finally {
    clearTimeout(timer);
  }
}
