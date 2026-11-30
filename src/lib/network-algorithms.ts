import { RelationshipType } from './types';

export interface GraphEdge {
  source: string;
  target: string;
  relationshipType: RelationshipType;
  weight: number;
  trustScore: number;
  influenceStrength: number;
  ideologicalSimilarity: number;
  interactionFrequency: number;
  relationshipDirection: 'DIRECTED' | 'MUTUAL' | 'ASYMMETRIC';
}

export interface NodeMetrics {
  id: string;
  inDegree: number;
  outDegree: number;
  totalDegree: number;
  degreeCentrality: number;
  pagerank: number;
  communityId: number;
  isIsolated: boolean;
}

export interface CommunitySummary {
  id: number;
  size: number;
  memberIds: string[];
  density: number;
}

export interface NetworkAnalysisReport {
  totalNodes: number;
  totalEdges: number;
  density: number;
  averageDegree: number;
  isolatedNodesCount: number;
  weaklyConnectedCount: number;
  connectedComponentsCount: number;
  largestComponentSize: number;
  largestComponentRatio: number;
  averageClusteringCoefficient: number;
  communitiesCount: number;
  topInfluencers: { id: string; pagerank: number; totalDegree: number }[];
  communities: CommunitySummary[];
}

/**
 * Adjacency list representation of directed weighted graph.
 */
export class SocialGraph {
  public nodes: Set<string> = new Set();
  public outgoing: Map<string, Map<string, GraphEdge>> = new Map();
  public incoming: Map<string, Map<string, GraphEdge>> = new Map();

  constructor(nodeIds: string[] = []) {
    for (const id of nodeIds) {
      this.addNode(id);
    }
  }

  addNode(id: string): void {
    if (!this.nodes.has(id)) {
      this.nodes.add(id);
      this.outgoing.set(id, new Map());
      this.incoming.set(id, new Map());
    }
  }

  addEdge(edge: GraphEdge): boolean {
    if (edge.source === edge.target) return false; // Prevent self-loops
    this.addNode(edge.source);
    this.addNode(edge.target);

    // If edge already exists, ignore duplicate
    if (this.outgoing.get(edge.source)?.has(edge.target)) {
      return false;
    }

    this.outgoing.get(edge.source)!.set(edge.target, edge);
    this.incoming.get(edge.target)!.set(edge.source, edge);
    return true;
  }

  hasEdge(source: string, target: string): boolean {
    return Boolean(this.outgoing.get(source)?.has(target));
  }

  getNeighbors(id: string): string[] {
    const outN = Array.from(this.outgoing.get(id)?.keys() || []);
    const inN = Array.from(this.incoming.get(id)?.keys() || []);
    return Array.from(new Set([...outN, ...inN]));
  }

  getAllEdges(): GraphEdge[] {
    const edges: GraphEdge[] = [];
    for (const [, targetMap] of this.outgoing) {
      for (const [, edge] of targetMap) {
        edges.push(edge);
      }
    }
    return edges;
  }
}

/**
 * Computes in-degree, out-degree, and normalized degree centrality for all nodes.
 */
export function calculateDegreeMetrics(graph: SocialGraph): Map<string, { inDegree: number; outDegree: number; totalDegree: number; centrality: number }> {
  const n = graph.nodes.size;
  const maxPossible = n > 1 ? (n - 1) * 2 : 1;
  const results = new Map();

  for (const id of graph.nodes) {
    const outDegree = graph.outgoing.get(id)?.size || 0;
    const inDegree = graph.incoming.get(id)?.size || 0;
    const totalDegree = outDegree + inDegree;
    const centrality = Math.round((totalDegree / maxPossible) * 1000) / 1000;

    results.set(id, { inDegree, outDegree, totalDegree, centrality });
  }

  return results;
}

/**
 * Calculates PageRank / Eigenvector centrality for influencer detection using power iteration.
 * Runs in O(iterations * (|V| + |E|)) time.
 */
