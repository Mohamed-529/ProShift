import { d, Decimal, nonNegative } from "./money.js";

export type CorridorMode = "SEA" | "AIR" | "ROAD";
export type CorridorShockSeverity = "NOMINAL" | "MODERATE_DISRUPTION" | "SEVERE_CORRIDOR_SHOCK";

export interface WeatherTelemetryPoint {
  readonly temperatureC: number;
  readonly windSpeedKmh: number;
  readonly windGustsKmh: number;
  readonly precipitationMm: number;
}

export interface CorridorShockEvaluation {
  readonly corridorMode: CorridorMode;
  readonly distanceKm: Decimal;
  readonly severity: CorridorShockSeverity;
  readonly weatherDelayHours: Decimal;
  readonly delayStdDevHours: Decimal;
  readonly adjustedDeliveryHours: Decimal;
  readonly shockedSafeCutoffHours: Decimal;
  readonly cutoffCompressionHours: Decimal;
  readonly advisorySummary: string;
}

export function computeHaversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): Decimal {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth mean radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return new Decimal(R * c).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
}

/**
 * Deterministic Decimal.js Multi-Corridor Weather & Transit Shock Calculator.
 * Translates live origin/destination gust + precipitation telemetry into mode-specific
 * transit delay hours, Monte Carlo volatility (stdDev), and decision cutoff compression.
 */
export function evaluateCorridorShock(input: {
  readonly corridorMode: CorridorMode;
  readonly baseDeliveryHours: Decimal.Value;
  readonly distanceKm: Decimal.Value;
  readonly originWeather: WeatherTelemetryPoint;
  readonly destinationWeather: WeatherTelemetryPoint;
  readonly baseSafeCutoffHours?: Decimal.Value | null | undefined;
}): CorridorShockEvaluation {
  const baseDelivery = nonNegative(input.baseDeliveryHours, "baseDeliveryHours");
  const distKm = nonNegative(input.distanceKm, "distanceKm");
  const baseCutoff =
    input.baseSafeCutoffHours !== undefined && input.baseSafeCutoffHours !== null
      ? Decimal.max(0, d(input.baseSafeCutoffHours))
      : new Decimal(0);

  const peakGust = Math.max(input.originWeather.windGustsKmh, input.destinationWeather.windGustsKmh);
  const peakPrecip = Math.max(input.originWeather.precipitationMm, input.destinationWeather.precipitationMm);

  let delayHrs = new Decimal(0);
  let stdDevHrs = new Decimal(1.5);
  let severity: CorridorShockSeverity = "NOMINAL";

  if (input.corridorMode === "SEA") {
    if (peakGust >= 42 || peakPrecip >= 12) {
      severity = "SEVERE_CORRIDOR_SHOCK";
      // Port berth closure + swell transit slowdown (12h berth hold + 12% transit swell drag)
      delayHrs = new Decimal(12).plus(baseDelivery.mul("0.12")).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(8.5);
    } else if (peakGust >= 24 || peakPrecip >= 3) {
      severity = "MODERATE_DISRUPTION";
      delayHrs = new Decimal(4).plus(baseDelivery.mul("0.05")).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(4.0);
    }
  } else if (input.corridorMode === "AIR") {
    if (peakGust >= 50 || peakPrecip >= 15) {
      severity = "SEVERE_CORRIDOR_SHOCK";
      // Air-cargo ground stop / slot re-sequencing
      delayHrs = new Decimal(6).plus(baseDelivery.mul("0.08")).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(5.0);
    } else if (peakGust >= 32 || peakPrecip >= 5) {
      severity = "MODERATE_DISRUPTION";
      delayHrs = new Decimal(2).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(2.5);
    }
  } else {
    // ROAD highway freight corridor
    const longHaulFactor = Decimal.min(2, distKm.div(800));
    if (peakGust >= 48 || peakPrecip >= 12) {
      severity = "SEVERE_CORRIDOR_SHOCK";
      delayHrs = new Decimal(5)
        .plus(baseDelivery.mul("0.10"))
        .plus(longHaulFactor.mul(2))
        .toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(4.5);
    } else if (peakGust >= 28 || peakPrecip >= 3) {
      severity = "MODERATE_DISRUPTION";
      delayHrs = new Decimal(1.5).plus(longHaulFactor).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
      stdDevHrs = new Decimal(2.2);
    }
  }

  const adjustedDelivery = baseDelivery.plus(delayHrs);
  const shockedCutoff = Decimal.max(0, baseCutoff.minus(delayHrs));
  const compression = baseCutoff.minus(shockedCutoff);

  const advisorySummary =
    severity === "NOMINAL"
      ? `${input.corridorMode} corridor nominal (${distKm.toString()} km; peak gusts ${peakGust} km/h).`
      : `${input.corridorMode} ${severity.replace(/_/g, " ").toLowerCase()}: +${delayHrs.toString()}h transit delay (peak gusts ${peakGust} km/h, precip ${peakPrecip} mm).`;

  return {
    corridorMode: input.corridorMode,
    distanceKm: distKm,
    severity,
    weatherDelayHours: delayHrs,
    delayStdDevHours: stdDevHrs,
    adjustedDeliveryHours: adjustedDelivery,
    shockedSafeCutoffHours: shockedCutoff,
    cutoffCompressionHours: compression,
    advisorySummary,
  };
}
