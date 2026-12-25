"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import { OverviewRunwaySection } from "@/components/home/OverviewRunwaySection";
import { ScrollytellingWalkthrough } from "@/components/home/ScrollytellingWalkthrough";
import { HowItWorksEditorialSection } from "@/components/home/HowItWorksEditorialSection";
import { ImpactAndTrustBand } from "@/components/home/ImpactAndTrustBand";
import { ProofShiftLogo } from "@/components/ui/ProofShiftLogo";
import { TelemetryBootOverlay } from "@/components/ui/TelemetryBootOverlay";

let readinessPrewarmStarted = false;

function triggerSingleReadinessPrewarm(): void {
  if (readinessPrewarmStarted) return;
  readinessPrewarmStarted = true;
  void api.getReady().catch(() => {
    // Graceful non-blocking readiness pre-warm
  });
}

export function ProofShiftHomepage({
  isAuthenticated = false,
  authError,
  onEnterDemo,
  onStartGuidedDemo,
  onOpenWorkspace,
  onSignIn,
}: {
  isAuthenticated?: boolean;
  authError: string | null;
  onEnterDemo: () => Promise<void>;
  onStartGuidedDemo?: () => Promise<void>;
  onOpenWorkspace?: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
}) {
  const [entering, setEntering] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(() => { triggerSingleReadinessPrewarm(); }, { timeout: 1500 });
      return () => { window.cancelIdleCallback(idleId); };
    }
    const timer = setTimeout(() => { triggerSingleReadinessPrewarm(); }, 450);
    return () => { clearTimeout(timer); };
  }, []);

  const handleWarmReady = useCallback(() => {
    triggerSingleReadinessPrewarm();
  }, []);

  const handleEnterDesk = async (guided = false) => {
    if (entering) return;
    setEntering(true);
    setLocalErr(null);
    try {
      if (guided && onStartGuidedDemo) {
        await onStartGuidedDemo();
      } else {
        await onEnterDemo();
      }
      // Keep TelemetryBootOverlay mounted until Next.js finishes navigating
      // to /cases/CASE-ECU-BRK-884 so the homepage never flashes back in between.
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : "Failed to enter guided demo.");
      setEntering(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6F3] text-on-surface">
      {/* Consistent Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-outline bg-[#F5F6F3]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1260px] items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" aria-label="ProofShift Home" className="flex items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E]">
            <ProofShiftLogo size={36} showWordmark />
          </Link>

          <nav aria-label="Homepage sections" className="hidden items-center gap-7 text-[13px] font-medium text-[#475569] md:flex">
            <a href="#overview" className="transition-colors duration-150 hover:text-[#11181C]">
              Overview
            </a>
            <a href="#workflow-walkthrough" className="transition-colors duration-150 hover:text-[#11181C]">
              Impact
            </a>
            <a href="#impact-trust" className="transition-colors duration-150 hover:text-[#11181C]">
              Proof &amp; AI
            </a>
            <a href="#how-it-works" className="transition-colors duration-150 hover:text-[#11181C]">
              How it works
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  if (onOpenWorkspace) onOpenWorkspace();
                  else void handleEnterDesk();
                }}
                disabled={entering}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#11181C] transition-colors duration-150 hover:border-[#94A3B8] hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E] disabled:opacity-50"
              >
                <span>Open workspace</span>
                <span aria-hidden="true">↗</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setShowSignIn((s) => !s);
                  if (typeof window !== "undefined") {
                    document.getElementById("overview")?.scrollIntoView({ behavior: "smooth" });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium text-[#11181C] transition-colors duration-150 hover:text-[#005A4E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E]"
              >
                <span>Sign in</span>
                <span aria-hidden="true">↗</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* 01 — Static Full-Screen Overview Composition */}
        <OverviewRunwaySection
          entering={entering}
          authError={authError}
          localErr={localErr}
          showSignIn={showSignIn}
          onCloseSignIn={() => { setShowSignIn(false); }}
          onWarmReady={handleWarmReady}
          onEnterDesk={() => void handleEnterDesk(false)}
          onStartGuidedDemo={() => void handleEnterDesk(true)}
          onSignIn={onSignIn}
        />

        {/* Middle — 5-Stage Impact Walkthrough */}
        <div className="mx-auto max-w-[1320px] px-4 py-12 sm:px-6">
          <ScrollytellingWalkthrough
            onEnterDesk={handleEnterDesk}
            entering={entering}
          />
        </div>

        {/* Original Data, AI Response & Moving Tech Stack */}
        <ImpactAndTrustBand />

        {/* 02 — Static Full-Screen How It Works Editorial Composition */}
        <HowItWorksEditorialSection
          entering={entering}
          onEnterDesk={() => void handleEnterDesk()}
        />
      </main>

      <footer className="border-t border-outline bg-[#F5F6F3] px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-[1260px] flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <ProofShiftLogo size={26} showWordmark />
            <span className="text-[12px] text-[#64748B]">
              © 2026 ProofShift · Simulation only — no real POs or supplier emails sent.
            </span>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-4 text-[12px] font-medium text-[#475569]">
            <a href="#overview" className="hover:text-[#0F4C5C]">Overview</a>
            <a href="#workflow-walkthrough" className="hover:text-[#0F4C5C]">Impact</a>
            <a href="#impact-trust" className="hover:text-[#0F4C5C]">Proof &amp; AI</a>
            <a href="#how-it-works" className="hover:text-[#0F4C5C]">How it works</a>
          </nav>
        </div>
      </footer>

      {entering && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#F5F6F3]/90 p-6 backdrop-blur-sm"
          aria-live="polite"
        >
          <div className="w-full max-w-[540px]">
            <TelemetryBootOverlay caption="INITIALIZING RECOVERY DESK" />
          </div>
        </div>
      )}
    </div>
  );
}