export function calculatePageRank(
  graph: SocialGraph,
  damping: number = 0.85,
  iterations: number = 25
): Map<string, number> {
  const n = graph.nodes.size;
  if (n === 0) return new Map();

  const nodeArray = Array.from(graph.nodes);
  let rank = new Map<string, number>();
  for (const id of nodeArray) {
    rank.set(id, 1 / n);
  }

  for (let iter = 0; iter < iterations; iter++) {
    const nextRank = new Map<string, number>();
    let sinkSum = 0;

    for (const id of nodeArray) {
      const outDeg = graph.outgoing.get(id)?.size || 0;
      if (outDeg === 0) {
        sinkSum += rank.get(id)!;
      }
    }

    const baseRank = (1 - damping) / n + (damping * sinkSum) / n;

    for (const id of nodeArray) {
      let inboundScore = 0;
      const incomingEdges = graph.incoming.get(id);

      if (incomingEdges) {
        for (const [sourceId, edge] of incomingEdges) {
          const sourceOutDeg = graph.outgoing.get(sourceId)?.size || 1;
          const weight = edge.influenceStrength || 0.5;
          inboundScore += (rank.get(sourceId)! * weight) / sourceOutDeg;
        }
      }

      nextRank.set(id, baseRank + damping * inboundScore);
    }

    // Normalize
    let sum = 0;
    for (const v of nextRank.values()) sum += v;
    if (sum > 0) {
      for (const [id, val] of nextRank) {
        nextRank.set(id, val / sum);
      }
    }

    rank = nextRank;
  }

  // Format to 5 decimal places
  const finalRanks = new Map<string, number>();
  for (const [id, val] of rank) {
    finalRanks.set(id, Math.round(val * 100000) / 100000);
  }
  return finalRanks;
}

/**
 * Discovers modular communities / echo chambers using Label Propagation in O(|V| + |E|).
 */
export function detectCommunities(
  graph: SocialGraph,
  maxIterations: number = 15
): Map<string, number> {
  const nodeArray = Array.from(graph.nodes);
  const labels = new Map<string, number>();

  // Initialize each node with unique community label
  nodeArray.forEach((id, idx) => {
    labels.set(id, idx);
  });

  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;

    // Shuffle iteration order deterministically
    const shuffled = [...nodeArray].sort(() => ((iter * 31 + 17) % 7) - 3);

    for (const id of shuffled) {
      const neighbors = graph.getNeighbors(id);
      if (neighbors.length === 0) continue;

      // Count label frequencies among neighbors weighted by trust/interaction
      // Adversarial edges explicitly repel positive community membership
      const labelWeights = new Map<number, number>();
      for (const nId of neighbors) {
        const edge = graph.outgoing.get(id)?.get(nId) || graph.incoming.get(id)?.get(nId);
        if (!edge) continue;

        // Skip adversarial edges for community cohesion - opposing factions do not merge
        if (edge.relationshipType === 'ADVERSARY' || edge.ideologicalSimilarity < -0.2) {
          continue;
        }

        const nLabel = labels.get(nId)!;
        const weight = edge.trustScore * (edge.interactionFrequency / 5) * (edge.weight || 0.5);
        labelWeights.set(nLabel, (labelWeights.get(nLabel) || 0) + weight);
      }

      // If all neighbors are adversaries or have low trust, keep own label
      if (labelWeights.size === 0) continue;

      // Pick label with highest weight
      let bestLabel = labels.get(id)!;
      let maxWeight = -1;
      for (const [lbl, wt] of labelWeights) {
        if (wt > maxWeight) {
          maxWeight = wt;
          bestLabel = lbl;
        }
      }

      if (bestLabel !== labels.get(id)) {
        labels.set(id, bestLabel);
        changed = true;
      }
    }

    if (!changed) break;
  }

  // Remap labels to sequential 0, 1, 2...
  const labelMap = new Map<number, number>();
  let nextSeq = 0;
  const normalizedLabels = new Map<string, number>();

  for (const [nodeId, lbl] of labels) {
    if (!labelMap.has(lbl)) {
      labelMap.set(lbl, nextSeq++);
    }
    normalizedLabels.set(nodeId, labelMap.get(lbl)!);
  }

  return normalizedLabels;
}

/**
 * Computes connected components using BFS traversal.
 */
export function findConnectedComponents(graph: SocialGraph): string[][] {
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const startId of graph.nodes) {
    if (visited.has(startId)) continue;

    const component: string[] = [];
    const queue: string[] = [startId];
    visited.add(startId);

    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);

      for (const neighbor of graph.getNeighbors(current)) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    components.push(component);
  }

  // Sort components by size descending
  components.sort((a, b) => b.length - a.length);
  return components;
}

