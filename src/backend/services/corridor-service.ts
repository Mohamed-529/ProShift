import type { Db } from "mongodb";
import {
  computeHaversineKm,
  evaluateCorridorShock,
  type CorridorMode,
  type WeatherTelemetryPoint,
} from "../../domain/logistics-corridor.js";
import type { AuthenticatedSession } from "../auth.js";
import { MongoRepository } from "../repositories.js";
import { computeCaseAnalysis } from "./decision-service.js";

export interface ResolvedCityGeo {
  readonly city: string;
  readonly country: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly geocodeSource: "OPEN_METEO_LIVE" | "OFFLINE_HUB_FALLBACK";
}

export interface SupplierCorridorTelemetry {
  readonly supplierId: string;
  readonly supplierName: string;
  readonly originCity: string;
  readonly destinationCity: string;
  readonly corridorMode: CorridorMode;
  readonly originGeo: ResolvedCityGeo;
  readonly destinationGeo: ResolvedCityGeo;
  readonly weatherSource: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK";
  readonly originWeather: WeatherTelemetryPoint;
  readonly destinationWeather: WeatherTelemetryPoint;
  readonly distanceKm: string;
  readonly severity: "NOMINAL" | "MODERATE_DISRUPTION" | "SEVERE_CORRIDOR_SHOCK";
  readonly baseDeliveryHours: string;
  readonly weatherDelayHours: string;
  readonly delayStdDevHours: string;
  readonly adjustedDeliveryHours: string;
  readonly baseSafeCutoffHours: string | null;
  readonly shockedSafeCutoffHours: string | null;
  readonly cutoffCompressionHours: string;
  readonly advisorySummary: string;
}

const KNOWN_HUBS: Readonly<Record<string, { country: string; lat: number; lon: number }>> = {
  chennai: { country: "India", lat: 13.0827, lon: 80.2707 },
  coimbatore: { country: "India", lat: 11.0168, lon: 76.9558 },
  pune: { country: "India", lat: 18.5204, lon: 73.8567 },
  bengaluru: { country: "India", lat: 12.9716, lon: 77.5946 },
  bangalore: { country: "India", lat: 12.9716, lon: 77.5946 },
  hosur: { country: "India", lat: 12.7409, lon: 77.8253 },
  mumbai: { country: "India", lat: 19.076, lon: 72.8777 },
  hyderabad: { country: "India", lat: 17.385, lon: 78.4867 },
  delhi: { country: "India", lat: 28.6139, lon: 77.209 },
  ahmedabad: { country: "India", lat: 23.0225, lon: 72.5714 },
  shenzhen: { country: "China", lat: 22.5431, lon: 114.0579 },
  shanghai: { country: "China", lat: 31.2304, lon: 121.4737 },
  taipei: { country: "Taiwan", lat: 25.033, lon: 121.5654 },
  singapore: { country: "Singapore", lat: 1.3521, lon: 103.8198 },
  stuttgart: { country: "Germany", lat: 48.7758, lon: 9.1829 },
  tokyo: { country: "Japan", lat: 35.6762, lon: 139.6503 },
  seoul: { country: "South Korea", lat: 37.5665, lon: 126.978 },
};

const geoCache = new Map<string, { expiresAt: number; value: ResolvedCityGeo }>();
const weatherCache = new Map<
  string,
  { expiresAt: number; value: { source: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK"; point: WeatherTelemetryPoint } }
>();

export async function geocodeCityDynamic(rawCity: string, allowNetwork = true): Promise<ResolvedCityGeo> {
  const trimmed = rawCity.trim() || "Chennai";
  const key = trimmed.toLowerCase();
  const now = Date.now();
  const cached = geoCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  if (allowNetwork && process.env["NODE_ENV"] !== "test") {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, 2200);
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=1&language=en&format=json`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{ name?: string; country?: string; latitude?: number; longitude?: number }>;
        };
        const top = json.results?.[0];
        if (top && typeof top.latitude === "number" && typeof top.longitude === "number") {
          const resolved: ResolvedCityGeo = {
            city: top.name ?? trimmed,
            country: top.country ?? "Global",
            latitude: top.latitude,
            longitude: top.longitude,
            geocodeSource: "OPEN_METEO_LIVE",
          };
          geoCache.set(key, { expiresAt: now + 3_600_000, value: resolved });
          return resolved;
        }
      }
    } catch {
      // Explicit fallback below
    } finally {
      clearTimeout(timer);
    }
  }

  const hub = KNOWN_HUBS[key] ?? { country: "India", lat: 13.0827, lon: 80.2707 };
  const fallback: ResolvedCityGeo = {
    city: trimmed,
    country: hub.country,
    latitude: hub.lat,
    longitude: hub.lon,
    geocodeSource: "OFFLINE_HUB_FALLBACK",
  };
  geoCache.set(key, { expiresAt: now + 300_000, value: fallback });
  return fallback;
}

export async function fetchWeatherPointDynamic(
  lat: number,
  lon: number,
  allowNetwork = true
): Promise<{ source: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK"; point: WeatherTelemetryPoint }> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const now = Date.now();
  const cached = weatherCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  if (allowNetwork && process.env["NODE_ENV"] !== "test") {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, 2400);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation&timezone=UTC`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const json = (await res.json()) as {
          current?: {
            temperature_2m?: number;
            wind_speed_10m?: number;
            wind_gusts_10m?: number;
            precipitation?: number;
          };
        };
        const c = json.current;
        if (c && typeof c.wind_speed_10m === "number") {
          const val = {
            source: "OPEN_METEO_LIVE" as const,
            point: {
              temperatureC: c.temperature_2m ?? 28,
              windSpeedKmh: c.wind_speed_10m,
              windGustsKmh: c.wind_gusts_10m ?? c.wind_speed_10m,
              precipitationMm: c.precipitation ?? 0,
            },
          };
          weatherCache.set(key, { expiresAt: now + 300_000, value: val });
          return val;
        }
      }
    } catch {
      // Explicit deterministic fallback below
    } finally {
      clearTimeout(timer);
    }
  }

  const fallbackVal = {
    source: "DETERMINISTIC_FALLBACK" as const,
    point: {
      temperatureC: 29.2,
      windSpeedKmh: 16.5,
      windGustsKmh: 24.5,
      precipitationMm: 0.4,
    },
  };
  weatherCache.set(key, { expiresAt: now + 60_000, value: fallbackVal });
  return fallbackVal;
}

