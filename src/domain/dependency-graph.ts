import { DomainError, type EvidenceRecord, type SupplierProfile } from "./types.js";

export type NodeKind =
  | "DOCUMENT"
  | "EXTRACTED_FACT"
  | "VERIFIED_EVIDENCE"
  | "ELIGIBILITY"
  | "FINANCIAL"
  | "RECOMMENDATION"
  | "APPROVAL";

export interface DependencyNode {
  readonly id: string;
  readonly kind: NodeKind;
  readonly label: string;
  readonly version: number;
  readonly caseId?: string | undefined;
  readonly componentId?: string | undefined;
  readonly supplierId?: string | undefined;
  readonly field?: string | undefined;
  readonly value?: string | number | boolean | null | undefined;
  readonly status: "ACTIVE" | "BROKEN" | "STALE" | "SUPERSEDED";
}

export interface DependencyEdge {
  readonly fromId: string;
  readonly toId: string;
}

export interface DependencyGraphSnapshot {
  readonly nodes: readonly DependencyNode[];
  readonly edges: readonly DependencyEdge[];
}

/**
 * Cycle-protected Evidence Dependency Graph connecting:
 * Source Document -> Extracted Fact -> Verified Evidence -> Eligibility
 *   -> Financial -> Recommendation -> Human Approval.
 * Supports case/component isolation, versioning, and atomic propagation.
 */
export class EvidenceDependencyGraph {
  private readonly nodes = new Map<string, DependencyNode>();
  private readonly outgoing = new Map<string, Set<string>>();
  private readonly incoming = new Map<string, Set<string>>();

  addNode(node: DependencyNode): void {
    this.nodes.set(node.id, { ...node });
    if (!this.outgoing.has(node.id)) this.outgoing.set(node.id, new Set());
    if (!this.incoming.has(node.id)) this.incoming.set(node.id, new Set());
  }

  getNode(id: string): DependencyNode | undefined {
    return this.nodes.get(id);
  }

  addEdge(fromId: string, toId: string): void {
    if (!this.nodes.has(fromId)) {
      throw new DomainError("MISSING_GRAPH_NODE", `Source node "${fromId}" does not exist.`);
    }
    if (!this.nodes.has(toId)) {
      throw new DomainError("MISSING_GRAPH_NODE", `Target node "${toId}" does not exist.`);
    }
    if (fromId === toId || this.wouldCreateCycle(fromId, toId)) {
      throw new DomainError(
        "GRAPH_CYCLE_DETECTED",
        `Adding edge "${fromId}" -> "${toId}" would introduce a cycle.`
      );
    }
    this.outgoing.get(fromId)?.add(toId);
    this.incoming.get(toId)?.add(fromId);
  }

  private wouldCreateCycle(fromId: string, toId: string): boolean {
    const downstream = this.getDownstreamIds(toId);
    return downstream.includes(fromId);
  }

  getDownstreamIds(rootId: string): string[] {
    if (!this.nodes.has(rootId)) return [];
    const visited = new Set<string>();
    const queue: string[] = [rootId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      const nextSet = this.outgoing.get(current);
      if (!nextSet) continue;
      for (const nextId of nextSet) {
        if (!visited.has(nextId)) {
          visited.add(nextId);
          queue.push(nextId);
        }
      }
    }
    return Array.from(visited);
  }

  /**
   * Finds APPROVAL nodes downstream of matching active evidence nodes.
   * Enforces strict mandatory caseId and componentId isolation.
   */
  findAffectedApprovals(
    supplierId: string,
    field: string,
    scope: { caseId: string; componentId: string }
  ): {
    brokenNodeIds: string[];
    affectedApprovalIds: string[];
  } {
    const matchedIds: string[] = [];
    for (const node of this.nodes.values()) {
      if (
        node.supplierId === supplierId &&
        node.field === field &&
        node.status === "ACTIVE" &&
        node.caseId === scope.caseId &&
        node.componentId === scope.componentId
      ) {
        matchedIds.push(node.id);
      }
    }

    const brokenSet = new Set<string>();
    const approvalSet = new Set<string>();
    for (const id of matchedIds) {
      brokenSet.add(id);
      for (const downId of this.getDownstreamIds(id)) {
        brokenSet.add(downId);
        const downNode = this.nodes.get(downId);
        if (downNode?.kind === "APPROVAL") {
          approvalSet.add(downId);
        }
      }
    }

    return {
      brokenNodeIds: Array.from(brokenSet),
      affectedApprovalIds: Array.from(approvalSet),
    };
  }

  propagateBreak(nodeId: string, reasonStatus: "BROKEN" | "STALE" = "BROKEN"): string[] {
    const node = this.nodes.get(nodeId);
    if (!node) return [];
    this.nodes.set(nodeId, { ...node, status: reasonStatus });
    const affected = this.getDownstreamIds(nodeId);
    for (const id of affected) {
      const target = this.nodes.get(id);
      if (target) {
        this.nodes.set(id, { ...target, status: "STALE" });
      }
    }
    return [nodeId, ...affected];
  }

