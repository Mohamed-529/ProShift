"use client";

import { Database, ExternalLink, ShieldCheck } from "lucide-react";

const TECH_ITEMS = [
  { label: "Next.js 16 App Router", dot: "bg-[#0F4C5C]", pill: "border-[#0F4C5C]/25 bg-[#0F4C5C]/8 text-[#0F4C5C]" },
  { label: "React 19", dot: "bg-[#0284C7]", pill: "border-[#0284C7]/25 bg-[#F0F9FF] text-[#0369A1]" },
  { label: "Strict TypeScript", dot: "bg-[#2563EB]", pill: "border-[#2563EB]/25 bg-[#EFF6FF] text-[#1D4ED8]" },
  { label: "Decimal.js Exact Math", dot: "bg-[#15803D]", pill: "border-[#15803D]/25 bg-[#ECFDF5] text-[#15803D]" },
  { label: "MongoDB Atlas Transactions", dot: "bg-[#16A34A]", pill: "border-[#16A34A]/25 bg-[#F0FDF4] text-[#15803D]" },
  { label: "Google Gemini AI", dot: "bg-[#D95D39]", pill: "border-[#D95D39]/25 bg-[#FFF7ED] text-[#C2410C]" },
  { label: "Zod Grounding Validator", dot: "bg-[#0F4C5C]", pill: "border-[#0F4C5C]/25 bg-[#0F4C5C]/8 text-[#0F4C5C]" },
  { label: "10,000-Run Monte Carlo", dot: "bg-[#7C3AED]", pill: "border-[#7C3AED]/25 bg-[#F5F3FF] text-[#6D28D9]" },
  { label: "Open-Meteo Live Port Feed", dot: "bg-[#0284C7]", pill: "border-[#0284C7]/25 bg-[#F0F9FF] text-[#0369A1]" },
  { label: "DataCo V5 (62,897 Orders)", dot: "bg-[#D95D39]", pill: "border-[#D95D39]/25 bg-[#FFF7ED] text-[#C2410C]" },
  { label: "pdf-lib + Noto Sans Tamil", dot: "bg-[#0F4C5C]", pill: "border-[#0F4C5C]/25 bg-[#0F4C5C]/8 text-[#0F4C5C]" },
  { label: "HMAC-SHA256 ERP Sandbox", dot: "bg-[#15803D]", pill: "border-[#15803D]/25 bg-[#ECFDF5] text-[#15803D]" },
  { label: "Vitest 95.59% / 90.19%", dot: "bg-[#16A34A]", pill: "border-[#16A34A]/25 bg-[#F0FDF4] text-[#15803D]" },
  { label: "Playwright 36/36 E2E", dot: "bg-[#0F4C5C]", pill: "border-[#0F4C5C]/25 bg-[#0F4C5C]/8 text-[#0F4C5C]" },
] as const;

const DATA_SOURCES = [
  {
    code: "01",
    title: "DataCo Smart Supply Chain V5 (62,897 Real Orders)",
    detail: "Chronologically trained delivery-risk model (ROC-AUC 0.746976) to flag late-shipment patterns.",
    href: "https://data.mendeley.com/datasets/8gx2fvg2k6/5",
    sourceLabel: "Mendeley Data",
  },
  {
    code: "02",
    title: "Open-Meteo Live Marine & Weather Feed",
    detail: "Fetches real-time wind, gusts, and temperature at Ennore Port (13.21°N, 80.32°E) with fallback.",
    href: "https://open-meteo.com/",
    sourceLabel: "Open-Meteo API",
  },
  {
    code: "03",
    title: "Sea-Intelligence Global Liner Performance",
    detail: "Anchors Monte Carlo delay assumptions to real maritime reliability (62.6% on-time, 5.31d avg delay).",
    href: "https://www.sea-intelligence.com/",
    sourceLabel: "Sea-Intelligence",
  },
  {
    code: "04",
    title: "Independent Decimal.js & BigInt Math Oracles",
    detail: "Cross-checks every split-delivery rupee saving (₹23,66,600) with zero rounding drift across 1,000+ property tests.",
    href: null,
    sourceLabel: "Verified Offline",
  },
] as const;