export async function evaluateCaseCorridors(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  opts?: { simulateStormShock?: boolean | undefined }
): Promise<{
  caseId: string;
  plantCity: string;
  baseSafeCutoffHours: string | null;
  worstShockDelayHours: string;
  corridors: SupplierCorridorTelemetry[];
}> {
  const repo = new MongoRepository(db);
  const [caseDoc, suppliers, computed] = await Promise.all([
    repo.getCase(session.orgId, caseId),
    repo.listSuppliers(session.orgId, caseId),
    computeCaseAnalysis(db, session, caseId),
  ]);

  const plantCity = caseDoc.inventory.plantCity?.trim() || "Chennai";
  const baseCutoffStr = computed.analysisResult.deadline.remainingDecisionHours;
  const baseCutoffNum = baseCutoffStr !== null ? Number(baseCutoffStr) : null;

  const destGeo = await geocodeCityDynamic(plantCity);
  const destWeatherRes = await fetchWeatherPointDynamic(destGeo.latitude, destGeo.longitude);

  const corridors: SupplierCorridorTelemetry[] = await Promise.all(
    suppliers.map(async (sup) => {
      const originCity = sup.originCity?.trim() || plantCity;
      const mode: CorridorMode = sup.corridorMode ?? "ROAD";
      const originGeo = await geocodeCityDynamic(originCity);
      const originWeatherRes = await fetchWeatherPointDynamic(originGeo.latitude, originGeo.longitude);

      const effectiveOriginWeather: WeatherTelemetryPoint = opts?.simulateStormShock
        ? {
            temperatureC: originWeatherRes.point.temperatureC,
            windSpeedKmh: Math.max(38, originWeatherRes.point.windSpeedKmh),
            windGustsKmh: Math.max(52, originWeatherRes.point.windGustsKmh),
            precipitationMm: Math.max(16, originWeatherRes.point.precipitationMm),
          }
        : originWeatherRes.point;

      const distKm = computeHaversineKm(
        originGeo.latitude,
        originGeo.longitude,
        destGeo.latitude,
        destGeo.longitude
      );

      const shock = evaluateCorridorShock({
        corridorMode: mode,
        baseDeliveryHours: sup.deliveryHours,
        distanceKm: distKm,
        originWeather: effectiveOriginWeather,
        destinationWeather: destWeatherRes.point,
        baseSafeCutoffHours: baseCutoffNum,
      });

      const weatherSource =
        originWeatherRes.source === "OPEN_METEO_LIVE" && destWeatherRes.source === "OPEN_METEO_LIVE"
          ? "OPEN_METEO_LIVE"
          : "DETERMINISTIC_FALLBACK";

      return {
        supplierId: sup.id,
        supplierName: sup.name,
        originCity: originGeo.city,
        destinationCity: destGeo.city,
        corridorMode: mode,
        originGeo,
        destinationGeo: destGeo,
        weatherSource,
        originWeather: effectiveOriginWeather,
        destinationWeather: destWeatherRes.point,
        distanceKm: shock.distanceKm.toFixed(1),
        severity: shock.severity,
        baseDeliveryHours: String(sup.deliveryHours),
        weatherDelayHours: shock.weatherDelayHours.toString(),
        delayStdDevHours: shock.delayStdDevHours.toString(),
        adjustedDeliveryHours: shock.adjustedDeliveryHours.toString(),
        baseSafeCutoffHours: baseCutoffStr,
        shockedSafeCutoffHours: baseCutoffNum !== null ? shock.shockedSafeCutoffHours.toString() : null,
        cutoffCompressionHours: shock.cutoffCompressionHours.toString(),
        advisorySummary: shock.advisorySummary,
      };
    })
  );

  const worstDelay = corridors.reduce((m, c) => Math.max(m, Number(c.weatherDelayHours)), 0);

  return {
    caseId: caseDoc.caseId,
    plantCity: destGeo.city,
    baseSafeCutoffHours: baseCutoffStr,
    worstShockDelayHours: worstDelay.toFixed(1),
    corridors,
  };
}
