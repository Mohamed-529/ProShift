"use client";

import { useEffect, useRef, useState } from "react";
import { formatInr } from "@/lib/format";

export function OdometerNumber({
  value,
  isCurrency = true,
  suffix = "",
  className = "",
}: {
  value: number;
  isCurrency?: boolean;
  suffix?: string;
  className?: string;
}) {
  const [display, setDisplay] = useState<number>(value);
  const prevTargetRef = useRef<number>(value);

  useEffect(() => {
    if (prevTargetRef.current === value) {
      setDisplay(value);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      prevTargetRef.current = value;
      setDisplay(value);
      return;
    }

    const startVal = prevTargetRef.current;
    prevTargetRef.current = value;
    const duration = 900;
    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // cubic-bezier(0.16, 1, 0.3, 1)-like ease-out curve
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + (value - startVal) * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(rafId); };
  }, [value]);

  const formatted = isCurrency ? formatInr(display) : display.toLocaleString("en-IN");

  return (
    <span className={`font-mono tabular-nums whitespace-nowrap ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
}