const AI_STEPS = [
  {
    step: "01",
    title: "Multi-Language Evidence Reading",
    tag: "Gemini Structured JSON",
    desc: "Reads English, Tamil, and Tanglish supplier emails, PDFs, and CSVs to extract delivery dates, unit prices, and capacity numbers into strict JSON.",
  },
  {
    step: "02",
    title: "Exact Source Grounding",
    tag: "[start:end] Verifier",
    desc: "Checks every extracted number against its exact verbatim character span in the email, blocking paraphrased, negated ('cannot confirm'), or prompt-injected claims (0 unsafe confirmations).",
  },
  {
    step: "03",
    title: "Commitment Drift & Contradiction",
    tag: "96h -> 168h Guard",
    desc: "Compares incoming lead times and prices against the approved PO commitment to detect drift and automatically trigger REVIEW_HOLD -> INVALIDATED_REOPENED.",
  },
  {
    step: "04",
    title: "Targeted Recovery Questioning",
    tag: "VoI Clarification",
    desc: "When supplier evidence is missing, drafts the exact English & Tamil clarification question ranked highest by rupee decision value.",
  },
  {
    step: "05",
    title: "Calibrated Delivery-Risk ML",
    tag: "DataCo V5 Proxy",
    desc: "Chronologically trained & Platt-calibrated model predicting shipment on-time probability P(actual <= scheduled) as an advisory risk score.",
  },
] as const;

export function ImpactAndTrustBand() {
  return (
    <section
      id="impact-trust"
      aria-label="Proof and AI transparency"
      className="scroll-mt-14 border-y border-outline bg-[#F8FAFC]"
    >
      <div className="mx-auto max-w-[1320px] space-y-6 px-4 py-10 sm:px-6">
        {/* 1. Line-by-Line Grounded Data & Sources (No Boxes) */}
        <article className="px-1 py-2">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
            <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Grounded in Real Data</span>
          </div>
          <h2 className="mt-2 text-[22px] font-semibold tracking-tight text-[#11181C]">
            Real supply history, live port weather, and exact rupee math — never guessed.
          </h2>
          <p className="mt-1.5 max-w-4xl text-[14px] leading-relaxed text-[#475569]">
            ProofShift separates the demo story from real-world shipping baselines and verifies every number against public sources:
          </p>

          <ol className="mt-4 divide-y divide-outline border-l-2 border-[#0F4C5C]/40 pl-4">
            {DATA_SOURCES.map((src) => (
              <li key={src.code} className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#0F4C5C]">{src.code}</span>
                    <span className="text-[14px] font-semibold text-[#11181C]">{src.title}</span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-[#475569]">{src.detail}</p>
                </div>
                {src.href ? (
                  <a
                    href={src.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold text-[#0F4C5C] underline decoration-[#0F4C5C]/40 underline-offset-2 hover:text-[#075E54]"
                  >
                    <span>{src.sourceLabel}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#15803D]">
                    {src.sourceLabel}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </article>

        {/* 2. Line-by-Line Boxed AI Response & Responsible Use (5 Exact Capabilities) */}
        <article className="rounded-[10px] border border-outline bg-white p-6 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>AI Response &amp; Responsible Use</span>
          </div>
          <h2 className="mt-2 text-[22px] font-semibold tracking-tight text-[#11181C]">
            Exactly how ProofShift uses AI — and keeps every decision safe.
          </h2>

          <div className="mt-4 space-y-2.5">
            {AI_STEPS.map((s) => (
              <div
                key={s.step}
                className="flex flex-col gap-1.5 rounded-[8px] border border-outline bg-[#F8FAFC] px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#0F4C5C]">{s.step}</span>
                    <h3 className="text-[14px] font-semibold text-[#11181C]">{s.title}</h3>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">{s.desc}</p>
                </div>
                <span className="shrink-0 self-start rounded bg-[#ECFDF5] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#15803D]">
                  {s.tag}
                </span>
              </div>
            ))}
          </div>
        </article>
      </div>

      {/* Moving Colored Tech Pills (no header label) */}
      <div className="overflow-hidden border-t border-outline bg-white py-3">
        <div className="ps-tech-marquee-wrap relative flex overflow-hidden">
          <div className="ps-tech-marquee flex shrink-0 items-center gap-3 pr-3">
            {[...TECH_ITEMS, ...TECH_ITEMS].map((item, idx) => (
              <span
                key={`${item.label}-${idx}`}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1 font-mono text-[11px] font-semibold ${item.pill}`}
              >
                <span className={`h-2 w-2 rounded-full ${item.dot}`} aria-hidden="true" />
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
