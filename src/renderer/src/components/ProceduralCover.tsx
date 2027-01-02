import React from 'react';
import type { Project } from '@shared/types';
import { KIND_LABEL } from '../utils/format';

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getInitials(name: string): string {
  const words = name.trim().split(/[\s\-_]+/).filter(Boolean);
  if (words.length === 0) return 'LD';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export const ProceduralCover: React.FC<{
  project: Project;
  variant?: 'card' | 'hero';
  className?: string;
}> = ({ project, variant = 'card', className = '' }) => {
  const seed = hashString(project.id + project.name);
  const angle = 120 + (seed % 50);
  const accent = project.accentColor || '#E07A38';
  const offsetX = 18 + (seed % 56);
  const offsetY = 18 + ((seed >> 4) % 48);

  return (
    <div
      className={`relative overflow-hidden select-none ${className}`}
      style={{
        background: `linear-gradient(${angle}deg, #16161A 0%, #1F1F25 54%, #111113 100%)`
      }}
    >
      <div
        className="absolute inset-0 opacity-28 pointer-events-none"
        style={{
          background: `radial-gradient(circle at ${offsetX}% ${offsetY}%, ${accent} 0%, transparent 62%)`
        }}
      />

      <svg
        className="absolute inset-0 w-full h-full opacity-[0.11] pointer-events-none"
        viewBox="0 0 400 240"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line
          x1="0"
          y1={40 + (seed % 80)}
          x2="400"
          y2={140 + (seed % 60)}
          stroke={accent}
          strokeWidth="1"
        />
        <line
          x1={80 + (seed % 140)}
          y1="0"
          x2={220 + (seed % 140)}
          y2="240"
          stroke="#9297A3"
          strokeWidth="1"
        />
        <rect
          x={252 + (seed % 70)}
          y={28 + (seed % 46)}
          width="74"
          height="74"
          rx="12"
          fill="none"
          stroke={accent}
          strokeWidth="1"
        />
      </svg>

      {/* Clean graphic monogram & bottom-left stack badge (never collides with top Running/Star or bottom-right Run/Stop, and never duplicates the card title) */}
      {variant === 'card' && (
        <div className="relative z-10 h-full w-full p-3.5 flex flex-col justify-end">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span
              className="inline-flex items-center justify-center w-12 h-12 rounded-[13px] text-base font-bold tracking-tight border border-white/[0.06] shadow-lg"
              style={{
                backgroundColor: 'rgba(17,17,19,0.72)',
                color: accent
              }}
            >
              {getInitials(project.name)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pr-20">
            <span className="text-[10.5px] font-mono text-[#C8CCD6] bg-[#111113]/75 px-2 py-0.5 rounded-full truncate">
              {project.techStack[0] ?? KIND_LABEL[project.kind]}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
