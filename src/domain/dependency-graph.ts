import { DomainError } from "./types.js";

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

  /**
   * Returns all downstream node IDs affected by a change to `rootId` (BFS, cycle-safe).
   */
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
   * Finds all APPROVAL nodes downstream of any matching (supplierId, field) node.
   * Unrelated updates return an empty array (strict isolation).
   */
  findAffectedApprovals(supplierId: string, field: string): {
    brokenNodeIds: string[];
    affectedApprovalIds: string[];
  } {
    const matchedIds: string[] = [];
    for (const node of this.nodes.values()) {
      if (node.supplierId === supplierId && node.field === field && node.status === "ACTIVE") {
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

  /**
   * Marks a node and all downstream nodes as BROKEN/STALE without deleting history.
   */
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
