"use client";

import { useEffect, useState } from "react";

const TELEMETRY_CHECKS = [
  { num: "01", label: "RUNWAY TELEMETRY LOCKED", value: "120.0h (5,000 units)" },
  { num: "02", label: "VOI EVIDENCE MATRIX RANKED", value: "SUP-C #1 (₹6,90,000)" },
  { num: "03", label: "DECIMAL.JS SOLVER ARMED", value: "2,334 Bridge / 2,666 Std" },
] as const;

export function TelemetryBootOverlay({
  caption = "CALIBRATING RECOVERY TELEMETRY",
}: {
  caption?: string;
}) {
  const [litCount, setLitCount] = useState(1);

  useEffect(() => {
    const t1 = window.setTimeout(() => { setLitCount(2); }, 150);
    const t2 = window.setTimeout(() => { setLitCount(3); }, 300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const sweepPct = litCount === 1 ? 36 : litCount === 2 ? 72 : 100;
  const dashOffset = 157 - (157 * sweepPct) / 100;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={caption}
      className="flex min-h-[380px] w-full items-center justify-center rounded-[10px] border border-outline bg-[#FAF9F6]/90 p-6 backdrop-blur-md"
    >
      <div className="w-full max-w-[520px] space-y-5">
        <div className="flex items-center gap-4">
          {/* Precision SVG Radial + Linear Vernier Gauge */}
          <svg
            width="58"
            height="58"
            viewBox="0 0 60 60"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <circle cx="30" cy="30" r="25" stroke="#CBD5E1" strokeWidth="2.5" strokeDasharray="3 3" />
            <circle
              cx="30"
              cy="30"
              r="25"
              stroke="#0F4C5C"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="157"
              strokeDashoffset={dashOffset}
              transform="rotate(-90 30 30)"
              className="transition-[stroke-dashoffset] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
            />
            <circle cx="30" cy="30" r="4" fill="#0F4C5C" />
            <line x1="30" y1="10" x2="30" y2="15" stroke="#0F4C5C" strokeWidth="1.5" />
            <line x1="50" y1="30" x2="45" y2="30" stroke="#0F4C5C" strokeWidth="1.5" />
            <line x1="30" y1="50" x2="30" y2="45" stroke="#0F4C5C" strokeWidth="1.5" />
            <line x1="10" y1="30" x2="15" y2="30" stroke="#0F4C5C" strokeWidth="1.5" />
          </svg>

          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0F4C5C]">
              {caption}
            </p>
            {/* Linear Vernier Scale */}
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
              <div
                className="h-full bg-[#0F4C5C] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                style={{ width: `${sweepPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-outline pt-4 font-mono text-[12px]">
          {TELEMETRY_CHECKS.map((item, idx) => {
            const lit = idx < litCount;
            return (
              <div
                key={item.num}
                className={`flex items-center justify-between gap-3 rounded-[6px] border px-3 py-2 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                  lit
                    ? "border-[#0F4C5C]/30 bg-white text-[#11181C] opacity-100"
                    : "border-transparent bg-transparent text-[#64748B] opacity-40"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5 truncate">
                  <span
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                      lit ? "bg-[#15803D]" : "bg-[#CBD5E1]"
                    }`}
                  />
                  <span className="text-[#0F4C5C]">{item.num}</span>
                  <span className="truncate font-medium">{item.label}</span>
                </span>
                <span className="shrink-0 font-semibold text-[#0F4C5C] tabular-nums">
                  -&gt; {item.value}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
