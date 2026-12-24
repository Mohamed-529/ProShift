"use client";

import { useEffect, useRef, useState } from "react";

interface HowItWorksEditorialSectionProps {
  entering: boolean;
  onEnterDesk: () => void;
}

const STEPS = [
  {
    num: "01",
    threshold: 0.2,
    staggerClass: "lg:ml-0",
    title: "Read the supplier update",
    desc: "Paste any supplier email, PDF, or CSV in English, Tamil, or Tanglish. ProofShift pulls out dates, prices, and unit counts, and highlights the exact [start:end] line so nothing is guessed.",
    badge: "Delivery revised from 4 to 7 days.",
    badgeTone: "mint",
  },
  {
    num: "02",
    threshold: 0.52,
    staggerClass: "lg:ml-10",
    title: "Reopen the approval",
    desc: "If a supplier slips from 4 days to 7 days after sign-off, ProofShift freezes execution in Review Hold. Once Quality verifies the delay, the old approval automatically reopens.",
    badge: "REVIEW HOLD → REOPENED",
    badgeTone: "orange",
  },
  {
    num: "03",
    threshold: 0.82,
    staggerClass: "lg:ml-0",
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
      // Smoothly progress 0 -> 1 as #how-it-works travels through viewport
      const start = vh * 0.82;
      const end = vh * 0.22;
      const raw = (start - rect.top) / Math.max(1, start - end + rect.height * 0.35);
      const clamped = Math.max(0, Math.min(1, raw));
      setScrollProgress(clamped);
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
      <div className="mx-auto grid w-full max-w-[1260px] items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1.02fr_1fr] lg:gap-12">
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

          <div className="mt-5 w-full max-w-[620px]">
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

        {/* Right: Desktop Curved Scroll-Driven SVG Arc + Staggered Badges (01–03) */}
        <div className="relative lg:pl-4">
          <svg
            aria-hidden="true"
            viewBox="0 0 110 420"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -top-6 left-4 hidden h-[calc(100%+48px)] w-[110px] overflow-visible lg:block"
          >
            {/* Background subtle muted gray curved track */}
            <path
              d="M 22 -18 Q 102 210 22 438"
              fill="none"
              stroke="#D1D5DB"
              strokeWidth="1"
            />
            {/* Foreground terracotta scroll-progress arc */}
            <path
              d="M 22 -18 Q 102 210 22 438"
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

          <ol className="space-y-8">
            {STEPS.map((step) => {
              const reached = scrollProgress >= step.threshold;
              return (
                <li
                  key={step.num}
                  className={`relative flex items-start gap-4 sm:gap-5 ${step.staggerClass}`}
                >
                  {/* Numbered Node sitting along the curved arc */}
                  <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center">
                    {reached && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-[-5px] rounded-full border border-[#D95D39]/50 motion-safe:animate-pulse"
                      />
                    )}
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-full font-mono text-[14px] font-semibold transition-all duration-300 ${
                        reached
                          ? "scale-105 bg-[#D95D39] text-white shadow-xs"
                          : "border border-[#0F4C5C] bg-[#F7F8F5] text-[#0F4C5C]"
                      }`}
                    >
                      {step.num}
                    </span>
                  </div>

                  {/* Step Content */}
                  <div className="pt-0.5">
                    <h3
                      className={`text-[19px] font-semibold tracking-tight transition-colors duration-200 ${
                        reached ? "text-[#11181C]" : "text-[#334155]"
                      }`}
                    >
                      {step.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-relaxed text-[#475569]">
                      {step.desc}
                    </p>
                    <div className="mt-2.5">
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

          <div className="mt-8 lg:pl-16">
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
