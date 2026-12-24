"use client";

import { useEffect, useRef, useState } from "react";

interface HowItWorksEditorialSectionProps {
  entering: boolean;
  onEnterDesk: () => void;
}

const STEPS = [
  {
    num: "01",
    title: "Read the supplier update",
    desc: "Paste any supplier email, PDF, or CSV in English, Tamil, or Tanglish. ProofShift pulls out dates, prices, and unit counts, and highlights the exact [start:end] line so nothing is guessed.",
    badge: "Delivery revised from 4 to 7 days.",
    badgeTone: "mint",
    active: false,
  },
  {
    num: "02",
    title: "Reopen the approval",
    desc: "If a supplier slips from 4 days to 7 days after sign-off, ProofShift freezes execution in Review Hold. Once Quality verifies the delay, the old approval automatically reopens.",
    badge: "REVIEW HOLD → REOPENED",
    badgeTone: "orange",
    active: true,
  },
  {
    num: "03",
    title: "Approve the split delivery",
    desc: "Instead of air-shipping all 5,000 parts, ProofShift sizes the exact 2,334-unit air bridge to keep the factory running, sends 2,666 by sea, and seals a tamper-proof SHA-256 PDF.",
    badge: "₹23,66,600 PROJECTED SAVINGS",
    badgeTone: "mint",
    active: false,
  },
] as const;

export function HowItWorksEditorialSection({
  entering,
  onEnterDesk,
}: HowItWorksEditorialSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRevealed(true);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => { obs.disconnect(); };
  }, []);

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="flex scroll-mt-14 flex-col justify-between bg-[#F7F8F5] md:min-h-[calc(100vh-57px)]"
    >
      <div className="mx-auto grid w-full max-w-[1260px] flex-1 items-center gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:py-10">
        {/* Left: Editorial Headline + Stationary Port & Desk Illustration */}
        <div className="flex flex-col justify-between">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#005A4E]">
              HOW IT WORKS
            </p>
            <h2
              id="how-it-works-heading"
              className="mt-2.5 text-[32px] font-semibold leading-[1.08] tracking-[-0.025em] text-[#11181C] sm:text-[42px]"
            >
              From a late email
              <br />
              <span className="text-[#005A4E]">to a recovery plan.</span>
            </h2>
          </div>

          {/* Clean stationary photo: Chennai Port + Freight Truck + Procurement Desk */}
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

        {/* Right: Single Curved Arc + 3 Numbered Editorial Steps */}
        <div className="relative pl-6 sm:pl-10">
          {/* Single clean symmetric arc passing through nodes 01–03 and extending equally above 01 and below 03 */}
          <svg
            aria-hidden="true"
            viewBox="0 0 44 420"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -top-8 left-6 hidden h-[calc(100%+64px)] w-11 overflow-visible sm:left-10 sm:block"
          >
            <path
              d="M 22 -28 Q 30 210 22 448"
              fill="none"
              stroke="#0F4C5C"
              strokeOpacity="0.45"
              strokeWidth="1.4"
              pathLength={500}
              strokeDasharray="500"
              strokeDashoffset={revealed ? 0 : 0}
              className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700 motion-safe:ease-out"
            />
          </svg>

          <ol className="space-y-7">
            {STEPS.map((step, idx) => (
              <li
                key={step.num}
                className="relative flex items-start gap-4 sm:gap-6"
                style={{
                  transitionDelay: `${idx * 90}ms`,
                }}
              >
                {/* Numbered Node */}
                <div className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center">
                  {step.active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-[-5px] rounded-full border border-[#D95D39]/50"
                    />
                  )}
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full font-mono text-[14px] font-semibold transition-colors duration-200 ${
                      step.active
                        ? "bg-[#D95D39] text-white shadow-xs"
                        : "border border-[#005A4E] bg-[#F7F8F5] text-[#005A4E]"
                    }`}
                  >
                    {step.num}
                  </span>
                </div>

                {/* Step Content */}
                <div className="pt-0.5">
                  <h3 className="text-[19px] font-semibold tracking-tight text-[#11181C]">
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
                      <span className="inline-block font-mono text-[12px] font-semibold tracking-[0.04em] text-[#D95D39]">
                        {step.badge}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-8 pl-15 sm:pl-17">
            <button
              type="button"
              disabled={entering}
              onClick={onEnterDesk}
              className="inline-flex items-center gap-2 rounded-[6px] bg-[#005A4E] px-6 py-2.5 text-[14px] font-medium text-white shadow-xs transition-all duration-200 hover:bg-[#00463D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{entering ? "Entering Recovery Desk..." : "Enter Recovery Desk"}</span>
              <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      </div>

      {/* Minimal Editorial Footer */}
      <footer className="border-t border-outline bg-[#F7F8F5]">
        <div className="mx-auto flex max-w-[1260px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12px] text-[#475569] sm:px-6">
          <span className="font-medium text-[#11181C]">ProofShift</span>
          <span>Simulation only · No purchase orders or emails sent</span>
        </div>
      </footer>
    </section>
  );
}
