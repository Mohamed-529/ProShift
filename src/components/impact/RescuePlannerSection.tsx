"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Award,
  FileCheck2,
  FlaskConical,
  ShieldCheck,
} from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError } from "@/lib/api/client";
import type { SerializedRescuePlan, StoredRecoveryPack } from "@/lib/api/types";
import { formatInr, formatNumberIn } from "@/lib/format";
import propertyProof from "@/lib/property-proof.json";
import benchmarkProof from "@/lib/benchmark-proof.json";
import { PortToPlantCorridorMap } from "@/components/home/PortToPlantCorridorMap";
import { useOperationProgress } from "@/components/ui/OperationProgressProvider";
import { Drawer } from "@/components/ui/Drawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

const DecisionFragilityDrawer = dynamic(
  () => import("@/components/impact/DecisionFragilityDrawer").then((m) => m.DecisionFragilityDrawer),
  { ssr: false }
);
const MonteCarloPanel = dynamic(
  () => import("@/components/impact/MonteCarloPanel").then((m) => m.MonteCarloPanel),
  { ssr: false }
);
const DeliveryRiskAdvisoryPanel = dynamic(
  () => import("@/components/impact/DeliveryRiskAdvisoryPanel").then((m) => m.DeliveryRiskAdvisoryPanel),
  { ssr: false }
);

const SLIDER_MILESTONES = [0, 2000, 2167, 2334, 2400, 5000] as const;
const DOWNTIME_PRESETS = [
  { label: "₹50,000/hr (Default)", rate: 50_000 },
  { label: "₹1,65,000/hr (OEM)", rate: 165_000 },
  { label: "₹5,00,000/hr (Severe)", rate: 500_000 },
] as const;
type PpapGovernanceStatus =
  | "APPROVED"
  | "PENDING"
  | "UNKNOWN"
  | "EXPIRED"
  | "CONTRADICTED"
  | "AUTHORIZED_DEVIATION";
const rescuePlanCache = new Map<string, SerializedRescuePlan>();
const recoveryPacksCache = new Map<string, StoredRecoveryPack[]>();

