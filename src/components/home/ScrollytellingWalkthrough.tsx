"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, FileCheck2, ShieldCheck } from "lucide-react";
import { PortToPlantCorridorMap } from "@/components/home/PortToPlantCorridorMap";
import { AdaptiveButton } from "@/components/ui/AdaptiveButton";

interface ChapterSpec {
  index: number;
  code: string;
  pillar: string;
  headline: string;
  body: string;
  metrics: readonly { label: string; value: string; tone?: "default" | "deadline" | "critical" | "verified" }[];
  statusPill: string;
}

const CHAPTERS: readonly ChapterSpec[] = [
  {
    index: 0,
    code: "01",
    pillar: "CHAPTER 01 — EVIDENCE INTELLIGENCE",
    headline: "Find the proof.",
    body: "Before dispatching expedited freight, ProofShift scans every supplier gap across the Tamil Nadu corridor. Supplier C's missing capacity confirmation outranks lower-value checks by expected decision payoff.",
    metrics: [
      { label: "Expected Decision Value", value: "₹6,90,000", tone: "verified" },
      { label: "Top Missing Proof", value: "SUP-C Capacity Units", tone: "default" },
      { label: "Response ETA", value: "4h (Feasible)", tone: "default" },
    ],
    statusPill: "VOI_SCAN • RANK #1",
  },
  {
    index: 1,
    code: "02",
    pillar: "CHAPTER 02 — DECISION DEADLINE",
    headline: "Beat the clock.",
    body: "The camera locks onto Chennai Assembly Plant Line B. With 5,000 units on hand at 1,000 units/day burn, inventory runs out at 120h — leaving an exact 18h safe window before the 96h fallback + 2h approval + 4h buffer closes.",
    metrics: [
      { label: "On-Hand Inventory", value: "5,000 units", tone: "default" },
      { label: "Inventory Runway", value: "120h", tone: "default" },
      { label: "Safe Decision Window", value: "18h cutoff", tone: "deadline" },
    ],
    statusPill: "RUNWAY_LOCK • 18H WINDOW",
  },
  {
    index: 2,
    code: "03",
    pillar: "CHAPTER 03 — SELF-INVALIDATING APPROVAL",
    headline: "Reopen the decision.",
    body: "Ennore Port congestion shifts SUP-B's verified commitment from 96h to 168h (+72h supplier delay). ProofShift places execution on review hold, verifies the updated email, and automatically invalidates the obsolete approval.",
    metrics: [
      { label: "Commitment Shift", value: "96h → 168h", tone: "critical" },
      { label: "Supplier Delay", value: "+72h delay", tone: "critical" },
      { label: "Approval Gate", value: "INVALIDATED_REOPENED", tone: "critical" },
    ],
    statusPill: "PORT_ALERT • +72H DELAY",
  },
  {
    index: 3,
    code: "04",
    pillar: "CHAPTER 04 — RESCUE PLANNER",
    headline: "Rescue production.",
    body: "Rather than air-freighting all 5,000 units, the Decimal.js bridge engine splits the order: 2,334 emergency units arrive at 100h from the illustrative express air hub, while 2,666 standard units arrive at 172h.",
    metrics: [
      { label: "Emergency Bridge", value: "2,334 units @ 100h", tone: "verified" },
      { label: "Standard Freight", value: "2,666 units @ 172h", tone: "default" },
      { label: "Line Downtime", value: "0h modeled", tone: "verified" },
    ],
    statusPill: "BRIDGE_DISPATCH • SPLIT PO",
  },
  {
    index: 4,
    code: "05",
    pillar: "CHAPTER 05 — VERIFIED RECOVERY PACK",
    headline: "Prove the outcome.",
    body: "Chennai Assembly Plant stabilizes with zero stoppage. ProofShift seals the Split Delivery PO draft, Unicode PDF, and canonical SHA-256 audit receipt for independent verification.",
    metrics: [
      { label: "Downtime Avoided", value: "52h avoided", tone: "verified" },
      { label: "Projected Savings", value: "₹23,66,600", tone: "verified" },
      { label: "Expedited Reduction", value: "53.32% fewer", tone: "default" },
    ],
    statusPill: "PACK_GENERATED • SHA-256",
  },
] as const;

