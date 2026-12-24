"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/api/client";
import type {
  ApprovalSnapshot,
  AuditEvent,
  CaseAnalysisPayload,
  CaseDocument,
  SerializedRescuePlan,
  StoredEvidence,
  StoredRecoveryPack,
  StoredSourceDocument,
  StoredSupplier,
} from "@/lib/api/types";

export interface CaseWorkspaceData {
  caseDoc: CaseDocument;
  suppliers: StoredSupplier[];
  evidence: StoredEvidence[];
  sourceDocuments: StoredSourceDocument[];
  analysis: CaseAnalysisPayload;
  snapshots: ApprovalSnapshot[];
  auditEvents: AuditEvent[];
  readyStatus: { mongoConnected: boolean; geminiConfigured: boolean } | null;
  initialRescuePlan: SerializedRescuePlan | null;
  initialRescuePlanElapsedHours: number;
  initialRecoveryPacks: StoredRecoveryPack[];
}

export function addHoursClientIso(baseIso: string, hours: number): string {
  const ms = Date.parse(baseIso);
  if (Number.isNaN(ms)) return baseIso;
  return new Date(ms + hours * 3_600_000).toISOString();
}

const initialWorkspaceCache = new Map<string, CaseWorkspaceData>();

export function seedWorkspaceCache(caseId: string, data: CaseWorkspaceData): void {
  initialWorkspaceCache.set(caseId, data);
}

export function clearWorkspaceCache(): void {
  initialWorkspaceCache.clear();
}

