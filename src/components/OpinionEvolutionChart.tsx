'use client';

import React from 'react';

interface RoundSentimentPoint {
  round: string; // "R1", "R2", ...
  supportive: number; // e.g. 34%
  neutral: number; // e.g. 36%
  opposed: number; // e.g. 30%
}

interface OpinionEvolutionChartProps {
  data?: RoundSentimentPoint[];
  className?: string;
}

export default function OpinionEvolutionChart({
  data,
  className = '',
}: OpinionEvolutionChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className={`w-full py-12 flex flex-col items-center justify-center text-center text-slate-400 space-y-2 ${className}`}>
        <p className="text-xs font-medium text-slate-500">No round sentiment trajectory available</p>
        <p className="text-[11px] text-slate-400 max-w-sm">
          Opinion evolution curves are generated as multi-round agent interactions progress.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 240;
  const padding = { top: 20, right: 30, bottom: 35, left: 45 };

  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  const pointsCount = data.length;
  const getX = (idx: number) => padding.left + (idx / (pointsCount - 1)) * chartWidth;
  const getY = (val: number) => padding.top + (1 - val / 100) * chartHeight;

  // Build SVG path strings
  const supportPath = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(d.supportive)}`)
    .join(' ');
  const neutralPath = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(d.neutral)}`)
    .join(' ');
  const opposedPath = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i)} ${getY(d.opposed)}`)
    .join(' ');

  return (
    <div className={`w-full flex flex-col ${className}`}>
      {/* Legend */}
      <div className="flex items-center gap-6 mb-4 text-xs font-semibold text-slate-600">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          <span>Support</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
          <span>Neutral</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
          <span>Oppose</span>
        </div>
      </div>

      {/* SVG Line Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[500px]"
          fill="none"
        >
          {/* Horizontal Grid Lines */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = getY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padding.left}
                  y1={y}
                  x2={width - padding.right}
                  y2={y}
                  stroke="#f1f5f9"
                  strokeWidth="1"
                />
                <text
                  x={padding.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="text-[10px] fill-slate-400 font-medium"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Lines */}
          <path
            d={supportPath}
            stroke="#10b981"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={neutralPath}
            stroke="#94a3b8"
            strokeWidth="2"
            strokeDasharray="4 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={opposedPath}
            stroke="#f43f5e"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Dots on points */}
          {data.map((d, i) => (
            <g key={i}>
              {/* Support dot */}
              <circle
                cx={getX(i)}
                cy={getY(d.supportive)}
                r="4"
                fill="#ffffff"
                stroke="#10b981"
                strokeWidth="2"
              />
              {/* Neutral dot */}
              <circle
                cx={getX(i)}
                cy={getY(d.neutral)}
                r="3.5"
                fill="#ffffff"
                stroke="#94a3b8"
                strokeWidth="1.5"
              />
              {/* Oppose dot */}
              <circle
                cx={getX(i)}
                cy={getY(d.opposed)}
                r="4"
                fill="#ffffff"
                stroke="#f43f5e"
                strokeWidth="2"
              />
              {/* X Axis Label */}
              <text
                x={getX(i)}
                y={height - 10}
                textAnchor="middle"
                className="text-[11px] fill-slate-500 font-semibold"
              >
                {d.round}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

