"use client";

import { useEffect, useRef, useState } from "react";

interface HowItWorksEditorialSectionProps {
  entering: boolean;
  onEnterDesk: () => void;
}

// Shared coordinate system for viewBox="0 0 120 560", path "M 10 0 Q 180 280 10 560":
// At t = y/560, x(t) = 10 + 340 * t * (1 - t):
// y=95  -> x=58, y=280 -> x=95, y=465 -> x=58
const STEPS = [
  {
    num: "01",
    yPx: 95,
    xPx: 58,
    textLeftPx: 104, // 58 + 22 (radius) + 24 (gap)
    threshold: 0.17,
    title: "Read the supplier update",
    desc: "Paste any supplier email, PDF, or CSV in English, Tamil, or Tanglish. ProofShift pulls out dates, prices, and unit counts, and highlights the exact [start:end] line so nothing is guessed.",
    badge: "Delivery revised from 4 to 7 days.",
    badgeTone: "mint",
  },
  {
    num: "02",
    yPx: 280,
    xPx: 95,
    textLeftPx: 141, // 95 + 22 (radius) + 24 (gap)
    threshold: 0.5,
    title: "Reopen the approval",
    desc: "If a supplier slips from 4 days to 7 days after sign-off, ProofShift freezes execution in Review Hold. Once Quality verifies the delay, the old approval automatically reopens.",
    badge: "REVIEW HOLD → REOPENED",
    badgeTone: "orange",
  },
  {
    num: "03",
    yPx: 465,
    xPx: 58,
    textLeftPx: 104, // 58 + 22 (radius) + 24 (gap)
    threshold: 0.83,
    title: "Approve the split delivery",
    desc: "Instead of air-shipping all 5,000 parts, ProofShift sizes the exact 2,334-unit air bridge to keep the factory running, sends 2,666 by sea, and seals a tamper-proof SHA-256 PDF.",
    badge: "₹23,66,600 PROJECTED SAVINGS",
    badgeTone: "mint",
  },
] as const;

