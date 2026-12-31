import React from 'react';
import { Clock, ExternalLink, Play, Square, Star } from 'lucide-react';
import type { Project, RunningProjectState } from '@shared/types';
import { assetUrl, formatPlaytime, formatRelativeDate, STATUS_META } from '../utils/format';
import { ProceduralCover } from './ProceduralCover';

interface ProjectCardProps {
  project: Project;
  runningState?: RunningProjectState;
  onSelect: () => void;
  onLaunch: () => void;
  onStop: () => void;
  onToggleFavorite: () => void;
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  runningState,
  onSelect,
  onLaunch,
  onStop,
  onToggleFavorite
}) => {
  const isRunning = Boolean(runningState);
  const coverSrc = assetUrl(project.coverImage);
  const statusMeta = STATUS_META[project.status];

  return (
    <article
      className={`group relative rounded-lg overflow-hidden bg-[#161C26] border transition-all duration-150 flex flex-col ${
        isRunning
          ? 'border-emerald-500/60 shadow-[0_0_0_1px_rgba(16,185,129,0.2)]'
          : 'border-[#242E3F] hover:border-[#334155]'
      }`}
    >
      {/* Cover media region (16:10) */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0B0E13]">
        <button
          type="button"
          onClick={onSelect}
          className="w-full h-full block text-left focus-visible:outline-none"
          aria-label={`Open ${project.name}`}
        >
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={`${project.name} cover`}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          ) : (
            <ProceduralCover project={project} variant="card" className="w-full h-full" />
          )}
        </button>

        {/* Top-left running badge (real state only) */}
        {isRunning && (
          <div className="absolute top-2.5 left-2.5 pointer-events-none inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0B0E13]/90 border border-emerald-500/50 text-[11px] font-mono text-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            RUNNING
          </div>
        )}

        {/* Top-right favorite button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          aria-label={project.favorite ? 'Remove from favorites' : 'Add to favorites'}
          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-md flex items-center justify-center bg-[#0B0E13]/85 border border-[#242E3F] transition-opacity ${
            project.favorite
              ? 'text-amber-400 opacity-100'
              : 'text-slate-400 hover:text-amber-300 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${project.favorite ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>

        {/* Bottom-right Quick Play / Stop floating button */}
        <div
          className={`absolute bottom-2.5 right-2.5 transition-opacity ${
            isRunning ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
          }`}
        >
          {isRunning ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStop();
              }}
              aria-label={`Stop ${project.name}`}
              className="h-8 px-3 rounded-md bg-red-500 hover:bg-red-400 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md"
            >
              <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLaunch();
              }}
              aria-label={project.kind === 'url' ? `Open ${project.name}` : `Play ${project.name}`}
              className="h-8 px-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#04130D] text-xs font-semibold flex items-center gap-1.5 shadow-md"
            >
              {project.kind === 'url' ? (
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              )}
              {project.kind === 'url' ? 'Open' : 'Play'}
            </button>
          )}
        </div>
      </div>

      {/* Card Footer Metadata */}
      <button
        type="button"
        onClick={onSelect}
        className="p-3 text-left flex-1 flex flex-col justify-between gap-2 hover:bg-[#1C2431]/60 transition-colors"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100 truncate leading-tight">
              {project.name}
            </h3>
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium border ${statusMeta.bg} ${statusMeta.text} ${statusMeta.border}`}
            >
              {statusMeta.label}
            </span>
          </div>

          {project.description && (
            <p className="mt-1 text-xs text-slate-400 line-clamp-1">{project.description}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-[#242E3F]/70">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            {project.aiTools.length > 0 ? (
              <span className="truncate text-slate-300">{project.aiTools[0]}</span>
            ) : project.techStack.length > 0 ? (
              <span className="truncate">{project.techStack.slice(0, 2).join(' · ')}</span>
            ) : (
              <span className="text-slate-500">Uncategorized</span>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 text-slate-400">
            {project.totalPlaySeconds > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-500" aria-hidden="true" />
                {formatPlaytime(project.totalPlaySeconds)}
              </span>
            )}
            {project.lastPlayedAt && <span>{formatRelativeDate(project.lastPlayedAt)}</span>}
          </div>
        </div>
      </button>
    </article>
  );
};
