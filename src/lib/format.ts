/**
 * Display-only Indian INR & operational formatting helpers.
 * Never performs authoritative business or financial calculations.
 */

export function formatInr(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(num);
}

export function formatNumberIn(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(num);
}

export function formatInrCompact(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  if (!Number.isFinite(num)) return String(value);
  const abs = Math.abs(num);
  if (abs >= 10_000_000) {
    return `₹${(num / 10_000_000).toFixed(2)} Cr`;
  }
  if (abs >= 100_000) {
    return `₹${(num / 100_000).toFixed(2)} L`;
  }
  return formatInr(num);
}

export function formatCountdownHms(remainingHours: number | null | undefined): {
  hoursText: string;
  hmsText: string;
  expired: boolean;
} {
  if (remainingHours === null || remainingHours === undefined || !Number.isFinite(remainingHours)) {
    return { hoursText: "—", hmsText: "—", expired: false };
  }
  if (remainingHours <= 0) {
    return { hoursText: "0h", hmsText: "00:00:00", expired: true };
  }
  const totalSeconds = Math.max(0, Math.floor(remainingHours * 3600));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    hoursText: `${Number(remainingHours.toFixed(1))}h`,
    hmsText: `${pad(hrs)}:${pad(mins)}:${pad(secs)}`,
    expired: false,
  };
}

export function formatTimestampShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}
