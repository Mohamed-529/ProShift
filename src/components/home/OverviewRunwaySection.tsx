"use client";

import { useEffect, useState } from "react";

interface OverviewRunwaySectionProps {
  entering: boolean;
  authError: string | null;
  localErr: string | null;
  showSignIn: boolean;
  onCloseSignIn: () => void;
  onEnterDesk: () => void;
  onStartGuidedDemo?: () => void;
  onWarmReady?: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
}

/**
 * Deterministic Chennai ECU-BRK-884 runway coordinates on 0h..180h x 0..5000 units:
 * Plot area: x in [72, 1080] (width 1008 -> 5.6 px/hr), y in [48, 258] (height 210 -> 0.042 px/unit)
 *   t=0h:   5000.00 -> (72.0, 48.0)
 *   t=18h:  4250.00 -> (172.8, 79.5)   [Safe cutoff]
 *   t=100h:  833.33 -> (632.0, 223.0)  -> +2,334 -> 3167.33 (632.0, 125.0)
 *   t=120h: 2334.00 -> (744.0, 160.0)  [No-rescue stockout avoided]
 *   t=172h:  167.33 -> (1035.2, 251.0) -> +2,666 -> 2833.33 (1035.2, 139.0)
 *   t=180h: 2500.00 -> (1080.0, 153.0)
 */
const LINE_PATH =
  "M 72 48 L 172.8 79.5 L 632 223 L 632 125 L 744 160 L 1035.2 251 L 1035.2 139 L 1080 153";
const FILL_PATH = `${LINE_PATH} L 1080 258 L 72 258 Z`;

