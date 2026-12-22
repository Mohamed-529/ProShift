"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, RotateCcw, X } from "lucide-react";

type BarPhase = "idle" | "pending" | "success" | "error";

interface ActiveOp {
  id: string;
  label: string;
  startedAt: number;
}

interface ErrorState {
  id: string;
  message: string;
  onRetry?: (() => void) | undefined;
}

interface OperationProgressContextValue {
  phase: BarPhase;
  activeLabels: string[];
  hasPending: boolean;
  startOperation: (id: string, label: string) => void;
  finishOperation: (id: string) => void;
  failOperation: (id: string, message: string, onRetry?: () => void) => void;
  cancelOperation: (id: string) => void;
  runOperation: <T>(
    key: string,
    label: string,
    fn: () => Promise<T>,
    onRetry?: () => void
  ) => Promise<T>;
  clearError: () => void;
}

const OperationProgressContext = createContext<OperationProgressContextValue | null>(null);

export function useOperationProgress(): OperationProgressContextValue {
  const ctx = useContext(OperationProgressContext);
  if (!ctx) {
    throw new Error("useOperationProgress must be used inside OperationProgressProvider.");
  }
  return ctx;
}

export function OperationProgressProvider({ children }: { children: ReactNode }) {
  const opsRef = useRef<Map<string, ActiveOp>>(new Map());
  const latestKeySeqRef = useRef<Map<string, string>>(new Map());
  const fadeTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<BarPhase>("idle");
  const [activeLabels, setActiveLabels] = useState<string[]>([]);
  const [errorState, setErrorState] = useState<ErrorState | null>(null);

  const syncLabels = useCallback(() => {
    setActiveLabels(Array.from(opsRef.current.values()).map((o) => o.label));
  }, []);

  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => { clearFadeTimer(); }, [clearFadeTimer]);

  const startOperation = useCallback(
    (id: string, label: string) => {
      clearFadeTimer();
      setErrorState(null);
      opsRef.current.set(id, { id, label, startedAt: performance.now() });
      syncLabels();
      setPhase("pending");
    },
    [clearFadeTimer, syncLabels]
  );

  const finishOperation = useCallback(
    (id: string) => {
      if (!opsRef.current.has(id)) return;
      opsRef.current.delete(id);
      syncLabels();
      if (opsRef.current.size === 0) {
        setPhase((prev) => (prev === "error" ? "error" : "success"));
        clearFadeTimer();
        fadeTimerRef.current = window.setTimeout(() => {
          if (opsRef.current.size === 0) {
            setPhase("idle");
          }
        }, 420);
      }
    },
    [clearFadeTimer, syncLabels]
  );

  const failOperation = useCallback(
    (id: string, message: string, onRetry?: () => void) => {
      if (!opsRef.current.has(id)) return;
      opsRef.current.delete(id);
      syncLabels();
      clearFadeTimer();
      setErrorState({ id, message, onRetry });
      setPhase("error");
    },
    [clearFadeTimer, syncLabels]
  );

  const cancelOperation = useCallback(
    (id: string) => {
      if (!opsRef.current.has(id)) return;
      opsRef.current.delete(id);
      syncLabels();
      if (opsRef.current.size === 0) {
        setPhase("idle");
      }
    },
    [syncLabels]
  );

  const runOperation = useCallback(
    async <T,>(
      key: string,
      label: string,
      fn: () => Promise<T>,
      onRetry?: () => void
    ): Promise<T> => {
      const prevId = latestKeySeqRef.current.get(key);
      if (prevId) {
        opsRef.current.delete(prevId);
      }
      const id = `${key}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
      latestKeySeqRef.current.set(key, id);
      startOperation(id, label);
      try {
        const res = await fn();
        if (latestKeySeqRef.current.get(key) === id) {
          finishOperation(id);
        } else {
          opsRef.current.delete(id);
        }
        return res;
      } catch (err) {
        if (latestKeySeqRef.current.get(key) === id) {
          const msg = err instanceof Error ? err.message : "Operation failed.";
          failOperation(id, msg, onRetry);
        } else {
          opsRef.current.delete(id);
        }
        throw err;
      }
    },
    [failOperation, finishOperation, startOperation]
  );

  const clearError = useCallback(() => {
    setErrorState(null);
    setPhase(opsRef.current.size > 0 ? "pending" : "idle");
  }, []);

  const value = useMemo<OperationProgressContextValue>(
    () => ({
      phase,
      activeLabels,
      hasPending: phase === "pending",
      startOperation,
      finishOperation,
      failOperation,
      cancelOperation,
      runOperation,
      clearError,
    }),
    [
      phase,
      activeLabels,
      startOperation,
      finishOperation,
      failOperation,
      cancelOperation,
      runOperation,
      clearError,
    ]
  );

  return (
    <OperationProgressContext.Provider value={value}>
      {/* Global Fixed 3px Top-Edge Telemetry Line (Reference 02) */}
      <div
        role="progressbar"
        aria-label="Workspace operation progress"
        aria-busy={phase === "pending"}
        data-phase={phase}
        className={`pointer-events-none fixed left-0 right-0 top-0 z-50 h-[3px] transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          phase === "idle" ? "opacity-0" : "opacity-100 bg-[#E2E8F0]"
        }`}
      >
        {phase === "pending" && (
          <div className="ps-telemetry-indeterminate h-full w-full" />
        )}
        {phase === "success" && (
          <div className="h-full w-full bg-[#15803D] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]" />
        )}
        {phase === "error" && (
          <div className="h-full w-full bg-[#B91C1C]" />
        )}
      </div>

      {/* Actionable Crimson Failure Strip */}
      {phase === "error" && errorState && (
        <div
          role="alert"
          className="fixed left-1/2 top-2 z-50 flex max-w-[min(640px,calc(100%-24px))] -translate-x-1/2 items-center gap-3 rounded-[8px] border border-[#B91C1C]/40 bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C] shadow-[0_8px_24px_rgba(185,28,28,0.14)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium">{errorState.message}</span>
          {errorState.onRetry && (
            <button
              type="button"
              onClick={() => {
                const retry = errorState.onRetry;
                clearError();
                retry?.();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-[#B91C1C]/40 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss progress error"
            className="rounded p-0.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {children}
    </OperationProgressContext.Provider>
  );
}
