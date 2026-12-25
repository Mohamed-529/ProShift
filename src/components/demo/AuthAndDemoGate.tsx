"use client";

import { useState, type SyntheticEvent } from "react";
import { ArrowRight, Lock, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { ApiClientError } from "@/lib/api/client";
import type { PlatformRole } from "@/lib/api/types";

export function AuthAndDemoGate({
  authError,
  onEnterDemo,
  onSignIn,
}: {
  authError: string | null;
  onEnterDemo: (opts: { persona?: Exclude<PlatformRole, "ADMIN">; resetExisting?: boolean }) => Promise<void>;
  onSignIn: (email: string, password: string) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleDemo = async (resetExisting: boolean) => {
    setBusy(resetExisting ? "reset" : "demo");
    setLocalError(null);
    try {
      await onEnterDemo({ persona: "ANALYST", resetExisting });
    } catch (err) {
      setLocalError(err instanceof ApiClientError ? err.message : "Unable to start isolated demo session.");
    } finally {
      setBusy(null);
    }
  };

  const handleLogin = async (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy("login");
    setLocalError(null);
    try {
      await onSignIn(email, password);
    } catch (err) {
      setLocalError(err instanceof ApiClientError ? err.message : "Authentication failed.");
    } finally {
      setBusy(null);
    }
  };

  const errMsg = localError ?? authError;

  return (
    <div className="min-h-screen bg-canvas px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <header className="mb-8 flex items-center justify-between border-b border-outline pb-5">
          <div>
            <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-primary">
              ProofShift • Manufacturing Recovery Intelligence
            </p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-on-surface">
              Know what to verify. Know when to act.
            </h1>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-outline bg-surface px-2.5 py-1 font-mono text-[12px] text-surface-secondary">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Evidence-Governed</span>
          </span>
        </header>

        {errMsg && (
          <div
            role="alert"
            className="mb-6 rounded-[8px] border border-critical/30 bg-critical-container px-4 py-3 text-[13px] font-medium text-on-critical-container"
          >
            {errMsg}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          {/* Isolated Guided Demo */}
          <section className="rounded-[10px] border border-outline bg-surface p-6">
            <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-outline-strong bg-primary-container px-2 py-0.5 text-[12px] font-medium text-on-primary-container">
              Guided Synthetic Scenario
            </span>
            <h2 className="mt-3 text-[20px] font-semibold text-on-surface">
              Chennai Automotive Plant — ECU-BRK-884
            </h2>
            <p className="mt-2 text-[14px] leading-6 text-surface-secondary">
              Launch an isolated workspace with 5,000 units of inventory, an 18-hour decision cutoff,
              three supplier quotations, and controlled role handoff across Analyst, Quality Lead,
              Procurement Manager, and Auditor.
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDemo(false)}
                className="inline-flex items-center justify-center gap-2 rounded-[6px] bg-primary px-4 py-2.5 text-[14px] font-medium text-on-primary transition-colors duration-150 hover:bg-primary-hover disabled:opacity-50"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>{busy === "demo" ? "Preparing isolated workspace..." : "Enter Guided Demo"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDemo(true)}
                className="inline-flex items-center justify-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[14px] font-medium text-on-surface transition-colors duration-150 hover:bg-surface-raised disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{busy === "reset" ? "Resetting..." : "Start Clean Scenario"}</span>
              </button>
            </div>
            <p className="mt-4 text-[12px] text-surface-muted">
              Isolated per-session workspace (`ORG-DEMO-*`). Simulated procurement execution only.
            </p>
          </section>

          {/* Standard Password Auth */}
          <section className="rounded-[10px] border border-outline bg-surface p-6">
            <div className="flex items-center gap-2 text-surface-secondary">
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span className="text-[12px] font-medium uppercase tracking-wider">
                Workspace Sign-In
              </span>
            </div>
            <h2 className="mt-2 text-[18px] font-semibold text-on-surface">
              Authenticated Organization Access
            </h2>
            <form onSubmit={(e) => void handleLogin(e)} className="mt-4 space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-[12px] font-medium text-on-surface">
                  Work email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); }}
                  placeholder="name@company.example"
                  className="mt-1 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[14px] text-on-surface focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-[12px] font-medium text-on-surface">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); }}
                  className="mt-1 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[14px] text-on-surface focus:border-primary focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy !== null}
                className="w-full rounded-[6px] border border-outline-strong bg-surface-raised px-4 py-2 text-[14px] font-medium text-on-surface transition-colors duration-150 hover:bg-outline disabled:opacity-50"
              >
                {busy === "login" ? "Signing in..." : "Sign in"}
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
