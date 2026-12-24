"use client";

import { Cpu, Database, ShieldCheck } from "lucide-react";

const TECH_ITEMS = [
  "Next.js 16 App Router",
  "React 19",
  "Strict TypeScript",
  "Decimal.js Zero-Rounding Solver",
  "MongoDB Atlas Transactions",
  "Official @google/genai (gemini-3.5-flash-lite)",
  "Zod v4 Verbatim Grounding",
  "10,000-Run Web Worker Monte Carlo",
  "Open-Meteo Live Port Telemetry",
  "DataCo V5 (62,897 Real Orders)",
  "pdf-lib + Noto Sans Tamil",
  "HMAC-SHA256 ERP Sandbox",
  "Vitest 95.59% Domain / 90.19% Backend",
  "Playwright 36/36 E2E",
] as const;

export function ImpactAndTrustBand() {
  return (
    <section
      id="impact-trust"
      aria-label="Original data, AI accuracy, and technical implementation"
      className="border-y border-outline bg-[#F8FAFC]"
    >
      <div className="mx-auto max-w-[1320px] px-4 py-10 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Innovation, Originality & Real Data Provenance */}
          <article className="rounded-[10px] border border-outline bg-white p-6 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F4C5C]">
              <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Innovation &amp; Original Data Sources</span>
            </div>
            <h2 className="mt-2 text-[20px] font-semibold tracking-tight text-[#11181C]">
              Built on real supply-chain history, live port weather, and exact math.
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#475569]">
              Instead of guessing numbers with an LLM, ProofShift pairs transparent demo inputs with verified external baselines and deterministic <span className="font-mono text-[12px] text-[#0F4C5C]">Decimal.js</span> calculations:
            </p>
            <ul className="mt-4 space-y-2 text-[13px] text-[#1E293B]">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F4C5C]" aria-hidden="true" />
                <span>
                  <strong>62,897 Real Historical Orders (DataCo V5):</strong> Trains our shipment delivery-risk proxy (<span className="font-mono text-[12px]">ROC-AUC 0.746976</span>).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F4C5C]" aria-hidden="true" />
                <span>
                  <strong>Live Ennore Port Telemetry (Open-Meteo):</strong> Fetches real-time wind, gusts, and temperature at <span className="font-mono text-[12px]">13.21°N, 80.32°E</span>, anchored to Sea-Intelligence reliability (<span className="font-mono text-[12px]">62.6%</span>, <span className="font-mono text-[12px]">5.31d</span> delay).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F4C5C]" aria-hidden="true" />
                <span>
                  <strong>Independent Math Oracles:</strong> Every split-delivery saving (<span className="font-mono text-[12px]">₹23,66,600</span>) is cross-checked by BigInt oracles and <span className="font-mono text-[12px]">1,000+</span> property tests.
                </span>
              </li>
            </ul>
          </article>

          {/* AI Response & Responsible Guardrails */}
          <article className="rounded-[10px] border border-outline bg-white p-6 shadow-[0_1px_2px_rgba(17,24,28,0.04)]">
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>AI Response &amp; Responsible Guardrails</span>
            </div>
            <h2 className="mt-2 text-[20px] font-semibold tracking-tight text-[#11181C]">
              Every AI claim is checked word-for-word before it touches a rupee.
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#475569]">
              Suppliers write messy emails in English, Tamil, and Tanglish. Our AI reads them, but strict deterministic validators block hallucinations, negations, and prompt injections:
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-[6px] border border-outline bg-[#F8FAFC] p-2.5">
                <div className="font-mono text-[18px] font-bold text-[#0F4C5C] tabular-nums">8 / 9</div>
                <div className="mt-0.5 text-[11px] text-[#475569]">Live Gemini Grounded</div>
              </div>
              <div className="rounded-[6px] border border-outline bg-[#F8FAFC] p-2.5">
                <div className="font-mono text-[18px] font-bold text-[#15803D] tabular-nums">108 / 108</div>
                <div className="mt-0.5 text-[11px] text-[#475569]">EN/TA/Negation Pass</div>
              </div>
              <div className="rounded-[6px] border border-outline bg-[#F8FAFC] p-2.5">
                <div className="font-mono text-[18px] font-bold text-[#0F4C5C] tabular-nums">0</div>
                <div className="mt-0.5 text-[11px] text-[#475569]">Unsafe Confirmations</div>
              </div>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-[#475569]">
              Paraphrased or ungrounded outputs are rejected automatically, every extracted fact links to its exact <span className="font-mono text-[11.5px] text-[#0F4C5C]">[start:end]</span> email span, and 4-role RBAC keeps humans in final control.
            </p>
          </article>
        </div>
      </div>

      {/* Moving Technical Implementations Ticker */}
      <div className="border-t border-outline bg-white py-3 overflow-hidden">
        <div className="mx-auto mb-1.5 flex max-w-[1320px] items-center gap-2 px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B] sm:px-6">
          <Cpu className="h-3.5 w-3.5 text-[#0F4C5C]" aria-hidden="true" />
          <span>Technical Implementation Stack</span>
        </div>
        <div className="ps-tech-marquee-wrap relative flex overflow-hidden">
          <div className="ps-tech-marquee flex shrink-0 items-center gap-3 pr-3">
            {[...TECH_ITEMS, ...TECH_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-outline bg-[#F8FAFC] px-3 py-1 font-mono text-[11px] font-medium text-[#1E293B]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C5C]" aria-hidden="true" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
