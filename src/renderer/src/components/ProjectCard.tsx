import React from 'react';
import { Clock, Globe, Play, Square, Star } from 'lucide-react';
import type { Project, RunningProjectState } from '@shared/types';
import { useLauncherStore } from '../store/useLauncherStore';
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
  const openProjectContextMenu = useLauncherStore((s) => s.openProjectContextMenu);
  const isRunning = Boolean(runningState);
  const coverSrc = assetUrl(project.coverImage);
  const statusMeta = STATUS_META[project.status];
  const hasUnreadSync =
    project.lastAgentSyncAt !== null &&
    (project.lastViewedAt === null || project.lastAgentSyncAt > project.lastViewedAt);

  return (
    <article
      onContextMenu={(e) => {
        e.preventDefault();
        openProjectContextMenu(project.id, e.clientX, e.clientY);
      }}
      className={`group relative rounded-[14px] overflow-hidden bg-[#202026] hover:bg-[#25252C] hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-12px_rgba(0,0,0,0.65)] transition-all duration-200 ease-out flex flex-col ${
        isRunning ? 'ring-1 ring-[#3FB984]/50' : ''
      }`}
    >
      {/* Cover media region (16:10) */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#111113]">
        <button
          type="button"
          onClick={onSelect}
          className="w-full h-full block text-left"
          aria-label={`Open ${project.name}`}
        >
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={`${project.name} cover`}
              className="w-full h-full object-cover group-hover:scale-[1.035] transition-transform duration-300 ease-out"
            />
          ) : (
            <ProceduralCover project={project} variant="card" className="w-full h-full" />
          )}
        </button>

        {/* Top-left running badge */}
        {isRunning && (
          <div className="absolute top-2.5 left-2.5 pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#111113]/85 backdrop-blur-sm text-[11px] font-mono text-[#3FB984]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#3FB984]" aria-hidden="true" />
            Running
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
          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center bg-[#111113]/80 backdrop-blur-sm transition-opacity ${
            project.favorite
              ? 'text-[#E5A93B] opacity-100'
              : 'text-[#9297A3] hover:text-[#E5A93B] opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${project.favorite ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>

        {/* Bottom-right Quick Run / Stop floating button */}
        <div
          className={`absolute bottom-2.5 right-2.5 transition-all duration-200 ease-out ${
            isRunning
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 focus-within:opacity-100 focus-within:translate-y-0'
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
              className="ld-press h-8 px-3 rounded-[10px] bg-[#E05252] hover:bg-[#EA6262] text-[#111113] text-xs font-semibold flex items-center gap-1.5 shadow-lg"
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
              aria-label={`Run ${project.name}`}
              className="ld-press h-8 px-3.5 rounded-[10px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] text-xs font-semibold flex items-center gap-1.5 shadow-lg"
            >
              {project.kind === 'url' || project.launchTarget === 'url' ? (
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              )}
              Run
            </button>
          )}
        </div>
      </div>

      {/* Card Footer Metadata */}
      <button
        type="button"
        onClick={onSelect}
        className="p-3.5 text-left flex-1 flex flex-col justify-between gap-2.5"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {hasUnreadSync && (
                <span
                  title="Updated by agent"
                  aria-label="Updated by agent"
                  className="w-2 h-2 rounded-full bg-[#E07A38] shrink-0"
                />
              )}
              <h3 className="text-[13.5px] font-semibold text-[#EAECEF] truncate leading-tight">
                {project.name}
              </h3>
            </div>
            <span
              className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium ${statusMeta.bg} ${statusMeta.text}`}
            >
              {statusMeta.label}
            </span>
          </div>

          {project.description && (
            <p className="mt-1 text-xs text-[#9297A3] line-clamp-1">{project.description}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#646975] pt-2 border-t border-white/[0.05]">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            {project.aiTools.length > 0 ? (
              <span className="truncate text-[#9297A3]">{project.aiTools[0]}</span>
            ) : project.techStack.length > 0 ? (
              <span className="truncate">{project.techStack.slice(0, 2).join(' · ')}</span>
            ) : (
              <span>Uncategorized</span>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 text-[#646975]">
            {project.totalPlaySeconds > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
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
