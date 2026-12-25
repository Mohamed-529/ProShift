"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  List,
  Maximize2,
  Network,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError } from "@/lib/api/client";
import type { GraphNode } from "@/lib/api/types";
import { formatInr, formatNumberIn } from "@/lib/format";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Drawer } from "@/components/ui/Drawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

const LANE_ORDER = [
  "EVIDENCE",
  "ELIGIBILITY",
  "FINANCIAL_IMPACT",
  "RECOMMENDATION",
  "APPROVAL_SNAPSHOT",
] as const;

type LaneKey = (typeof LANE_ORDER)[number];

const LANE_TITLES: Record<LaneKey, string> = {
  EVIDENCE: "1. Evidence",
  ELIGIBILITY: "2. Eligibility",
  FINANCIAL_IMPACT: "3. Financial Impact",
  RECOMMENDATION: "4. Recommendation",
  APPROVAL_SNAPSHOT: "5. Human Approval",
};

function laneForNode(node: GraphNode): LaneKey {
  const rawNode = node as unknown as { type?: string; kind?: string };
  const raw = (rawNode.type ?? rawNode.kind ?? "EVIDENCE").toUpperCase();
  if (raw === "ELIGIBILITY") return "ELIGIBILITY";
  if (raw === "FINANCIAL_IMPACT" || raw === "FINANCIAL") return "FINANCIAL_IMPACT";
  if (raw === "RECOMMENDATION") return "RECOMMENDATION";
  if (raw === "APPROVAL_SNAPSHOT" || raw === "APPROVAL") return "APPROVAL_SNAPSHOT";
  return "EVIDENCE";
}

function collectConnected(
  startId: string,
  edges: ReadonlyArray<{ from: string; to: string }>
): Set<string> {
  const connected = new Set<string>([startId]);
  // Traverse downstream and upstream
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of edges) {
      if (connected.has(e.from) && !connected.has(e.to)) {
        connected.add(e.to);
        changed = true;
      }
      if (connected.has(e.to) && !connected.has(e.from)) {
        connected.add(e.from);
        changed = true;
      }
    }
  }
  return connected;
}

