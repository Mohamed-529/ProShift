"use client";

import Link from "next/link";
import { useState } from "react";
import { OverviewRunwaySection } from "@/components/home/OverviewRunwaySection";
import { ScrollytellingWalkthrough } from "@/components/home/ScrollytellingWalkthrough";
import { HowItWorksEditorialSection } from "@/components/home/HowItWorksEditorialSection";

export function ProofShiftHomepage({
  isAuthenticated = false,
  authError,
  onEnterDemo,
  onOpenWorkspace,
  onSignIn,
}: {
  isAuthenticated?: boolean;
  authError: string | null;
  onEnterDemo: () => Promise<void>;
  onOpenWorkspace?: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
}) {
  const [entering, setEntering] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const handleEnterDesk = async () => {
    if (entering) return;
    setEntering(true);
    setLocalErr(null);
    try {
      await onEnterDemo();
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : "Failed to enter guided demo.");
    } finally {
      setEntering(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6F3] text-on-surface">
      {/* Consistent Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-outline bg-[#F5F6F3]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1260px] items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005A4E]">
            <span className="flex h-7 w-7 items-center justify-center rounded-[5px] bg-[#005A4E] font-mono text-[12px] font-semibold text-white">
              PS
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[#11181C]">
              ProofShift
            </span>
          </Link>

          <nav aria-label="Homepage sections" className="hidden items-center gap-7 text-[13px] font-medium text-[#475569] md:flex">
            <a href="#overview" className="transition-colors duration-150 hover:text-[#11181C]">
              Overview
            </a>
            <a href="#workflow-walkthrough" className="transition-colors duration-150 hover:text-[#11181C]">
              Five stages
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
          onEnterDesk={() => void handleEnterDesk()}
          onSignIn={onSignIn}
        />

        {/* Middle — Strictly Preserved 5-Stage Scrollytelling Walkthrough */}
        <div className="mx-auto max-w-[1320px] px-4 py-12 sm:px-6">
          <ScrollytellingWalkthrough
            onEnterDesk={handleEnterDesk}
            entering={entering}
          />
        </div>

        {/* 02 — Static Full-Screen How It Works Editorial Composition */}
        <HowItWorksEditorialSection
          entering={entering}
          onEnterDesk={() => void handleEnterDesk()}
        />
      </main>
    </div>
  );
}