export function RescuePlannerSection({
  data,
  permissions,
  selectedSupId,
  simElapsedHours = 0,
  onReload,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
  selectedSupId: string;
  simElapsedHours?: number;
  onReload?: () => Promise<void>;
}) {
  const { caseDoc, suppliers } = data;
  const router = useRouter();
  const { runOperation } = useOperationProgress();
  const orderQty = caseDoc.inventory.requiredQuantityUnits;

  const [plan, setPlan] = useState<SerializedRescuePlan | null>(
    data.initialRescuePlan && data.initialRescuePlan.supplierId === selectedSupId
      ? data.initialRescuePlan
      : null
  );
  const [sliderQty, setSliderQty] = useState<number>(
    data.initialRescuePlan?.minimumSafeBridgeUnits ?? 2334
  );
  const [loading, setLoading] = useState(false);
  const [engDrawerOpen, setEngDrawerOpen] = useState(false);
  const [simDowntimeRate, setSimDowntimeRate] = useState<number>(
    caseDoc.inventory.downtimeCostPerHour || 50_000
  );
  const [customRateInput, setCustomRateInput] = useState<string>(
    String(caseDoc.inventory.downtimeCostPerHour || 50_000)
  );
  const [existingPacks, setExistingPacks] = useState<StoredRecoveryPack[]>(
    recoveryPacksCache.get(`${caseDoc.caseId}:v${caseDoc.version}`) ?? data.initialRecoveryPacks
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const debounceRef = useRef<number | null>(null);
  const requestSeqRef = useRef<number>(0);
  const lastInitKeyRef = useRef<string>("");

  const fetchPlan = async (overrideQty?: number) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const res = await runOperation(
        `rescue-plan:${caseDoc.caseId}`,
        "Recomputing split",
        () =>
          api.getRescuePlan(caseDoc.caseId, {
            supplierId: selectedSupId,
            elapsedHours: simElapsedHours,
            ...(overrideQty !== undefined ? { overrideExpediteQty: overrideQty } : {}),
          })
      );
      if (seq !== requestSeqRef.current) return;
      const cacheKey = `${caseDoc.caseId}:v${caseDoc.version}:${selectedSupId}:${simElapsedHours}:${overrideQty ?? "default"}`;
      rescuePlanCache.set(cacheKey, res);
      setPlan(res);
      const initKey = `${caseDoc.caseId}:${selectedSupId}`;
      if (overrideQty === undefined && lastInitKeyRef.current !== initKey) {
        lastInitKeyRef.current = initKey;
        setSliderQty(res.minimumSafeBridgeUnits);
      }
    } catch {
      // error surfaced via OperationProgressProvider
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const cacheKey = `${caseDoc.caseId}:v${caseDoc.version}:${selectedSupId}:${simElapsedHours}:default`;
    const cached = rescuePlanCache.get(cacheKey);
    const preloaded = cached ?? data.initialRescuePlan;
    const initKey = `${caseDoc.caseId}:${selectedSupId}`;
    if (
      preloaded &&
      preloaded.supplierId === selectedSupId &&
      (cached !== undefined || Math.abs(data.initialRescuePlanElapsedHours - simElapsedHours) < 0.001)
    ) {
      const isFirst = lastInitKeyRef.current !== initKey;
      if (isFirst || cached !== undefined) {
        lastInitKeyRef.current = initKey;
        setPlan(preloaded);
        if (isFirst) {
          setSliderQty(preloaded.minimumSafeBridgeUnits);
        }
      }
      return;
    }
    void fetchPlan(lastInitKeyRef.current === initKey ? sliderQty : undefined);
  }, [caseDoc.caseId, caseDoc.version, selectedSupId, simElapsedHours, data.initialRescuePlan, data.initialRescuePlanElapsedHours]);

  useEffect(() => {
    const packKey = `${caseDoc.caseId}:v${caseDoc.version}`;
    const cached = recoveryPacksCache.get(packKey);
    if (cached) {
      setExistingPacks(cached);
      return;
    }
    api
      .listRecoveryPacks(caseDoc.caseId)
      .then((res) => {
        recoveryPacksCache.set(packKey, res.items);
        setExistingPacks(res.items);
      })
      .catch(() => undefined);
  }, [caseDoc.caseId, caseDoc.version]);

  const handleQtyChange = (nextQty: number) => {
    lastInitKeyRef.current = `${caseDoc.caseId}:${selectedSupId}`;
    const bounded = Math.max(0, Math.min(orderQty, Number.isFinite(nextQty) ? Math.round(nextQty) : 0));
    setSliderQty(bounded);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      void fetchPlan(bounded);
    }, 180);
  };

  const activeSnap = data.snapshots.find((s) => s.status === "ACTIVE") ?? null;
  const isApproved = caseDoc.state === "APPROVED" || caseDoc.state === "EXECUTED";
  const isCustomQty = plan !== null && sliderQty !== plan.minimumSafeBridgeUnits;
  const selectedStrategy =
    sliderQty === 0
      ? "ACCEPT_DELAY"
      : sliderQty === orderQty
        ? "EXPEDITE_ALL"
        : isCustomQty
          ? "CUSTOM_QUANTITY"
          : "MINIMUM_SAFE_BRIDGE";

  const matchesApprovedQty =
    activeSnap?.approvedExpediteUnits !== undefined
      ? sliderQty === activeSnap.approvedExpediteUnits
      : !isCustomQty;

  const matchingValidPack = useMemo(() => {
    if (!isApproved || !activeSnap || !matchesApprovedQty) return null;
    return (
      existingPacks.find(
        (pk) =>
          !pk.pack.isSimulationOnly &&
          pk.pack.snapshotId === activeSnap.snapshotId &&
          pk.pack.supplierId === selectedSupId
      ) ?? null
    );
  }, [isApproved, activeSnap, matchesApprovedQty, existingPacks, selectedSupId]);

  const handleApproveSelectedPlan = async () => {
    if (!plan) return;
    setLoading(true);
    setToast(null);
    try {
      await runOperation("approve-rescue-plan", "Persisting human approval", async () => {
        await api.approveCase(caseDoc.caseId, {
          supplierId: selectedSupId,
          expectedVersion: caseDoc.version,
          reason: `Approved ${selectedStrategy} (${formatNumberIn(sliderQty)} expedited units) via Rescue Planner`,
          elapsedHours: simElapsedHours,
          approvedStrategy: selectedStrategy,
          approvedExpediteUnits: sliderQty,
        });
        if (onReload) await onReload();
      });
      setToast({
        tone: "success",
        text: `Approved ${formatNumberIn(sliderQty)} expedited units (${selectedStrategy}). Snapshot persisted.`,
      });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to approve selected plan.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePack = async () => {
    if (matchingValidPack) {
      router.push(
        `/cases/${encodeURIComponent(caseDoc.caseId)}/recovery-pack?receiptId=${encodeURIComponent(matchingValidPack.receiptId)}`
      );
      return;
    }
    setLoading(true);
    setToast(null);
    try {
      const isSim = !isApproved || !matchesApprovedQty;
      const created = await runOperation(
        "generate-recovery-pack",
        "Generating receipt",
        () =>
          api.generateRecoveryPack(caseDoc.caseId, {
            supplierId: selectedSupId,
            strategy: selectedStrategy,
            ...(isSim ? { customExpediteQty: sliderQty } : {}),
            elapsedHours: simElapsedHours,
            isSimulationOnly: isSim,
          })
      );
      router.push(
        `/cases/${encodeURIComponent(caseDoc.caseId)}/recovery-pack?receiptId=${encodeURIComponent(created.receiptId)}`
      );
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to generate recovery pack.",
      });
    } finally {
      setLoading(false);
    }
  };

  const customStrat = plan?.strategies.find((s) => s.strategy === "CUSTOM_QUANTITY");
  const visibleCards = plan?.strategies.filter((s) => s.strategy !== "CUSTOM_QUANTITY") ?? [];
  const selectedSupplier = suppliers.find((s) => s.id === selectedSupId);
  const coverageHours = Number(plan?.coverageHours ?? 120);
  const emergencyArrivalHours = 100;
  const supplierLeadHours = selectedSupplier?.deliveryHours ?? 168;
  const approvalDurHours = caseDoc.inventory.approvalDurationHours;
  const immediateArrivalHours = Math.round(supplierLeadHours + simElapsedHours);
  const revisedRecoveryArrivalHours = Math.round(supplierLeadHours + simElapsedHours + approvalDurHours);
  const maxTimelineHours = Math.max(revisedRecoveryArrivalHours, coverageHours, 180);

  // IMP-1: Contextual quality / PPAP governance status derived from supplier evidence
  const supplierEvidence = data.evidence.filter((e) => e.supplierId === selectedSupId);
  const certEvidence = supplierEvidence.find((e) => e.field === "qualityCert");
  const ppapStatus: PpapGovernanceStatus = !certEvidence
    ? selectedSupplier?.qualityCertStatus === "VERIFIED"
      ? "APPROVED"
      : selectedSupplier?.qualityCertStatus === "EXPIRED"
        ? "EXPIRED"
        : "UNKNOWN"
    : certEvidence.status === "CONFLICT"
      ? "CONTRADICTED"
      : certEvidence.status === "EXPIRED"
        ? "EXPIRED"
        : certEvidence.status === "UNVERIFIED"
          ? "PENDING"
          : certEvidence.value === "AUTHORIZED_DEVIATION"
            ? "AUTHORIZED_DEVIATION"
            : certEvidence.value === true
              ? "APPROVED"
              : "UNKNOWN";

  // Simulation-only hourly downtime recomputation (never mutates stored case records)
  const baseDowntimeRate = caseDoc.inventory.downtimeCostPerHour || 50_000;
  const simDelayHours = Math.max(0, revisedRecoveryArrivalHours - coverageHours);
  const simDelayDowntimeLoss = Math.round(simDelayHours * simDowntimeRate);
  const simResidualDowntimeHours = Number(customStrat?.residualDowntimeHours ?? 0);
  const simBridgeDowntimeLoss = Math.round(simResidualDowntimeHours * simDowntimeRate);
  const simDelayTotal = Number(plan?.strategies.find((s) => s.strategy === "ACCEPT_DELAY")?.baseProcurementCost ?? 3_250_000) + simDelayDowntimeLoss;
  const simBridgeTotal = Number(customStrat?.baseProcurementCost ?? 3_250_000) + Number(customStrat?.freightPremiumCost ?? 0) + simBridgeDowntimeLoss;
  const simSavingsVsDelay = simDelayTotal - simBridgeTotal;
  const simBreakEvenPerUnit = sliderQty > 0 ? Math.floor(((simDelayTotal - Number(customStrat?.baseProcurementCost ?? 3_250_000)) / sliderQty) * 100) / 100 : 0;

  return (
    <section className="rounded-[10px] border border-outline bg-surface p-5 sm:p-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      {/* Section Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-outline pb-4 lg:flex-row lg:items-center">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
            PILLAR 4 • RESCUE PLANNER &amp; BRIDGE SIZING
          </p>
          <h2 className="mt-1 text-[22px] font-semibold text-on-surface">
            You may not need all {formatNumberIn(orderQty)} units immediately.
          </h2>
          <p className="mt-1 text-[13px] text-surface-secondary">
            {plan?.statusReason ?? "Computing Decimal.js split-delivery bridge..."}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            <span
              title="₹50,000/hr illustrative catch-up rate; India OEM debit notes range ₹1–5L/hr (Terra Insight); global large-OEM average $2.3M/hr (Siemens 2024)."
              className="rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-surface-secondary"
            >
              Downtime benchmark: {formatInr(baseDowntimeRate)}/hr (illustrative default)
            </span>
            <span
              className={`rounded border px-2 py-0.5 font-mono font-semibold ${
                ppapStatus === "APPROVED"
                  ? "border-[#15803D]/40 bg-[#ECFDF5] text-[#15803D]"
                  : ppapStatus === "AUTHORIZED_DEVIATION"
                    ? "border-[#D95D39]/40 bg-[#FFF1E6] text-[#C14D17]"
                    : "border-[#B91C1C]/40 bg-[#FEF2F2] text-[#B91C1C]"
              }`}
            >
              PPAP / Quality: {ppapStatus}
            </span>
          </div>
          {/* Simulation-only hourly downtime presets */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-[10px] uppercase text-surface-muted">
              Sim Downtime Rate:
            </span>
            {DOWNTIME_PRESETS.map((p) => (
              <button
                key={p.rate}
                type="button"
                onClick={() => {
                  setSimDowntimeRate(p.rate);
                  setCustomRateInput(String(p.rate));
                }}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                  simDowntimeRate === p.rate
                    ? "border-primary bg-primary-container font-semibold text-primary"
                    : "border-outline bg-surface text-surface-secondary hover:bg-surface-raised"
                }`}
              >
                {p.label}
              </button>
            ))}
            <input
              type="number"
              min={1}
              step={1000}
              aria-label="Custom simulation downtime rate INR per hour"
              value={customRateInput}
              onChange={(e) => {
                setCustomRateInput(e.target.value);
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed) && parsed > 0) {
                  setSimDowntimeRate(parsed);
                }
              }}
              className="w-24 rounded border border-outline bg-surface px-2 py-0.5 font-mono text-[10px] text-on-surface"
            />
            {simDowntimeRate !== baseDowntimeRate && (
              <span className="font-mono text-[10px] font-semibold text-primary">
                Sim Delay: {formatInr(simDelayTotal)} · Sim Savings: {formatInr(simSavingsVsDelay)} · Ceiling: {formatInr(simBreakEvenPerUnit)}/u
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="rounded-[8px] border border-outline-strong bg-primary-container px-4 py-2 text-right">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-on-primary-container">
              Minimum Safe Bridge
            </div>
            <div className="font-mono text-[22px] font-semibold text-primary tabular-nums whitespace-nowrap">
              {plan ? `${formatNumberIn(plan.minimumSafeBridgeUnits)} units` : "—"}
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setEngDrawerOpen(true); }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
          >
            <FlaskConical className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Engineering Evidence</span>
          </button>
        </div>
      </div>

      {/* 40/60 Split Desktop Layout (Reference 01) */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 40% (5/12): 01 Supply Chain Telemetry Map */}
        <div className="lg:col-span-5">
          <div className="flex h-full flex-col rounded-[10px] border border-outline bg-canvas p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-on-surface">
                01 • Supply Chain Telemetry Map
              </span>
              <span className="rounded border border-outline bg-surface px-1.5 py-0.5 font-mono text-[9px] font-semibold text-surface-muted">
                ILLUSTRATIVE GEOGRAPHY
              </span>
            </div>
            <div className="min-h-[340px] flex-1">
              <PortToPlantCorridorMap
                showControls={false}
                compactFooter={false}
                caseTelemetry={{
                  supplierId: selectedSupId,
                  emergencyUnits: sliderQty,
                  standardUnits: Math.max(0, orderQty - sliderQty),
                  coverageHours,
                  emergencyArrivalHours,
                  revisedArrivalHours: revisedRecoveryArrivalHours,
                  isDisrupted: supplierLeadHours > 96,
                }}
              />
            </div>
          </div>
        </div>

        {/* Right 60% (7/12): Top Timeline + Middle Rescue Split Controls */}
        <div className={`space-y-4 transition-opacity duration-150 lg:col-span-7 ${loading ? "opacity-70" : "opacity-100"}`}>
          {/* 02 Incoming Supplier Analysis & Scaled Runway Timeline */}
          <div className="rounded-[10px] border border-outline bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[12px] font-semibold text-on-surface">
                02 • Incoming Supplier Analysis &amp; Scaled Runway
              </span>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  loading
                    ? "border-[#D95D39]/40 bg-[#FFF1E6] text-[#C14D17]"
                    : "border-outline bg-surface text-surface-secondary"
                }`}
              >
                {loading
                  ? "[DECIMAL_SOLVER • RECOMPUTING]"
                  : `[DECIMAL_SOLVER • ${plan?.engineLatencyMs ?? 0}ms]`}
              </span>
            </div>

            {/* Scaled Timeline Bar */}
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-surface-secondary tabular-nums">
                <span>Elapsed: {simElapsedHours}h</span>
                <span>Emergency: {emergencyArrivalHours}h</span>
                <span className="font-semibold text-[#D95D39]">Stockout: {coverageHours}h</span>
                <span className="font-semibold text-[#B91C1C]">
                  Recovery Arrival: {revisedRecoveryArrivalHours}h
                </span>
              </div>

              <div className="relative h-3 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                {/* Emergency arrival marker */}
                <div
                  className="absolute inset-y-0 left-0 rounded-l-full bg-[#0F4C5C]"
                  style={{ width: `${Math.min(100, Math.round((emergencyArrivalHours / maxTimelineHours) * 100))}%` }}
                />
                {/* Stockout safety window */}
                <div
                  className="absolute inset-y-0 bg-[#D95D39]/75"
                  style={{
                    left: `${Math.min(100, Math.round((emergencyArrivalHours / maxTimelineHours) * 100))}%`,
                    width: `${Math.max(2, Math.round(((coverageHours - emergencyArrivalHours) / maxTimelineHours) * 100))}%`,
                  }}
                />
                {/* Gap to revised recovery arrival */}
                <div
                  className="absolute inset-y-0 bg-[#B91C1C]/35"
                  style={{
                    left: `${Math.min(100, Math.round((coverageHours / maxTimelineHours) * 100))}%`,
                    width: `${Math.max(2, Math.round(((revisedRecoveryArrivalHours - coverageHours) / maxTimelineHours) * 100))}%`,
                  }}
                />
              </div>

              <p className="font-mono text-[11px] text-surface-secondary tabular-nums">
                Supplier lead revision: 96h → {supplierLeadHours}h (+{Math.max(0, supplierLeadHours - 96)}h) •{" "}
                Immediate arrival: {immediateArrivalHours}h • Fresh recovery arrival: {revisedRecoveryArrivalHours}h
              </p>
            </div>
          </div>

          {/* 04 Rescue Planner & Split Allocation */}
          {plan && (
            <div className="rounded-[10px] border border-outline bg-surface-raised p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="rescue-qty-slider" className="font-mono text-[12px] font-semibold text-on-surface">
                  04 • Rescue Planner &amp; Split Allocation
                </label>
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Custom expedite quantity input"
                    type="number"
                    min={0}
                    max={orderQty}
                    value={sliderQty}
                    onChange={(e) => { handleQtyChange(Number(e.target.value)); }}
                    className="w-28 rounded-[6px] border border-outline-strong bg-surface px-2.5 py-1 font-mono text-[13px] tabular-nums"
                  />
                  <span className="font-mono text-[12px] text-surface-secondary tabular-nums">
                    / {formatNumberIn(orderQty)} units
                  </span>
                </div>
              </div>

              <input
                id="rescue-qty-slider"
                type="range"
                min={0}
                max={orderQty}
                step={1}
                value={sliderQty}
                onChange={(e) => { handleQtyChange(Number(e.target.value)); }}
                className="mt-3 w-full accent-[#0F4C5C]"
              />

              <div className="mt-2 flex flex-wrap items-center gap-2">
                {SLIDER_MILESTONES.filter((m) => m <= orderQty).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      lastInitKeyRef.current = `${caseDoc.caseId}:${selectedSupId}`;
                      setSliderQty(m);
                      if (debounceRef.current !== null) {
                        window.clearTimeout(debounceRef.current);
                        debounceRef.current = null;
                      }
                      void fetchPlan(m);
                    }}
                    className={`rounded-[4px] border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors duration-150 ${
                      sliderQty === m
                        ? "border-primary bg-primary text-on-primary"
                        : "border-outline bg-surface text-surface-secondary hover:bg-outline"
                    }`}
                  >
                    {formatNumberIn(m)}
                  </button>
                ))}
              </div>

              {/* Allocation Pair */}
              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-outline pt-3">
                <div>
                  <div className="font-mono text-[22px] font-bold text-on-surface tabular-nums">
                    {formatNumberIn(customStrat?.expeditedUnits ?? sliderQty)} Units
                  </div>
                  <div className="text-[11px] text-surface-secondary">Emergency Bridge (Schedule A)</div>
                </div>
                <div>
                  <div className="font-mono text-[22px] font-bold text-surface-secondary tabular-nums">
                    {formatNumberIn(customStrat?.balanceUnits ?? Math.max(0, orderQty - sliderQty))} Units
                  </div>
                  <div className="text-[11px] text-surface-secondary">Standard Freight (Schedule B)</div>
                </div>
              </div>

              {customStrat && (
                <div className="mt-3 grid gap-3 border-t border-outline pt-3 font-mono text-[12px] sm:grid-cols-4 tabular-nums">
                  <div>
                    <span className="block font-sans text-[11px] text-surface-muted">Feasibility</span>
                    <span className={customStrat.meetsSafetyBuffer ? "text-[#15803D]" : "text-[#B91C1C]"}>
                      {customStrat.meetsSafetyBuffer ? "SAFE" : "EXPOSED"}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-surface-muted">Safety Margin</span>
                    <span data-testid="rescue-safety-margin">
                      {customStrat.timingFlexibilityMinutes !== null
                        ? `${customStrat.timingFlexibilityMinutes} min`
                        : "Full expedite"}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-surface-muted">Residual Downtime</span>
                    <span data-testid="rescue-residual-downtime">{customStrat.residualDowntimeHours}h</span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-surface-muted">Total Operational Cost</span>
                    <span className="font-semibold">{formatInr(customStrat.totalOperationalCost)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-outline bg-canvas px-4 py-3">
            <div className="text-[12px] text-surface-secondary">
              {!isApproved ? (
                <span>
                  Prerequisite: Approve {formatNumberIn(sliderQty)}u in <span className="font-mono font-semibold">{caseDoc.state}</span> state for authoritative PO pack, or generate a simulation preview.
                </span>
              ) : !matchesApprovedQty ? (
                <span className="font-medium text-[#D95D39]">
                  Modified quantity ({formatNumberIn(sliderQty)}u) requires fresh approval before authoritative pack.
                </span>
              ) : (
                <span className="font-medium text-[#15803D]">
                  Authoritative approval snapshot matches {formatNumberIn(sliderQty)}u ({selectedStrategy}).
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {permissions.canApprove && caseDoc.state === "AWAITING_APPROVAL" && (
                <button
                  type="button"
                  disabled={loading || !plan}
                  onClick={() => void handleApproveSelectedPlan()}
                  className="inline-flex items-center gap-2 rounded-[6px] border border-primary bg-primary-container px-3.5 py-2 text-[13px] font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Approve Selected ({formatNumberIn(sliderQty)}u)</span>
                </button>
              )}

              {permissions.canRunAnalysis && (
                <button
                  type="button"
                  disabled={loading || !plan}
                  onClick={() => void handleGeneratePack()}
                  className="inline-flex items-center gap-2 rounded-[6px] bg-[#0F4C5C] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#0B3A47] disabled:opacity-50"
                >
                  <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {matchingValidPack ? "View Recovery Pack" : "Generate Verified Recovery Pack"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Three Strategy Comparison Cards */}
      {plan && (
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {visibleCards.map((st) => {
            const isRec = st.strategy === "MINIMUM_SAFE_BRIDGE";
            return (
              <div
                key={st.strategy}
                className={`rounded-[8px] border p-4 transition-colors duration-150 ${
                  isRec ? "border-primary bg-primary-container/25" : "border-outline bg-surface"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-on-surface">
                    {st.strategy}
                  </span>
                  <StatusBadge label={isRec ? "RECOMMENDED" : st.meetsSafetyBuffer ? "SAFE" : "EXPOSED"} />
                </div>
                <div className="mt-2 font-mono text-[20px] font-semibold text-on-surface tabular-nums whitespace-nowrap">
                  {formatInr(st.totalOperationalCost)}
                </div>
                <div className="mt-2 space-y-1 font-mono text-[12px] text-surface-secondary tabular-nums">
                  <div>
                    Expedite: {formatNumberIn(st.expeditedUnits)} | Balance: {formatNumberIn(st.balanceUnits)}
                  </div>
                  <div>Downtime: {st.residualDowntimeHours}h ({formatInr(st.residualDowntimeCost)})</div>
                  <div>Savings vs Delay: {formatInr(st.projectedSavingsVsDelay)}</div>
                  {st.breakEvenFreightPremiumPerUnit && (
                    <div>Break-even premium: {formatInr(st.breakEvenFreightPremiumPerUnit)}/u</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Engineering Evidence & Benchmark Drawer */}
      <Drawer
        open={engDrawerOpen}
        onClose={() => { setEngDrawerOpen(false); }}
        title="Engineering Evidence & Benchmark"
        subtitle="Property-based testing & 4-strategy comparison"
      >
        <div className="space-y-5 text-[13px]">
          {propertyProof.status === "PASS" && (
            <div className="rounded-[8px] border border-success/35 bg-success-container p-4 text-on-success-container">
              <div className="flex items-center gap-2 font-semibold">
                <Award className="h-4 w-4" aria-hidden="true" />
                <span>{formatNumberIn(propertyProof.randomizedScenarios)} randomized recovery scenarios passed</span>
              </div>
              <p className="mt-1 font-mono text-[11px]">
                Seed: {propertyProof.seed} • Invariants: {propertyProof.invariantsVerified}/16 • Exhaustive small instances:{" "}
                {propertyProof.exhaustiveSmallInstances} • {propertyProof.durationMs}ms
              </p>
            </div>
          )}

          <div>
            <h3 className="text-[14px] font-semibold text-on-surface">Benchmark Comparison</h3>
            <p className="mt-0.5 text-[12px] text-surface-secondary">{benchmarkProof.scenario}</p>
            <div className="mt-3 divide-y divide-outline rounded-[8px] border border-outline">
              {benchmarkProof.strategies.map((b) => (
                <div key={b.name} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-on-surface">{b.name}</span>
                    <StatusBadge label={b.status} />
                  </div>
                  <div className="mt-1 font-mono text-[12px] text-surface-secondary tabular-nums">
                    Cost: {formatInr(b.totalCostInr)} • Downtime: {b.downtimeHours}
                  </div>
                  <p className="mt-0.5 text-[11px] text-surface-muted">{b.note}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold text-on-surface">
                1,000-Scenario Benchmark Reference
              </h3>
              <span className="font-mono text-[10px] text-surface-muted">SEED 20261222</span>
            </div>
            <div className="mt-2.5 space-y-2 text-[11.5px]">
              {[
                { name: "ProofShift Safe Bridge", wins: 537, feasible: 908, p95: "₹72.86L", pct: 100, bar: "bg-primary" },
                { name: "Cheapest Quoted", wins: 89, feasible: 373, p95: "₹1.97Cr", pct: 17, bar: "bg-surface-muted" },
                { name: "Accept Delay", wins: 70, feasible: 908, p95: "₹1.87Cr", pct: 13, bar: "bg-warning" },
                { name: "Expedite All", wins: 0, feasible: 828, p95: "₹1.04Cr", pct: 4, bar: "bg-outline-strong" },
              ].map((r) => (
                <div key={r.name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-on-surface">{r.name}</span>
                    <span className="font-mono text-[11px] text-surface-secondary tabular-nums">
                      {r.wins} wins · {r.feasible}/1k · P95 {r.p95}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-outline/50">
                    <div className={`h-full rounded-full ${r.bar}`} style={{ width: `${r.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Drawer>

      <DecisionFragilityDrawer
        caseId={caseDoc.caseId}
        supplierId={selectedSupId}
        simElapsedHours={simElapsedHours}
        simDowntimeRate={simDowntimeRate}
      />

      <MonteCarloPanel
        availableInventoryUnits={caseDoc.inventory.availableInventoryUnits}
        dailyConsumptionUnits={caseDoc.inventory.dailyConsumptionUnits}
        orderQuantityUnits={orderQty}
        baseStandardArrivalHours={revisedRecoveryArrivalHours}
        baseEmergencyArrivalHours={emergencyArrivalHours}
        safetyBufferHours={caseDoc.inventory.safetyBufferHours}
        baseUnitPriceInr={selectedSupplier?.unitPrice ?? 650}
        downtimeCostPerHourInr={simDowntimeRate}
        minimumSafeBridgeUnits={plan?.minimumSafeBridgeUnits ?? 2334}
        customExpediteUnits={sliderQty}
        confirmedCapacityUnits={selectedSupplier?.confirmedCapacityUnits ?? orderQty}
      />

      <DeliveryRiskAdvisoryPanel orderQuantityUnits={orderQty} />
    </section>
  );
}