export function ScrollytellingWalkthrough({
  onEnterDesk,
  entering,
}: {
  onEnterDesk: () => Promise<void>;
  entering: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chapterRefs = useRef<(HTMLElement | null)[]>([]);
  const scrollProgressRef = useRef<number>(0);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const [activeChapter, setActiveChapter] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  // IntersectionObserver identifies active story chapter (forward & reverse)
  useEffect(() => {
    const els = chapterRefs.current.filter((el): el is HTMLElement => el !== null);
    if (els.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const idxAttr = entry.target.getAttribute("data-chapter-index");
            const idx = idxAttr ? Number(idxAttr) : NaN;
            if (Number.isFinite(idx)) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx !== null) {
          setActiveChapter(bestIdx);
        }
      },
      {
        rootMargin: "-20% 0px -30% 0px",
        threshold: [0.2, 0.45, 0.7],
      }
    );

    for (const el of els) observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Continuous scroll interpolation (zero React rerenders per scroll pixel)
  useEffect(() => {
    let rafId = 0;
    const updateFromScroll = () => {
      const els = chapterRefs.current;
      const first = els[0];
      const last = els[CHAPTERS.length - 1];
      if (!first || !last) return;

      const viewportMid = window.innerHeight * 0.45;
      const startTop = first.getBoundingClientRect().top;
      const endTop = last.getBoundingClientRect().top;
      const span = Math.max(1, endTop - startTop);
      const raw = ((viewportMid - startTop) / span) * (CHAPTERS.length - 1);
      const clamped = Math.max(0, Math.min(CHAPTERS.length - 1, raw));
      scrollProgressRef.current = clamped;

      if (progressBarRef.current) {
        const pct = Math.round((clamped / (CHAPTERS.length - 1)) * 100);
        progressBarRef.current.style.width = `${pct}%`;
      }
    };

    const onScroll = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updateFromScroll);
    };

    updateFromScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const scrollToChapter = (idx: number) => {
    const target = chapterRefs.current[idx];
    if (!target) return;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
  };

  return (
    <section
      id="workflow-walkthrough"
      ref={containerRef}
      aria-label="Five-stage interactive recovery walkthrough"
      className="relative mt-12 border-t border-outline pt-8 pb-24"
    >
      {/* Mobile Compact Sticky Map (35-45% viewport height, static fallback on short screens) */}
      <div className="sticky top-[57px] z-20 mb-6 h-[38vh] min-h-[220px] max-h-[320px] lg:hidden [@media(max-height:640px)]:static">
        <PortToPlantCorridorMap
          activeStageIndex={activeChapter}
          onSelectStage={scrollToChapter}
          autoPlay={false}
          reducedMotion={reducedMotion}
          showControls={false}
          compactFooter={false}
          scrollProgressRef={scrollProgressRef}
        />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Five Editorial Chapters */}
        <div className="space-y-12 lg:col-span-5 lg:space-y-24 lg:py-8">
          {CHAPTERS.map((ch) => {
            const isActive = activeChapter === ch.index;
            return (
              <article
                key={ch.code}
                ref={(el) => { chapterRefs.current[ch.index] = el; }}
                data-chapter-index={ch.index}
                aria-current={isActive ? "step" : undefined}
                className={`rounded-[12px] border bg-surface p-6 transition-all duration-200 lg:min-h-[54vh] lg:flex lg:flex-col lg:justify-center ${
                  isActive
                    ? "border-primary/50 shadow-[0_10px_30px_rgba(15,76,92,0.08)]"
                    : "border-outline opacity-80 hover:opacity-100"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
                    {ch.pillar}
                  </span>
                  <span className="rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-surface-secondary">
                    {ch.statusPill}
                  </span>
                </div>

                <h2 className="mt-3 text-[32px] font-semibold leading-[1.12] tracking-tight text-[#172521] sm:text-[38px]">
                  <span className="mr-2.5 font-mono text-[20px] text-primary">{ch.code}</span>
                  {ch.headline}
                </h2>

                <p className="mt-4 text-[15px] leading-relaxed text-surface-secondary">
                  {ch.body}
                </p>

                <dl className="mt-6 grid grid-cols-1 gap-3 border-t border-outline pt-4 sm:grid-cols-3">
                  {ch.metrics.map((m) => {
                    const valColor =
                      m.tone === "verified"
                        ? "text-[#15803D]"
                        : m.tone === "critical"
                          ? "text-[#B91C1C]"
                          : m.tone === "deadline"
                            ? "text-[#D95D39]"
                            : "text-on-surface";
                    return (
                      <div key={m.label} className="min-w-0 rounded-[8px] border border-outline bg-canvas p-2.5">
                        <dt className="text-[10px] font-medium uppercase tracking-wider text-surface-muted">
                          {m.label}
                        </dt>
                        <dd
                          className={`mt-1 break-words font-mono font-semibold tabular-nums ${
                            m.value.length > 14 ? "text-[10.5px] leading-tight" : "text-[13px]"
                          } ${valColor}`}
                        >
                          {m.value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                {/* Chapter 05 Compact Recovery Receipt Illustration */}
                {ch.index === 4 && (
                  <div className="mt-5 rounded-[8px] border border-[#15803D]/35 bg-[#ECFDF5]/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#15803D]">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        <span>RECOVERY RECEIPT • SIMULATED DRAFT ONLY</span>
                      </span>
                      <FileCheck2 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                    </div>
                    <div className="mt-2 space-y-1 font-mono text-[11px] text-[#182D30]">
                      <div>Split PO: 2,334 emergency (100h) + 2,666 standard (172h)</div>
                      <div className="truncate text-[#526563]">
                        SHA-256 Audit Digest: canonical-json-v1 • verifiable server-side
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {/* Right: Desktop Sticky Continuous Scroll-Driven Camera Map */}
        <div className="hidden lg:col-span-7 lg:block">
          <div className="sticky top-20 h-[72vh]">
            <PortToPlantCorridorMap
              activeStageIndex={activeChapter}
              onSelectStage={scrollToChapter}
              autoPlay={false}
              reducedMotion={reducedMotion}
              showControls={false}
              compactFooter={false}
              scrollProgressRef={scrollProgressRef}
            />
          </div>
        </div>
      </div>

      {/* Architectural Floating Bottom Navigation Strip */}
      <div
        role="navigation"
        aria-label="Walkthrough stage navigation"
        className="sticky bottom-3 z-30 mx-auto mt-8 flex max-w-[1160px] flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#BACBC5] bg-white/95 px-4 py-2.5 shadow-[0_10px_28px_rgba(24,45,48,0.12)]"
      >
        <div className="font-mono text-[11px] font-semibold tracking-wider text-[#0F4C5C]">
          PROOFSHIFT / RECOVERY WORKFLOW
        </div>

        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-1" role="group" aria-label="Walkthrough chapters">
            {CHAPTERS.map((ch) => {
              const active = activeChapter === ch.index;
              return (
                <button
                  key={ch.code}
                  type="button"
                  onClick={() => { scrollToChapter(ch.index); }}
                  aria-pressed={active}
                  className={`rounded-[5px] px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors duration-150 ${
                    active
                      ? "bg-[#0F4C5C] text-white"
                      : "text-[#526563] hover:bg-[#EEF3F0] hover:text-[#182D30]"
                  }`}
                >
                  {ch.code}
                </button>
              );
            })}
          </div>
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
            <div
              ref={progressBarRef}
              className="h-full bg-[#0F4C5C] transition-[width] duration-75"
              style={{ width: "0%" }}
            />
          </div>
        </div>

        {activeChapter < CHAPTERS.length - 1 ? (
          <button
            type="button"
            onClick={() => { scrollToChapter(activeChapter + 1); }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 font-mono text-[12px] font-semibold text-[#0F4C5C] hover:bg-[#E1F1EB]"
          >
            <span>Next stage</span>
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <AdaptiveButton disabled={entering} onClick={() => void onEnterDesk()}>
            <span>{entering ? "Loading..." : "Try Chennai Plant Rescue"}</span>
            <ArrowRight className="ps-arrow h-3.5 w-3.5" aria-hidden="true" />
          </AdaptiveButton>
        )}
      </div>
    </section>
  );
}