export function ApprovalGraphView({
  data,
  permissions,
  simulationTimestampIso,
  simElapsedHours,
  onReload,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
  simulationTimestampIso?: string | undefined;
  simElapsedHours: number;
  onReload: () => Promise<void>;
}) {
  const { caseDoc, suppliers, evidence, analysis, snapshots } = data;
  const { nodes, edges: rawEdges } = analysis.dependencyGraph;
  const edges = useMemo(
    () =>
      rawEdges.map((e) => {
        const raw = e as unknown as { from?: string; to?: string; fromId?: string; toId?: string };
        return {
          from: raw.from ?? raw.fromId ?? "",
          to: raw.to ?? raw.toId ?? "",
        };
      }),
    [rawEdges]
  );

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"graph" | "list">("graph");
  const [dagDetail, setDagDetail] = useState<"executive" | "engineering">("executive");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const eligibleSuppliers = suppliers.filter((s) =>
    analysis.eligibility.results.some((r) => r.supplierId === s.id && r.status === "ELIGIBLE")
  );
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    analysis.recommendedSupplierId ?? eligibleSuppliers[0]?.id ?? "SUP-B"
  );

  const activeFocusId = selectedId ?? hoveredId;
  const highlightedIds = useMemo(
    () => (activeFocusId ? collectConnected(activeFocusId, edges) : null),
    [activeFocusId, edges]
  );

  // Compute 2.5D SVG coordinates per lane
  const layout = useMemo(() => {
    const colW = 245;
    const rowH = 88;
    const padX = 24;
    const padY = 48;
    const pos = new Map<string, { x: number; y: number; w: number; h: number }>();

    LANE_ORDER.forEach((laneType, colIdx) => {
      const laneNodes = nodes.filter((n) => laneForNode(n) === laneType);
      laneNodes.forEach((n, rowIdx) => {
        pos.set(n.id, {
          x: padX + colIdx * colW,
          y: padY + rowIdx * rowH,
          w: 205,
          h: 66,
        });
      });
    });

    const maxRows = Math.max(
      1,
      ...LANE_ORDER.map((lt) => nodes.filter((n) => laneForNode(n) === lt).length)
    );
    return {
      pos,
      width: padX * 2 + LANE_ORDER.length * colW,
      height: padY * 2 + maxRows * rowH,
    };
  }, [nodes]);

  const selectedNode = nodes.find((n) => n.id === selectedId) ?? null;
  const selectedEv = selectedNode
    ? evidence.find((e) => e.id === selectedNode.id) ?? null
    : null;
  const selectedImp = analysis.impacts.find((i) => i.supplierId === selectedSupplierId);
  const selectedSupplier = suppliers.find((s) => s.id === selectedSupplierId);
  const pendingContradictions = evidence.filter(
    (e) =>
      e.supplierId === selectedSupplierId &&
      e.componentId === caseDoc.inventory.componentId &&
      e.rejectedReason === undefined &&
      (e.status === "CONFLICT" || e.status === "UNVERIFIED")
  );
  const activeSnap = snapshots.find((s) => s.status === "ACTIVE") ?? null;

  const handleApprove = async (reason: string) => {
    setSubmitting(true);
    setToast(null);
    try {
      let currentVersion = caseDoc.version;
      if (
        caseDoc.state === "DRAFT" ||
        caseDoc.state === "INVESTIGATING" ||
        caseDoc.state === "INVALIDATED_REOPENED"
      ) {
        const analyzed = await api.analyzeCase(caseDoc.caseId, {
          ...(simulationTimestampIso ? { currentTimestampIso: simulationTimestampIso } : {}),
          elapsedHours: simElapsedHours,
        });
        currentVersion = analyzed.caseVersion;
      }
      await api.approveCase(caseDoc.caseId, {
        supplierId: selectedSupplierId,
        expectedVersion: currentVersion,
        reason,
        elapsedHours: simElapsedHours,
        ...(simulationTimestampIso ? { timestampIso: simulationTimestampIso } : {}),
        idempotencyKey: `ui-approve-${caseDoc.caseId}-v${currentVersion}-${selectedSupplierId}`,
      });
      setApproveOpen(false);
      await onReload();
      setToast({
        tone: "success",
        text: `Approved ${selectedSupplierId} (immutable snapshot recorded; simulated execution still separate).`,
      });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Approval failed.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      <header className="flex flex-col justify-between gap-4 rounded-[10px] border border-outline bg-surface p-6 sm:flex-row sm:items-center">
        <div>
          <p className="font-mono text-[12px] text-primary">EVIDENCE DEPENDENCY GRAPH & APPROVAL</p>
          <h1 className="mt-1 text-[28px] font-semibold leading-[34px] text-on-surface">
            Approve the decision. See what it depends on.
          </h1>
          <p className="mt-1 text-[14px] text-surface-secondary">
            See which emails and quality checks back up this order. Hover or click any box to trace it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setDagDetail(dagDetail === "executive" ? "engineering" : "executive"); }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
          >
            <span>{dagDetail === "executive" ? "Executive Summary View" : "Detailed Engineering View"}</span>
          </button>
          <button
            type="button"
            onClick={() => { setViewMode(viewMode === "graph" ? "list" : "graph"); }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
          >
            {viewMode === "graph" ? <List className="h-4 w-4" /> : <Network className="h-4 w-4" />}
            <span>{viewMode === "graph" ? "Accessible List" : "Graph View"}</span>
          </button>
        </div>
      </header>

      {/* Graph Canvas or Accessible List */}
      <section className="rounded-[10px] border border-outline bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline bg-nav-surface px-4 py-2.5">
          <span className="text-[12px] font-medium text-surface-secondary">
            {nodes.length} nodes • {edges.length} edges
            {selectedId ? ` • Locked: ${selectedId}` : ""}
          </span>
          {viewMode === "graph" && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => { setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2)))); }}
                className="rounded border border-outline bg-surface p-1.5 hover:bg-surface-raised"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => { setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2)))); }}
                className="rounded border border-outline bg-surface p-1.5 hover:bg-surface-raised"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(0.92);
                  setPan({ x: 0, y: 0 });
                }}
                className="inline-flex items-center gap-1 rounded border border-outline bg-surface px-2 py-1 text-[12px] hover:bg-surface-raised"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Fit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                  setSelectedId(null);
                  setHoveredId(null);
                }}
                className="inline-flex items-center gap-1 rounded border border-outline bg-surface px-2 py-1 text-[12px] hover:bg-surface-raised"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>
          )}
        </div>

        {viewMode === "graph" ? (
          <div className="min-h-[420px] w-full overflow-x-auto bg-canvas/50 p-4">
            <svg
              role="img"
              aria-label="Evidence dependency graph"
              width={layout.width}
              height={Math.max(420, layout.height)}
              viewBox={`0 0 ${layout.width} ${Math.max(420, layout.height)}`}
              className="min-h-[420px] w-full min-w-[920px] select-none"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "top left",
                transition: "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              {/* Lane headers */}
              {LANE_ORDER.map((lt, idx) => (
                <text
                  key={lt}
                  x={24 + idx * 245}
                  y={24}
                  className="fill-surface-muted text-[11px] font-semibold uppercase tracking-wider"
                >
                  {LANE_TITLES[lt]}
                </text>
              ))}

              {/* Orthogonal Connectors */}
              {edges.map((edge) => {
                const fromBox = layout.pos.get(edge.from);
                const toBox = layout.pos.get(edge.to);
                if (!fromBox || !toBox) return null;
                const x1 = fromBox.x + fromBox.w;
                const y1 = fromBox.y + fromBox.h / 2;
                const x2 = toBox.x;
                const y2 = toBox.y + toBox.h / 2;
                const midX = (x1 + x2) / 2;
                const isActive =
                  highlightedIds !== null &&
                  highlightedIds.has(edge.from) &&
                  highlightedIds.has(edge.to);
                const dimmed = highlightedIds !== null && !isActive;

                return (
                  <path
                    key={`${edge.from}->${edge.to}`}
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={isActive ? "#075E54" : "#BACBC5"}
                    strokeWidth={isActive ? 2 : 1.25}
                    opacity={dimmed ? 0.35 : 1}
                    className={isActive ? "ps-marching-edge" : ""}
                  />
                );
              })}

              {/* Tactile 2.5D Nodes */}
              {nodes.map((node) => {
                const box = layout.pos.get(node.id);
                if (!box) return null;
                const isSelected = selectedId === node.id;
                const isHighlighted = highlightedIds?.has(node.id) ?? false;
                const dimmed = highlightedIds !== null && !isHighlighted;
                const isBroken =
                  node.status === "CONFLICT" ||
                  node.status === "INVALIDATED" ||
                  node.status === "INVALIDATED_REOPENED" ||
                  node.status === "BLOCKED";
                const isVerified =
                  node.status === "VERIFIED" ||
                  node.status === "ELIGIBLE" ||
                  node.status === "ACTIVE";

                return (
                  <g
                    key={node.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`${node.label} (${node.status})`}
                    onMouseEnter={() => { setHoveredId(node.id); }}
                    onMouseLeave={() => { setHoveredId(null); }}
                    onClick={() => { setSelectedId(isSelected ? null : node.id); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(isSelected ? null : node.id);
                      }
                    }}
                    style={{
                      cursor: "pointer",
                      opacity: dimmed ? 0.35 : 1,
                      transition: "opacity 180ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }}
                  >
                    {/* 2.5D Ambient Shadow Layer */}
                    <rect
                      x={box.x + 2}
                      y={box.y + 3}
                      width={box.w}
                      height={box.h}
                      rx={8}
                      fill="#DCE3DF"
                    />
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.w}
                      height={box.h}
                      rx={8}
                      fill="#FFFFFF"
                      stroke={isSelected ? "#075E54" : isBroken ? "#B4233C" : "#DCE3DF"}
                      strokeWidth={isSelected ? 2 : 1}
                    />
                    <circle
                      cx={box.x + 14}
                      cy={box.y + 18}
                      r={4}
                      fill={isBroken ? "#B4233C" : isVerified ? "#18794E" : "#C14D17"}
                    />
                    <text
                      x={box.x + 24}
                      y={box.y + 22}
                      className="fill-on-surface text-[12px] font-semibold"
                    >
                      {node.label.slice(0, 24)}
                    </text>
                    {dagDetail === "engineering" && (
                      <text
                        x={box.x + 12}
                        y={box.y + 40}
                        className="fill-surface-secondary font-mono text-[10px]"
                      >
                        {node.id.slice(0, 26)}
                      </text>
                    )}
                    <text
                      x={box.x + 12}
                      y={dagDetail === "engineering" ? box.y + 55 : box.y + 44}
                      className="fill-surface-muted font-mono text-[10px]"
                    >
                      {node.status}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <div className="divide-y divide-outline p-4">
            {nodes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => { setSelectedId(n.id); }}
                className="flex w-full items-center justify-between py-3 text-left hover:bg-surface-raised/60"
              >
                <div>
                  <div className="text-[13px] font-medium text-on-surface">{n.label}</div>
                  <div className="font-mono text-[11px] text-surface-muted">{n.id}</div>
                </div>
                <StatusBadge label={n.status} />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Human Approval Panel */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-outline pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] font-semibold text-on-surface">
              Human Recovery Approval
            </h2>
            <p className="text-[13px] text-surface-secondary">
              Policy {caseDoc.policyVersion} • Case version <span className="font-mono">v{caseDoc.version}</span> •
              Simulated execution remains separate from approval.
            </p>
          </div>
          {activeSnap && <StatusBadge label={`Active Snapshot ${activeSnap.snapshotId}`} tone="verified" />}
        </div>

        {pendingContradictions.length > 0 && (
          <div className="mt-4 rounded-[8px] border border-critical/30 bg-critical-container px-4 py-3 text-[13px] text-on-critical-container">
            <strong>REVIEW_HOLD:</strong> {pendingContradictions.length} unresolved evidence item(s) for{" "}
            <span className="font-mono">{selectedSupplierId}</span> must be verified or rejected before approval.
          </div>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="approve-sup-select" className="block text-[12px] font-medium text-on-surface">
              Eligible Supplier
            </label>
            <select
              id="approve-sup-select"
              value={selectedSupplierId}
              onChange={(e) => { setSelectedSupplierId(e.target.value); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[14px]"
            >
              {eligibleSuppliers.length === 0 ? (
                <option value="">No eligible supplier</option>
              ) : (
                eligibleSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="rounded-[6px] border border-outline bg-surface-raised p-3 text-[13px]">
            <div className="text-[11px] text-surface-muted">Verified Terms</div>
            <div className="mt-1 font-mono font-medium tabular-nums">
              {selectedSupplier ? `${formatInr(selectedSupplier.unitPrice)}/u • ${selectedSupplier.deliveryHours}h` : "—"}
            </div>
            <div className="font-mono text-[11px] text-surface-secondary tabular-nums">
              Qty: {formatNumberIn(caseDoc.inventory.requiredQuantityUnits)} units
            </div>
          </div>

          <div className="rounded-[6px] border border-outline bg-surface-raised p-3 text-[13px]">
            <div className="text-[11px] text-surface-muted">Projected Total Actual Loss</div>
            <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums">
              {selectedImp ? formatInr(selectedImp.withFreshApproval.totalActualLoss) : "—"}
            </div>
            <div className="font-mono text-[11px] text-surface-secondary tabular-nums">
              Arrival: {selectedImp ? `${selectedImp.withFreshApproval.arrivalHours}h` : "—"}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[12px] text-surface-muted">
            {permissions.canApprove
              ? "Authorized role active. Approval creates an immutable snapshot in MongoDB."
              : "Switch to Procurement Manager or Quality Lead to grant human approval."}
          </p>
          <button
            type="button"
            disabled={
              !permissions.canApprove ||
              eligibleSuppliers.length === 0 ||
              pendingContradictions.length > 0 ||
              caseDoc.state === "APPROVED" ||
              caseDoc.state === "EXECUTED"
            }
            onClick={() => { setApproveOpen(true); }}
            className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[14px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-45"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>Approve {selectedSupplierId}</span>
          </button>
        </div>
      </section>

      {/* Node Inspector Drawer */}
      <Drawer
        open={selectedNode !== null}
        onClose={() => { setSelectedId(null); }}
        title={selectedNode?.label ?? "Node Inspector"}
        subtitle={selectedNode ? `${selectedNode.type} • ${selectedNode.id}` : undefined}
      >
        {selectedNode && (
          <div className="space-y-4 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-surface-secondary">Status</span>
              <StatusBadge label={selectedNode.status} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-surface-secondary">Component</span>
              <span className="font-mono">{selectedNode.componentId}</span>
            </div>
            {selectedNode.supplierId && (
              <div className="flex items-center justify-between">
                <span className="text-surface-secondary">Supplier</span>
                <span className="font-mono">{selectedNode.supplierId}</span>
              </div>
            )}
            {selectedEv && (
              <div className="space-y-2 rounded-[8px] border border-outline bg-surface-raised p-4">
                <div className="font-mono text-[11px] text-surface-muted">
                  Evidence {selectedEv.id} • v{selectedEv.version}
                </div>
                <div className="font-medium text-on-surface">
                  {selectedEv.field}: {String(selectedEv.value)} {selectedEv.unit ?? ""}
                </div>
                <blockquote className="border-l-2 border-primary pl-3 text-[12px] italic text-surface-secondary">
                  “{selectedEv.sourceExcerpt}”
                </blockquote>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={approveOpen}
        title={`Approve ${selectedSupplierId} Recovery Plan`}
        description={`Confirm human approval for ${selectedSupplierId} (${formatNumberIn(caseDoc.inventory.requiredQuantityUnits)} units) at case version v${caseDoc.version}.`}
        confirmLabel="Confirm Human Approval"
        defaultReason={`Approved verified ${selectedSupplierId} recovery commitment`}
        submitting={submitting}
        onConfirm={(r) => void handleApprove(r)}
        onCancel={() => { setApproveOpen(false); }}
      />
    </div>
  );
}