export function HowItWorksEditorialSection({
  entering,
  onEnterDesk,
}: HowItWorksEditorialSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setScrollProgress(1);
      return;
    }

    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const start = vh * 0.82;
      const end = vh * 0.18;
      const raw = (start - rect.top) / Math.max(1, start - end + rect.height * 0.4);
      setScrollProgress(Math.max(0, Math.min(1, raw)));
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const dashOffset = Math.round(1000 * (1 - scrollProgress));

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="relative flex scroll-mt-14 items-center border-b border-outline bg-[#F7F8F5] py-12 lg:min-h-[calc(100vh-57px)] lg:py-14"
    >
      <div className="mx-auto grid w-full max-w-[1260px] items-center gap-10 px-4 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:gap-10">
        {/* Left: Editorial Heading + Stationary Chennai Port Image */}
        <div className="flex flex-col justify-center">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#005A4E]">
              HOW IT WORKS
            </p>
            <h2
              id="how-it-works-heading"
              className="mt-2.5 text-[32px] font-semibold leading-[1.1] tracking-[-0.025em] text-[#11181C] sm:text-[40px]"
            >
              From a late email
              <br />
              <span className="text-[#005A4E]">to a recovery plan.</span>
            </h2>
          </div>

          <div className="mt-5 w-full max-w-[600px]">
            <img
              src="/images/how-it-works-chennai.jpg"
              alt="Procurement specialist reviewing a late supplier email at her laptop overlooking Chennai Port"
              width={692}
              height={423}
              className="h-auto w-full select-none object-cover"
              style={{
                WebkitMaskImage: "linear-gradient(to right, #000 76%, transparent 100%)",
                maskImage: "linear-gradient(to right, #000 76%, transparent 100%)",
              }}
            />
          </div>
        </div>

        {/* Right: Desktop Exact-Geometry Curved Timeline (viewBox 0 0 120 560) */}
        <div>
          {/* Desktop (lg+) exact 560px curved timeline */}
          <div className="relative hidden h-[560px] w-full lg:block">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 h-[560px] w-[120px]"
              style={{
                WebkitMaskImage:
                  "linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)",
                maskImage:
                  "linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)",
              }}
            >
              <svg viewBox="0 0 120 560" width="120" height="560" className="h-[560px] w-[120px]">
                {/* Background subtle muted gray arc */}
                <path
                  d="M 10 0 Q 180 280 10 560"
                  fill="none"
                  stroke="#D1D5DB"
                  strokeWidth="1"
                />
                {/* Foreground terracotta scroll-progress arc */}
                <path
                  d="M 10 0 Q 180 280 10 560"
                  fill="none"
                  stroke="#D95D39"
                  strokeWidth="2"
                  strokeLinecap="round"
                  pathLength={1000}
                  strokeDasharray="1000"
                  strokeDashoffset={dashOffset}
                  className="motion-reduce:transition-none"
                />
              </svg>
            </div>

            <ol className="relative h-full w-full">
              {STEPS.map((step) => {
                const reached = scrollProgress >= step.threshold;
                return (
                  <li
                    key={step.num}
                    className="contents"
                  >
                    {/* Badge centered strictly on (xPx, yPx) with 6px background ring */}
                    <div
                      style={{
                        left: `${step.xPx}px`,
                        top: `${step.yPx}px`,
                        boxShadow: "0 0 0 6px #F7F8F5",
                      }}
                      className={`absolute z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-mono text-[14px] font-semibold transition-all duration-300 ${
                        reached
                          ? "scale-105 bg-[#D95D39] text-white shadow-xs"
                          : "border border-[#0F4C5C] bg-[#F7F8F5] text-[#0F4C5C]"
                      }`}
                    >
                      {step.num}
                    </div>

                    {/* Text block horizontally aligned 24px right of badge */}
                    <div
                      style={{
                        left: `${step.textLeftPx}px`,
                        top: `${step.yPx}px`,
                        width: `calc(100% - ${step.textLeftPx}px)`,
                      }}
                      className="absolute -translate-y-1/2"
                    >
                      <h3
                        className={`text-[18px] font-semibold tracking-tight transition-colors duration-200 ${
                          reached ? "text-[#11181C]" : "text-[#334155]"
                        }`}
                      >
                        {step.title}
                      </h3>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-[#475569]">
                        {step.desc}
                      </p>
                      <div className="mt-2">
                        {step.badgeTone === "mint" ? (
                          <span className="inline-block rounded-[4px] bg-[#E3F1EC] px-2.5 py-1 font-mono text-[11.5px] font-medium text-[#005A4E]">
                            {step.badge}
                          </span>
                        ) : (
                          <span className="inline-block font-mono text-[11.5px] font-semibold tracking-wide text-[#D95D39]">
                            {step.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Tablet / Mobile clean standard vertical stack */}
          <ol className="space-y-7 lg:hidden">
            {STEPS.map((step) => {
              const reached = scrollProgress >= step.threshold;
              return (
                <li key={step.num} className="flex items-start gap-4">
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-mono text-[14px] font-semibold ${
                      reached
                        ? "bg-[#D95D39] text-white"
                        : "border border-[#0F4C5C] bg-[#F7F8F5] text-[#0F4C5C]"
                    }`}
                  >
                    {step.num}
                  </span>
                  <div>
                    <h3 className="text-[18px] font-semibold tracking-tight text-[#11181C]">
                      {step.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-relaxed text-[#475569]">
                      {step.desc}
                    </p>
                    <div className="mt-2">
                      {step.badgeTone === "mint" ? (
                        <span className="inline-block rounded-[4px] bg-[#E3F1EC] px-2.5 py-1 font-mono text-[12px] font-medium text-[#005A4E]">
                          {step.badge}
                        </span>
                      ) : (
                        <span className="inline-block font-mono text-[12px] font-semibold tracking-wide text-[#D95D39]">
                          {step.badge}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-6 lg:pl-[104px]">
            <button
              type="button"
              disabled={entering}
              onClick={onEnterDesk}
              className="inline-flex items-center gap-2 rounded-[6px] bg-[#005A4E] px-5 py-2.5 text-[14px] font-medium text-white shadow-xs transition-all duration-200 hover:bg-[#00463D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{entering ? "Loading Chennai Plant Rescue..." : "Try Chennai Plant Rescue (₹23.66L Saved)"}</span>
              <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