/**
 * Computes average clustering coefficient of the network.
 */
export function calculateAverageClusteringCoefficient(graph: SocialGraph): number {
  const n = graph.nodes.size;
  if (n < 3) return 0;

  let totalCoeff = 0;
  let evaluated = 0;

  for (const id of graph.nodes) {
    const neighbors = graph.getNeighbors(id);
    const k = neighbors.length;
    if (k < 2) continue;

    let connectedPairs = 0;
    const maxPairs = (k * (k - 1)) / 2;

    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        if (graph.hasEdge(neighbors[i], neighbors[j]) || graph.hasEdge(neighbors[j], neighbors[i])) {
          connectedPairs++;
        }
      }
    }

    totalCoeff += connectedPairs / maxPairs;
    evaluated++;
  }

  return evaluated > 0 ? Math.round((totalCoeff / evaluated) * 1000) / 1000 : 0;
}

/**
 * Full network connectivity and structural diagnostic report.
 */
export function analyzeNetwork(graph: SocialGraph): NetworkAnalysisReport {
  const totalNodes = graph.nodes.size;
  const allEdges = graph.getAllEdges();
  const totalEdges = allEdges.length;

  const maxEdges = totalNodes > 1 ? totalNodes * (totalNodes - 1) : 1;
  const density = totalNodes > 1 ? Math.round((totalEdges / maxEdges) * 10000) / 10000 : 0;
  const averageDegree = totalNodes > 0 ? Math.round(((totalEdges * 2) / totalNodes) * 10) / 10 : 0;

  // Degrees
  const degrees = calculateDegreeMetrics(graph);
  let isolatedCount = 0;
  let weaklyConnectedCount = 0;

  for (const [, deg] of degrees) {
    if (deg.totalDegree === 0) isolatedCount++;
    else if (deg.totalDegree <= 2) weaklyConnectedCount++;
  }

  // PageRank influencers
  const pageRankMap = calculatePageRank(graph);
  const topInfluencers = Array.from(pageRankMap.entries())
    .map(([id, pagerank]) => ({
      id,
      pagerank,
      totalDegree: degrees.get(id)?.totalDegree || 0,
    }))
    .sort((a, b) => b.pagerank - a.pagerank)
    .slice(0, 10);

  // Communities
  const communityLabels = detectCommunities(graph);
  const communityGroups = new Map<number, string[]>();
  for (const [nodeId, commId] of communityLabels) {
    if (!communityGroups.has(commId)) {
      communityGroups.set(commId, []);
    }
    communityGroups.get(commId)!.push(nodeId);
  }

  const communities: CommunitySummary[] = Array.from(communityGroups.entries())
    .map(([id, memberIds]) => {
      // Calculate intra-community edge count
      const memberSet = new Set(memberIds);
      let internalEdges = 0;
      for (const mId of memberIds) {
        for (const targetId of graph.outgoing.get(mId)?.keys() || []) {
          if (memberSet.has(targetId)) internalEdges++;
        }
      }
      const maxIntra = memberIds.length > 1 ? memberIds.length * (memberIds.length - 1) : 1;
      const commDensity = Math.round((internalEdges / maxIntra) * 1000) / 1000;

      return {
        id,
        size: memberIds.length,
        memberIds,
        density: commDensity,
      };
    })
    .sort((a, b) => b.size - a.size);

  // Connected components
  const components = findConnectedComponents(graph);
  const largestComponentSize = components.length > 0 ? components[0].length : 0;
  const largestComponentRatio =
    totalNodes > 0 ? Math.round((largestComponentSize / totalNodes) * 1000) / 1000 : 0;

  // Clustering
  const averageClusteringCoefficient = calculateAverageClusteringCoefficient(graph);

  return {
    totalNodes,
    totalEdges,
    density,
    averageDegree,
    isolatedNodesCount: isolatedCount,
    weaklyConnectedCount,
    connectedComponentsCount: components.length,
    largestComponentSize,
    largestComponentRatio,
    averageClusteringCoefficient,
    communitiesCount: communities.length,
    topInfluencers,
    communities,
  };
}