export function OverviewRunwaySection({
  entering,
  authError,
  localErr,
  showSignIn,
  onCloseSignIn,
  onEnterDesk,
  onStartGuidedDemo,
  onWarmReady,
  onSignIn,
}: OverviewRunwaySectionProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signInErr, setSignInErr] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => { setDrawn(true); });
    return () => { cancelAnimationFrame(id); };
  }, []);

  const displayErr = signInErr ?? localErr ?? authError;

  return (
    <section
      id="overview"
      aria-labelledby="overview-heading"
      className="relative flex scroll-mt-14 flex-col justify-center border-b border-outline bg-[#F5F6F3] py-6 md:min-h-[calc(100vh-57px)] lg:py-8"
      style={{
        backgroundImage:
          "linear-gradient(to right, rgba(15, 76, 92, 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(15, 76, 92, 0.045) 1px, transparent 1px)",
        backgroundSize: "32px 32px",
      }}
    >
      <div className="mx-auto flex w-full max-w-[1200px] flex-col justify-center gap-6 px-4 sm:px-6 lg:gap-8">
        {/* Centered Headline + CTAs */}
        <div className="mx-auto max-w-[760px] text-center">
          <h1
            id="overview-heading"
            className="text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] text-[#11181C] sm:text-[46px] lg:text-[52px]"
          >
            One supplier delay.
            <br />
            <span className="text-[#005A4E]">Keep production moving.</span>
          </h1>

          <p className="mx-auto mt-3 max-w-[540px] text-[15px] leading-relaxed text-[#475569]">
            See when your factory stops, what to ask suppliers first, and how few parts to air-ship to save ₹23,66,600.
          </p>

          {displayErr && (
            <div
              role="alert"
              className="mx-auto mt-3 max-w-[520px] rounded-[6px] border border-critical/40 bg-critical-container px-3 py-2 text-[13px] text-critical"
            >
              {displayErr}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={entering}
              onMouseEnter={() => { onWarmReady?.(); }}
              onFocus={() => { onWarmReady?.(); }}
              onClick={onEnterDesk}
              className="inline-flex items-center gap-2 rounded-[6px] bg-[#005A4E] px-5 py-2.5 text-[14px] font-medium text-white shadow-xs transition-all duration-200 hover:bg-[#00463D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>{entering ? "Loading Chennai Plant Rescue..." : "Try Chennai Plant Rescue (₹23.66L Saved)"}</span>
              <span aria-hidden="true">↗</span>
            </button>

            {onStartGuidedDemo && (
              <button
                type="button"
                disabled={entering}
                onMouseEnter={() => { onWarmReady?.(); }}
                onFocus={() => { onWarmReady?.(); }}
                onClick={onStartGuidedDemo}
                className="inline-flex items-center gap-2 rounded-[6px] border border-[#005A4E]/40 bg-[#ECFDF5] px-4 py-2.5 text-[14px] font-medium text-[#005A4E] transition-colors duration-200 hover:bg-[#D1FAE5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>Start guided demo</span>
              </button>
            )}

            <a
              href="#workflow-walkthrough"
              className="inline-flex items-center gap-2 rounded-[6px] border border-[#CBD5E1] bg-white px-5 py-2.5 text-[14px] font-medium text-[#11181C] transition-colors duration-200 hover:border-[#94A3B8] hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E]"
            >
              <span>Explore impact</span>
              <span aria-hidden="true">↓</span>
            </a>
          </div>
          <p className="mt-2.5 text-[12px] font-medium text-[#64748B]">
            One click. No sign-up required.
          </p>

          {showSignIn && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSignInErr(null);
                setSigningIn(true);
                void onSignIn(email, password)
                  .catch((err: unknown) => {
                    setSignInErr(err instanceof Error ? err.message : "Sign-in failed.");
                  })
                  .finally(() => { setSigningIn(false); });
              }}
              className="mx-auto mt-4 max-w-[540px] rounded-[8px] border border-outline bg-white p-3.5 text-left shadow-sm"
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); }}
                  placeholder="manager@org.proofshift.local"
                  aria-label="Workspace email"
                  className="rounded-[6px] border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-[#005A4E] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); }}
                  placeholder="Password"
                  aria-label="Workspace password"
                  className="rounded-[6px] border border-outline px-3 py-1.5 text-[13px] text-on-surface focus:border-[#005A4E] focus:outline-none"
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={signingIn}
                  className="rounded-[6px] bg-[#005A4E] px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors duration-150 hover:bg-[#00463D] disabled:opacity-60"
                >
                  {signingIn ? "Signing in..." : "Sign in to Workspace"}
                </button>
                <button
                  type="button"
                  onClick={onCloseSignIn}
                  className="rounded-[6px] px-2.5 py-1 text-[12px] font-medium text-surface-secondary hover:text-on-surface"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Deterministic Inventory Runway Chart */}
        <div className="mx-auto mt-4 w-full max-w-[1120px]">
          <svg
            viewBox="0 0 1120 292"
            role="img"
            aria-label="Chennai ECU-BRK-884 inventory runway chart showing 5,000 initial units, 18h safe cutoff, 100h bridge arrival of +2,334 units, 120h stockout avoided, and 172h standard delivery of +2,666 units"
            className="h-auto w-full overflow-visible select-none"
          >
            <defs>
              <linearGradient id="overview-mint-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#005A4E" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#005A4E" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            <line x1="72" y1="48" x2="1080" y2="48" stroke="#CBD5E1" strokeOpacity="0.55" strokeWidth="1" />
            <line x1="72" y1="153" x2="1080" y2="153" stroke="#CBD5E1" strokeOpacity="0.55" strokeWidth="1" />
            <line x1="72" y1="258" x2="1080" y2="258" stroke="#94A3B8" strokeWidth="1" />
            <line x1="72" y1="48" x2="72" y2="258" stroke="#CBD5E1" strokeWidth="1" />

            {/* Y-axis labels */}
            <text x="60" y="52" textAnchor="end" className="fill-[#475569] font-mono text-[11px]">
              5,000
            </text>
            <text x="60" y="157" textAnchor="end" className="fill-[#475569] font-mono text-[11px]">
              2,500
            </text>
            <text x="60" y="262" textAnchor="end" className="fill-[#475569] font-mono text-[11px]">
              0 units
            </text>

            {/* Mint area fill */}
            <path
              d={FILL_PATH}
              fill="url(#overview-mint-fill)"
              style={{
                opacity: drawn ? 1 : 0.9,
                transition: "opacity 450ms ease-out",
              }}
            />

            {/* 18h Safe cutoff dashed line */}
            <line x1="172.8" y1="44" x2="172.8" y2="258" stroke="#D95D39" strokeWidth="1.5" strokeDasharray="4 4" />
            <text x="182" y="56" className="fill-[#D95D39] font-sans text-[12px] font-semibold">
              18h Safe cutoff
            </text>

            {/* 120h No-rescue stockout avoided dashed line */}
            <line x1="744" y1="160" x2="744" y2="258" stroke="#B91C1C" strokeWidth="1.5" strokeDasharray="4 4" />
            <text x="734" y="236" textAnchor="end" className="fill-[#B91C1C] font-sans text-[12px] font-semibold">
              120h Stockout avoided
            </text>

            {/* Main Petrol Inventory Curve */}
            <path
              d={LINE_PATH}
              fill="none"
              stroke="#005A4E"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              pathLength={1000}
              strokeDasharray="1000"
              strokeDashoffset={drawn ? 0 : 0}
              className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700 motion-safe:ease-out"
            />

            {/* 100h Bridge arrival marker + label */}
            <circle cx="632" cy="125" r="5.5" fill="#15803D" stroke="#FFFFFF" strokeWidth="1.5" />
            <text x="632" y="92" textAnchor="middle" className="fill-[#005A4E] font-sans text-[12px] font-semibold">
              100h Bridge arrival
            </text>
            <text x="632" y="108" textAnchor="middle" className="fill-[#005A4E] font-mono text-[11px] font-medium">
              +2,334 units
            </text>

            {/* 172h Standard delivery marker + label */}
            <circle cx="1035.2" cy="139" r="5.5" fill="#15803D" stroke="#FFFFFF" strokeWidth="1.5" />
            <text x="1030" y="106" textAnchor="end" className="fill-[#005A4E] font-sans text-[12px] font-semibold">
              172h Standard delivery
            </text>
            <text x="1030" y="122" textAnchor="end" className="fill-[#005A4E] font-mono text-[11px] font-medium">
              +2,666 units
            </text>

            {/* X-axis ticks */}
            <text x="72" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              0h
            </text>
            <text x="172.8" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              18h
            </text>
            <text x="632" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              100h
            </text>
            <text x="744" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              120h
            </text>
            <text x="1035.2" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              172h
            </text>
            <text x="1080" y="278" textAnchor="middle" className="fill-[#475569] font-mono text-[11px]">
              180h
            </text>
          </svg>

          {/* Bottom deterministic metrics strip */}
          <div className="mt-2 border-t border-[#CBD5E1] pt-3 text-center font-mono text-[12px] text-[#11181C] sm:text-[13px]">
            <span className="font-semibold">₹23,66,600 projected savings</span>
            <span className="mx-3 text-[#94A3B8]">/</span>
            <span>0h downtime</span>
            <span className="mx-3 text-[#94A3B8]">/</span>
            <span>2,334 bridge units</span>
            <span className="mx-3 text-[#94A3B8]">/</span>
            <span>2,666 standard units</span>
          </div>
        </div>
      </div>
    </section>
  );
}