export function useCaseWorkspace(caseId: string, enabled = true) {
  const cached = enabled ? initialWorkspaceCache.get(caseId) ?? null : null;
  const [data, setData] = useState<CaseWorkspaceData | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [simElapsedHours, setSimElapsedHours] = useState<number>(0);

  const hydratedFromSeedRef = useRef<boolean>(Boolean(cached));
  const loadSeqRef = useRef<number>(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const inFlightPromiseRef = useRef<Promise<void> | null>(null);

  const load = useCallback(
    async (elapsedOverride?: number, force = false) => {
      if (!enabled || !caseId) {
        setLoading(false);
        return;
      }
      const targetElapsed = elapsedOverride ?? simElapsedHours;
      const dedupeKey = `${caseId}:${targetElapsed}`;
      if (!force && inFlightKeyRef.current === dedupeKey && inFlightPromiseRef.current) {
        return inFlightPromiseRef.current;
      }

      const seq = ++loadSeqRef.current;
      inFlightKeyRef.current = dedupeKey;
      setLoading(true);

      const run = (async () => {
        try {
          const initialClock =
            targetElapsed > 0
              ? { elapsedHours: targetElapsed }
              : undefined;

          // Phase A: Single parallel batch for immediate meaningful workspace render
          const [caseDoc, supRes, evRes, dl, rec, voi] = await Promise.all([
            api.getCase(caseId),
            api.listSuppliers(caseId),
            api.listEvidence(caseId),
            api.getDeadline(caseId, initialClock),
            api.getRecommendation(caseId, initialClock),
            api.getVoI(caseId, initialClock),
          ]);

          if (seq !== loadSeqRef.current) return;

          setData((prev) => ({
            caseDoc,
            suppliers: supRes.items,
            evidence: evRes.items,
            sourceDocuments: evRes.sourceDocuments,
            snapshots: prev?.caseDoc.caseId === caseId ? prev.snapshots : [],
            auditEvents: prev?.caseDoc.caseId === caseId ? prev.auditEvents : [],
            readyStatus: prev?.readyStatus ?? null,
            initialRescuePlan: prev?.caseDoc.caseId === caseId && prev.caseDoc.version === caseDoc.version ? prev.initialRescuePlan : null,
            initialRescuePlanElapsedHours: targetElapsed,
            initialRecoveryPacks: prev?.caseDoc.caseId === caseId && prev.caseDoc.version === caseDoc.version ? prev.initialRecoveryPacks : [],
            analysis: {
              caseId: caseDoc.caseId,
              caseState: caseDoc.state,
              caseVersion: caseDoc.version,
              inventoryRunway: dl.inventoryRunway,
              deadline: dl.deadline,
              eligibility: rec.eligibility,
              recommendedSupplierId: rec.recommendedSupplierId,
              voi,
              impacts: prev?.caseDoc.caseId === caseId ? prev.analysis.impacts : [],
              dependencyGraph:
                prev?.caseDoc.caseId === caseId
                  ? prev.analysis.dependencyGraph
                  : {
                      nodes: [],
                      edges: [],
                      brokenNodeIds: [],
                      impactedApprovalIds: [],
                    },
            },
          }));
          setError(null);
          setLoading(false);

          // Phase B: Non-blocking background hydration for secondary screens
          const incidentMs = Date.parse(caseDoc.inventory.incidentTimestampIso);
          const clock = caseDoc.inventory.isSyntheticAssumption
            ? {
                currentTimestampIso: addHoursClientIso(
                  caseDoc.inventory.incidentTimestampIso,
                  targetElapsed
                ),
                elapsedHours: targetElapsed,
              }
            : undefined;

          const [snapRes, auditRes, imp, graph, readyStatus] = await Promise.all([
            api.getApprovalHistory(caseId),
            api.getAudit(caseId),
            api.getImpact(caseId, clock?.elapsedHours),
            api.getDependencyGraph(caseId, clock),
            api.getReady().catch(() => null),
          ]);

          if (seq !== loadSeqRef.current) return;

          const maxEventMs = [
            ...auditRes.events.map((e) => Date.parse(e.timestampIso)),
            ...evRes.items.map((e) => Date.parse(e.observedAtIso)),
          ]
            .filter((ms) => Number.isFinite(ms))
            .reduce((m, ms) => Math.max(m, ms), incidentMs);

          const persistedSimElapsed =
            caseDoc.inventory.isSyntheticAssumption && Number.isFinite(incidentMs) && maxEventMs > incidentMs
              ? Math.round(((maxEventMs - incidentMs) / 3_600_000) * 100) / 100
              : 0;

          if (persistedSimElapsed > targetElapsed) {
            setSimElapsedHours(persistedSimElapsed);
          }

          setData((prev) =>
            prev && prev.caseDoc.caseId === caseId
              ? {
                  ...prev,
                  snapshots: snapRes.snapshots,
                  auditEvents: auditRes.events,
                  readyStatus,
                  analysis: {
                    ...prev.analysis,
                    impacts: imp.impacts,
                    dependencyGraph: graph,
                  },
                }
              : prev
          );
        } catch (err) {
          if (seq !== loadSeqRef.current) return;
          setError(
            err instanceof ApiClientError
              ? `${err.code}: ${err.message}`
              : "Failed to load recovery workspace."
          );
          setLoading(false);
        } finally {
          if (inFlightKeyRef.current === dedupeKey) {
            inFlightKeyRef.current = null;
            inFlightPromiseRef.current = null;
          }
        }
      })();

      inFlightPromiseRef.current = run;
      return run;
    },
    [caseId, enabled, simElapsedHours]
  );

  useEffect(() => {
    if (hydratedFromSeedRef.current && enabled) {
      hydratedFromSeedRef.current = false;
      return;
    }
    void load();
  }, [load, enabled]);

  const simulationTimestampIso = useMemo(() => {
    if (!data?.caseDoc.inventory.isSyntheticAssumption) return undefined;
    return addHoursClientIso(data.caseDoc.inventory.incidentTimestampIso, simElapsedHours);
  }, [data, simElapsedHours]);

  const applyHydratedWorkspace = useCallback(
    (nextData: CaseWorkspaceData) => {
      loadSeqRef.current += 1;
      initialWorkspaceCache.set(caseId, nextData);
      setData(nextData);
      setSimElapsedHours(0);
      setError(null);
      setLoading(false);
    },
    [caseId]
  );

  const reload = useCallback(
    (elapsedOverride?: number) => load(elapsedOverride, true),
    [load]
  );

  return {
    data,
    loading,
    error,
    simElapsedHours,
    setSimElapsedHours,
    simulationTimestampIso,
    reload,
    applyHydratedWorkspace,
  };
}
