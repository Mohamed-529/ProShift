"use client";

import { Database, ShieldCheck } from "lucide-react";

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

const AI_STEPS = [
  {
    step: "01",
    title: "Read Messy Updates",
    desc: "Gemini reads supplier emails, PDFs, and CSVs in English, Tamil, and Tanglish to pull out dates, prices, and unit counts.",
    stat: "Structured JSON",
  },
  {
    step: "02",
    title: "Verify Every Word",
    desc: "Every number must match an exact [start:end] quote in the email. Paraphrased or negative lines like 'cannot confirm' are blocked.",
    stat: "0 Unsafe Confirms",
  },
  {
    step: "03",
    title: "Safe Backup Rules",
    desc: "8/9 live Gemini checks passed strict grounding. If the AI service is busy, ProofShift switches to deterministic rules without guessing.",
    stat: "108/108 Guardrail Pass",
  },
  {
    step: "04",
    title: "Humans Keep Control",
    desc: "AI never spends money or sends orders. Quality Lead verifies delays and Procurement Manager signs every split delivery.",
    stat: "4-Role RBAC Lock",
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
        {/* 1. Full-Width Grounded Data & Math Card (Indirect, Plain English) */}
        <article className="rounded-[10px] border border-outline bg-white p-6 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
            <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Grounded in Real Data</span>
          </div>
          <h2 className="mt-2 text-[22px] font-semibold tracking-tight text-[#11181C]">
            Real supply history, live port weather, and exact rupee math — never guessed.
          </h2>
          <p className="mt-2 max-w-4xl text-[14px] leading-relaxed text-[#475569]">
            Most AI tools make up estimates on the fly. ProofShift separates the demo story from real-world shipping data and checks every rupee with exact calculator math:
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-[8px] border border-outline bg-[#F8FAFC] p-4">
              <div className="font-mono text-[12px] font-semibold text-[#0F4C5C]">62,897 Real Past Orders</div>
              <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">
                Our delivery-risk score is trained on the real DataCo supply-chain dataset (<span className="font-mono text-[12px]">ROC-AUC 0.746976</span>) to flag late-shipment patterns.
              </p>
            </div>
            <div className="rounded-[8px] border border-outline bg-[#F8FAFC] p-4">
              <div className="font-mono text-[12px] font-semibold text-[#0F4C5C]">Live Ennore Port Weather</div>
              <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">
                Pulls live wind, gusts, and temperature at Ennore Port (<span className="font-mono text-[12px]">13.21°N, 80.32°E</span>) via Open-Meteo alongside Sea-Intelligence delay benchmarks (<span className="font-mono text-[12px]">62.6%</span> on-time).
              </p>
            </div>
            <div className="rounded-[8px] border border-outline bg-[#F8FAFC] p-4">
              <div className="font-mono text-[12px] font-semibold text-[#0F4C5C]">Exact Checked Math</div>
              <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">
                Every split-delivery saving (<span className="font-mono text-[12px]">₹23,66,600</span>) is calculated with <span className="font-mono text-[12px]">Decimal.js</span> and double-checked against independent BigInt math tests.
              </p>
            </div>
          </div>
        </article>

        {/* 2. Full-Width Line-by-Line Boxed AI Response & Responsible Use */}
        <article className="rounded-[10px] border border-outline bg-white p-6 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>AI Response &amp; Responsible Use</span>
          </div>
          <h2 className="mt-2 text-[22px] font-semibold tracking-tight text-[#11181C]">
            How ProofShift uses AI — and stops it from making costly mistakes.
          </h2>
          <p className="mt-2 max-w-4xl text-[14px] leading-relaxed text-[#475569]">
            Here is the exact 4-step path every supplier message goes through before it can change a factory order:
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AI_STEPS.map((s) => (
              <div
                key={s.step}
                className="flex flex-col justify-between rounded-[8px] border border-outline bg-[#F8FAFC] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#0F4C5C]">STEP {s.step}</span>
                    <span className="rounded bg-[#ECFDF5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#15803D]">
                      {s.stat}
                    </span>
                  </div>
                  <h3 className="mt-2 text-[15px] font-semibold text-[#11181C]">{s.title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#475569]">{s.desc}</p>
                </div>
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
