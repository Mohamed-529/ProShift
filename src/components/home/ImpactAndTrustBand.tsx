"use client";

import { useState } from "react";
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

const BENCHMARK_POLICIES = [
  {
    id: "PROOFSHIFT_SAFE_BRIDGE",
    name: "ProofShift Safe Bridge",
    feasible: 908,
    strictWins: 537,
    ties: 220,
    p95Cost: "₹72,85,881",
    meanRegret: "₹1,30,188",
    meanDowntime: "15.7h",
    barPct: 100,
    barColor: "bg-[#0F4C5C]",
    summary:
      "Ships only the exact minimum air bridge needed to survive until standard freight arrives. Wins 537/1,000 scenarios outright (220 ties) with the lowest mean regret (₹1,30,188).",
  },
  {
    id: "CHEAPEST_QUOTED",
    name: "Cheapest Quoted",
    feasible: 373,
    strictWins: 89,
    ties: 0,
    p95Cost: "₹1,97,48,436",
    meanRegret: "₹49,33,370",
    meanDowntime: "114.25h",
    barPct: 17,
    barColor: "bg-[#64748B]",
    summary:
      "Picks the lowest quoted unit price without verifying certificates or capacity. Fails feasibility in 627/1,000 scenarios and averages 114.25h factory downtime.",
  },
  {
    id: "ACCEPT_DELAY",
    name: "Accept Delay",
    feasible: 908,
    strictWins: 70,
    ties: 106,
    p95Cost: "₹1,86,92,366",
    meanRegret: "₹43,59,486",
    meanDowntime: "95.35h",
    barPct: 13,
    barColor: "bg-[#D95D39]",
    summary:
      "Waits for the delayed standard shipment with no air bridge. Rarely optimal (70 wins) because factory downtime averages 95.35h and P95 total cost hits ₹1.87 Cr.",
  },
  {
    id: "EXPEDITE_ALL",
    name: "Expedite All (100% Air)",
    feasible: 828,
    strictWins: 0,
    ties: 114,
    p95Cost: "₹1,03,77,607",
    meanRegret: "₹10,11,858",
    meanDowntime: "4.76h",
    barPct: 4,
    barColor: "bg-[#94A3B8]",
    summary:
      "Air-ships the entire order regardless of inventory runway. Wins 0 strict scenarios because it overpays freight on units the factory doesn't need yet (172 infeasible).",
  },
] as const;

export function ImpactAndTrustBand() {
  const [activePolicyId, setActivePolicyId] = useState<string>("PROOFSHIFT_SAFE_BRIDGE");
  const selectedPolicy =
    BENCHMARK_POLICIES.find((p) => p.id === activePolicyId) ?? BENCHMARK_POLICIES[0];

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

          {/* Editorial 1,000-Scenario Benchmark Table (Interactive Row Inspection) */}
          <div className="mt-7 rounded-[10px] border border-outline bg-white p-5 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#D95D39]">
                  1,000 SEEDED SCENARIOS · SEED 20261222 · SYNTHETIC BENCHMARK
                </p>
                <h3 className="mt-1 text-[17px] font-semibold text-[#11181C]">
                  Four recovery policies tested across 1,000 disruption scenarios.
                </h3>
              </div>
              <span className="rounded border border-outline bg-[#F8FAFC] px-2.5 py-1 font-mono text-[10.5px] font-medium text-[#475569]">
                Click any row to inspect
              </span>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-y border-outline bg-[#F8FAFC] font-mono text-[10.5px] uppercase tracking-wider text-[#64748B]">
                    <th className="px-3 py-2.5 font-semibold">Recovery Policy</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Feasible (/1,000)</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Strict Wins</th>
                    <th className="px-3 py-2.5 text-right font-semibold">P95 Total Cost</th>
                    <th className="px-3 py-2.5 font-semibold">Strict Win Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {BENCHMARK_POLICIES.map((row) => {
                    const isActive = row.id === selectedPolicy.id;
                    return (
                      <tr
                        key={row.id}
                        tabIndex={0}
                        role="button"
                        aria-pressed={isActive}
                        onClick={() => { setActivePolicyId(row.id); }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setActivePolicyId(row.id);
                          }
                        }}
                        className={`cursor-pointer transition-colors ${
                          isActive ? "bg-[#0F4C5C]/6" : "hover:bg-[#F8FAFC]"
                        }`}
                      >
                        <td className="px-3 py-3 font-medium text-[#11181C]">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                isActive ? "bg-[#0F4C5C]" : "bg-[#CBD5E1]"
                              }`}
                              aria-hidden="true"
                            />
                            {row.name}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-[#475569]">
                          {row.feasible}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#11181C]">
                          {row.strictWins}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-[#475569]">
                          {row.p95Cost}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${row.barColor}`}
                                style={{ width: `${row.barPct}%` }}
                              />
                            </div>
                            <span className="w-12 text-right font-mono text-[12px] font-semibold tabular-nums text-[#11181C]">
                              {((row.strictWins / 1000) * 100).toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Interactive Row Explanation */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#0F4C5C]/20 bg-[#F8FAFC] px-4 py-3 text-[13px]">
              <div className="min-w-0 flex-1">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
                  {selectedPolicy.name}
                </span>
                <p className="mt-0.5 text-[#334155]">{selectedPolicy.summary}</p>
              </div>
              <div className="flex shrink-0 gap-4 font-mono text-[11.5px] text-[#475569] tabular-nums">
                <span>Mean regret: <strong className="text-[#11181C]">{selectedPolicy.meanRegret}</strong></span>
                <span>Mean downtime: <strong className="text-[#11181C]">{selectedPolicy.meanDowntime}</strong></span>
              </div>
            </div>
          </div>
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
