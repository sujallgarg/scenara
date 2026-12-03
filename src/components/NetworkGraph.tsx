'use client';

import React, { useState, useEffect, useRef } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Maximize2, Users, Share2, Activity, Sparkles } from 'lucide-react';
import { useAppStore } from '@/lib/store';

interface Node {
  id: string;
  name: string;
  role: string;
  archetype: string;
  influence: number;
  sentiment: number;
  community: number;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
}

interface Edge {
  source: string;
  target: string;
  type: string;
  trust: number;
}

interface NetworkGraphProps {
  agents: Array<{
    id: string;
    name: string;
    role: string;
    archetype: string;
    avatarSeed: string;
    influenceScore: number;
    currentSentiment: number;
    currentStance: string;
    stubbornness: number;
    beliefs: string[];
  }>;
  relationships: Array<{
    sourceAgentId: string;
    targetAgentId: string;
    relationshipType: string;
    trustScore: number;
  }>;
}

export default function NetworkGraph({ agents, relationships }: NetworkGraphProps) {
  const { setInspectingAgent } = useAppStore();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Compute graph nodes positioned in community orbits
  const communityColors = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#64748b'];

  const nodes: Node[] = agents.map((a, i) => {
    const community = i % 4;
    // Generate cluster centers
    const angle = (community / 4) * Math.PI * 2;
    const clusterCenterX = 350 + Math.cos(angle) * 160;
    const clusterCenterY = 250 + Math.sin(angle) * 140;

    const jitterAngle = (i * 1.618) * Math.PI * 2;
    const jitterDist = 30 + (i % 7) * 9;

    return {
      id: a.id,
      name: a.name,
      role: a.role,
      archetype: a.archetype,
      influence: a.influenceScore,
      sentiment: a.currentSentiment,
      community,
      x: clusterCenterX + Math.cos(jitterAngle) * jitterDist,
      y: clusterCenterY + Math.sin(jitterAngle) * jitterDist,
    };
  });

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Connected edges to selected or hovered node
  const activeNodeId = selectedNodeId || hoveredNodeId;
  const connectedNodeIds = new Set<string>();
  if (activeNodeId) {
    connectedNodeIds.add(activeNodeId);
    for (const r of relationships) {
      if (r.sourceAgentId === activeNodeId) connectedNodeIds.add(r.targetAgentId);
      if (r.targetAgentId === activeNodeId) connectedNodeIds.add(r.sourceAgentId);
    }
  }

  const topInfluencers = [...agents].sort((a, b) => b.influenceScore - a.influenceScore).slice(0, 4);

  return (
    <div className="flex flex-col lg:flex-row h-full w-full bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
      {/* Interactive Visual Graph Canvas */}
      <div ref={containerRef} className="flex-1 relative bg-slate-50/50 min-h-[500px] overflow-hidden select-none">
        {/* Controls Toolbar */}
        <div className="absolute top-4 left-4 z-10 flex items-center gap-1.5 bg-white/90 backdrop-blur-md p-1.5 rounded-xl border border-slate-200 shadow-sm">
          <button
            onClick={() => setZoom((z) => Math.min(2.0, z + 0.15))}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            title="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.15))}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            title="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-slate-200 my-auto" />
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setSelectedNodeId(null);
            }}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            title="Reset view"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* SVG Drawing Canvas */}
        <svg
          className="w-full h-full cursor-grab active:cursor-grabbing"
          viewBox="0 0 700 500"
          style={{ transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`, transformOrigin: 'center' }}
        >
          {/* Cluster Background Halos */}
          {[0, 1, 2, 3].map((c) => {
            const angle = (c / 4) * Math.PI * 2;
            const cx = 350 + Math.cos(angle) * 160;
            const cy = 250 + Math.sin(angle) * 140;
            return (
              <circle
                key={`halo-${c}`}
                cx={cx}
                cy={cy}
                r={85}
                fill={communityColors[c]}
                fillOpacity="0.04"
                stroke={communityColors[c]}
                strokeOpacity="0.12"
                strokeDasharray="4 4"
              />
            );
          })}

          {/* Graph Links */}
          {relationships.map((rel, i) => {
            const src = nodeMap.get(rel.sourceAgentId);
            const tgt = nodeMap.get(rel.targetAgentId);
            if (!src || !tgt) return null;

            const isHighlighted = activeNodeId && (src.id === activeNodeId || tgt.id === activeNodeId);
            const isFaded = activeNodeId && !isHighlighted;

            return (
              <line
                key={`edge-${i}`}
                x1={src.x}
                y1={src.y}
                x2={tgt.x}
                y2={tgt.y}
                stroke={isHighlighted ? '#10b981' : '#cbd5e1'}
                strokeWidth={isHighlighted ? 2.5 : 1}
                strokeOpacity={isFaded ? 0.15 : isHighlighted ? 0.8 : 0.35}
                strokeDasharray={rel.relationshipType === 'ADVERSARY' ? '3 3' : undefined}
                className="transition-all duration-300"
              />
            );
          })}

          {/* Graph Nodes */}
          {nodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            const isConnected = !activeNodeId || connectedNodeIds.has(node.id);
            const radius = 6 + node.influence * 9;
            const color = communityColors[node.community % communityColors.length];

            return (
              <g
                key={`node-${node.id}`}
                transform={`translate(${node.x}, ${node.y})`}
                className="cursor-pointer transition-all duration-200"
                onClick={() => {
                  setSelectedNodeId(node.id);
                  const agent = agents.find((a) => a.id === node.id);
                  if (agent) {
                    setInspectingAgent({
                      ...agent,
                      baselineSentiment: agent.currentSentiment || 0,
                      demographics: { age: 28, location: 'Metro Region', occupation: agent.role },
                      psychometrics: { openness: 0.75, conscientiousness: 0.65, extraversion: 0.55 },
                      motivations: ['Equity', 'Operational stability'],
                      goals: ['Support viable policy solutions'],
                    });
                  }
                }}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                opacity={isConnected ? 1 : 0.25}
              >
                {/* Node Ring Indicator */}
                <circle
                  r={radius + 3}
                  fill="none"
                  stroke={isSelected ? '#059669' : color}
                  strokeWidth={isSelected ? 3 : 1.5}
                  strokeOpacity={isSelected ? 1 : 0.4}
                />
                {/* Node Core */}
                <circle
                  r={radius}
                  fill={color}
                  className="hover:scale-110 transition-transform"
                />
                {/* Node Name Label */}
                {(isSelected || hoveredNodeId === node.id || node.influence > 0.75) && (
                  <text
                    y={radius + 12}
                    textAnchor="middle"
                    className="text-[10px] font-semibold fill-slate-800 pointer-events-none drop-shadow-sm"
                  >
                    {node.name.split(' ')[0]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* Community Legend Pills */}
        <div className="absolute bottom-4 left-4 right-4 flex flex-wrap gap-2 pointer-events-none">
          <div className="bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-2 pointer-events-auto text-xs font-medium text-slate-600">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Community A (Civic Leaders)
          </div>
          <div className="bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-2 pointer-events-auto text-xs font-medium text-slate-600">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Community B (Industry Stakeholders)
          </div>
          <div className="bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-2 pointer-events-auto text-xs font-medium text-slate-600">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Community C (Commuter Coalition)
          </div>
        </div>
      </div>

      {/* Network Insights Drawer (Matching Reference Screenshot) */}
      <div className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-slate-200 p-6 flex flex-col justify-between bg-white">
        <div>
          <h3 className="text-sm font-bold text-slate-900 tracking-tight mb-4 flex items-center gap-2">
            <Share2 className="w-4 h-4 text-emerald-600" />
            Network Insights
          </h3>

          <div className="space-y-3 mb-6">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
              <span className="text-slate-500 flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-400" /> Total Agents
              </span>
              <span className="font-bold text-slate-900">{agents.length}</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
              <span className="text-slate-500 flex items-center gap-2">
                <Share2 className="w-4 h-4 text-slate-400" /> Social Connections
              </span>
              <span className="font-bold text-slate-900">{relationships.length}</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
              <span className="text-slate-500 flex items-center gap-2">
                <Activity className="w-4 h-4 text-slate-400" /> Average Degree
              </span>
              <span className="font-bold text-slate-900">
                {agents.length > 0 ? ((relationships.length * 2) / agents.length).toFixed(1) : '0'}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
              <span className="text-slate-500 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-slate-400" /> Modular Communities
              </span>
              <span className="font-bold text-slate-900">4</span>
            </div>
          </div>

          {/* Top Influencers */}
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">
            Top Network Influencers
          </h4>
          <div className="space-y-2.5">
            {topInfluencers.map((inf) => (
              <div
                key={inf.id}
                onClick={() => {
                  setInspectingAgent({
                    ...inf,
                    baselineSentiment: inf.currentSentiment || 0,
                    demographics: { age: 32, location: 'Downtown', occupation: inf.role },
                    psychometrics: { openness: 0.82, conscientiousness: 0.70, extraversion: 0.60 },
                    motivations: ['Civic impact', 'Fiscal responsibility'],
                    goals: ['Promote evidence-based policy'],
                  });
                }}
                className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-200 cursor-pointer transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center">
                    {inf.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{inf.name}</div>
                    <div className="text-[10px] text-slate-400 truncate max-w-[120px]">{inf.role}</div>
                  </div>
                </div>
                <div className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  {inf.influenceScore.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 text-[11px] text-slate-400">
          Click any agent node to inspect psychometrics, beliefs, and ties.
        </div>
      </div>
    </div>
  );
}