  /**
   * Atomically supersedes an old evidence node while keeping full historical record.
   */
  supersedeEvidence(oldNodeId: string, nextEvidence: EvidenceRecord): string[] {
    const oldNode = this.nodes.get(oldNodeId);
    if (oldNode) {
      this.nodes.set(oldNodeId, { ...oldNode, status: "SUPERSEDED" });
    }
    this.addNode({
      id: nextEvidence.id,
      kind: "VERIFIED_EVIDENCE",
      label: `${nextEvidence.supplierId}.${nextEvidence.field} = ${String(nextEvidence.value)}`,
      version: nextEvidence.version,
      caseId: nextEvidence.caseId,
      componentId: nextEvidence.componentId,
      supplierId: nextEvidence.supplierId,
      field: nextEvidence.field,
      value: nextEvidence.value,
      status: "ACTIVE",
    });
    return this.propagateBreak(oldNodeId, "BROKEN");
  }

  snapshot(): DependencyGraphSnapshot {
    const nodes = Array.from(this.nodes.values()).map((n) => ({ ...n }));
    const edges: DependencyEdge[] = [];
    for (const [fromId, targets] of this.outgoing.entries()) {
      for (const toId of targets) {
        edges.push({ fromId, toId });
      }
    }
    return { nodes, edges };
  }
}

/**
 * Builds a complete Evidence Dependency Graph dynamically from actual supplier
 * evidence covering price, currency, capacity, delivery, certification, freshness,
 * eligibility, financial impact, recommendation, and approval nodes.
 */
export function buildCaseDependencyGraph(params: {
  caseId: string;
  componentId: string;
  suppliers: readonly SupplierProfile[];
  evidenceRecords: readonly EvidenceRecord[];
  recommendedSupplierId: string;
  approvedSupplierId?: string | undefined;
  approvalSnapshotId?: string | undefined;
}): EvidenceDependencyGraph {
  const g = new EvidenceDependencyGraph();
  const { caseId, componentId } = params;

  const recId = `REC-${caseId}`;
  g.addNode({
    id: recId,
    kind: "RECOMMENDATION",
    label: `Recommendation: ${params.recommendedSupplierId}`,
    version: 1,
    caseId,
    componentId,
    supplierId: params.recommendedSupplierId,
    status: "ACTIVE",
  });

  for (const sup of params.suppliers) {
    const eligId = `ELIG-${caseId}-${sup.id}`;
    const finId = `FIN-${caseId}-${sup.id}`;

    g.addNode({
      id: eligId,
      kind: "ELIGIBILITY",
      label: `${sup.id} Eligibility`,
      version: 1,
      caseId,
      componentId,
      supplierId: sup.id,
      status: "ACTIVE",
    });
    g.addNode({
      id: finId,
      kind: "FINANCIAL",
      label: `${sup.id} Financial Impact`,
      version: 1,
      caseId,
      componentId,
      supplierId: sup.id,
      status: "ACTIVE",
    });

    // Core supplier attribute evidence nodes (synthesized from explicit supplier facts if no record yet)
    const attrs: Array<{ field: string; value: string | number | boolean | null }> = [
      { field: "unitPrice", value: String(sup.unitPrice) },
      { field: "currency", value: sup.currency },
      { field: "capacityUnits", value: sup.confirmedCapacityUnits === null ? null : String(sup.confirmedCapacityUnits) },
      { field: "deliveryHours", value: String(sup.deliveryHours) },
      { field: "qualityCert", value: sup.qualityCertStatus },
      { field: "freshness", value: !(sup.freshnessExpired ?? false) },
    ];

    for (const attr of attrs) {
      const matching = params.evidenceRecords.filter(
        (ev) =>
          ev.caseId === caseId &&
          ev.componentId === componentId &&
          ev.supplierId === sup.id &&
          ev.field === attr.field
      );
      if (matching.length > 0) {
        for (const ev of matching) {
          const docId = `DOC-${ev.sourceDocumentId}`;
          if (!g.getNode(docId)) {
            g.addNode({
              id: docId,
              kind: "DOCUMENT",
              label: ev.sourceDocumentId,
              version: 1,
              caseId,
              componentId,
              status: "ACTIVE",
            });
          }
          g.addNode({
            id: ev.id,
            kind: ev.status === "VERIFIED" ? "VERIFIED_EVIDENCE" : "EXTRACTED_FACT",
            label: `${sup.id}.${ev.field} = ${String(ev.value)}`,
            version: ev.version,
            caseId,
            componentId,
            supplierId: sup.id,
            field: ev.field,
            value: ev.value,
            status: ev.status === "SUPERSEDED" ? "SUPERSEDED" : "ACTIVE",
          });
          g.addEdge(docId, ev.id);
          g.addEdge(ev.id, eligId);
          g.addEdge(ev.id, finId);
        }
      } else {
        const nodeId = `EV-${caseId}-${sup.id}-${attr.field}`;
        g.addNode({
          id: nodeId,
          kind: "EXTRACTED_FACT",
          label: `${sup.id}.${attr.field} = ${String(attr.value)}`,
          version: 1,
          caseId,
          componentId,
          supplierId: sup.id,
          field: attr.field,
          value: attr.value,
          status: "ACTIVE",
        });
        g.addEdge(nodeId, eligId);
        g.addEdge(nodeId, finId);
      }
    }

    g.addEdge(eligId, recId);
    g.addEdge(finId, recId);
  }

  if (params.approvedSupplierId && params.approvalSnapshotId) {
    const appId = `APP-${params.approvalSnapshotId}`;
    g.addNode({
      id: appId,
      kind: "APPROVAL",
      label: `Approval: ${params.approvedSupplierId} (${params.approvalSnapshotId})`,
      version: 1,
      caseId,
      componentId,
      supplierId: params.approvedSupplierId,
      status: "ACTIVE",
    });
    g.addEdge(recId, appId);
  }

  return g;
}
