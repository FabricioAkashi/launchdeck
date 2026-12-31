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
  const offsetX = 16 + (seed % 60);
  const offsetY = 14 + ((seed >> 4) % 50);

  return (
    <div
      className={`relative overflow-hidden select-none ${className}`}
      style={{
        background: `linear-gradient(${angle}deg, #16161A 0%, #1F1F25 54%, #111113 100%)`
      }}
    >
      <div
        className="absolute inset-0 opacity-25 pointer-events-none"
        style={{
          background: `radial-gradient(circle at ${offsetX}% ${offsetY}%, ${accent} 0%, transparent 62%)`
        }}
      />

      <svg
        className="absolute inset-0 w-full h-full opacity-[0.1] pointer-events-none"
        viewBox="0 0 400 240"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line x1="0" y1={40 + (seed % 80)} x2="400" y2={140 + (seed % 60)} stroke={accent} strokeWidth="1" />
        <line x1={80 + (seed % 140)} y1="0" x2={220 + (seed % 140)} y2="240" stroke="#9297A3" strokeWidth="1" />
        <rect
          x={260 + (seed % 70)}
          y={24 + (seed % 50)}
          width="72"
          height="72"
          rx="10"
          fill="none"
          stroke={accent}
          strokeWidth="1"
        />
      </svg>

      {variant === 'card' && (
        <div className="relative z-10 h-full w-full p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center justify-center w-8 h-8 rounded-[9px] text-xs font-bold tracking-tight"
              style={{
                backgroundColor: 'rgba(17,17,19,0.75)',
                color: accent
              }}
            >
              {getInitials(project.name)}
            </span>
            <span className="text-[11px] font-mono text-[#9297A3] bg-[#111113]/75 px-2 py-0.5 rounded-full">
              {project.techStack[0] ?? KIND_LABEL[project.kind]}
            </span>
          </div>

          <div>
            <div className="text-base font-semibold text-[#EAECEF] leading-snug line-clamp-2 tracking-tight">
              {project.name}
            </div>
            {project.aiTools.length > 0 && (
              <div className="mt-1 text-[11px] text-[#9297A3] truncate">
                {project.aiTools.slice(0, 2).join(' · ')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
