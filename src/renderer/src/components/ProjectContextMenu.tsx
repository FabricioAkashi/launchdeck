import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Code2,
  Copy,
  ExternalLink,
  EyeOff,
  FolderOpen,
  Globe,
  MessageSquare,
  Play,
  RotateCw,
  Settings,
  Square,
  Star,
  Terminal,
  Trash2
} from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';

export const ProjectContextMenu: React.FC = () => {
  const {
    projectContextMenu,
    closeProjectContextMenu,
    projects,
    runningStates,
    externalTools,
    launchProject,
    stopProject,
    restartProject,
    selectProject,
    toggleFavorite,
    refreshProjects,
    pushToast
  } = useLauncherStore();

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  const project = projectContextMenu
    ? projects.find((p) => p.id === projectContextMenu.projectId) ?? null
    : null;

  useLayoutEffect(() => {
    if (!projectContextMenu) return;
    const menuEl = menuRef.current;
    const width = menuEl?.offsetWidth ?? 224;
    const height = menuEl?.offsetHeight ?? 320;
    const pad = 10;
    const left = Math.max(pad, Math.min(projectContextMenu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(projectContextMenu.y, window.innerHeight - height - pad));
    setPos({ left, top });
  }, [projectContextMenu]);

  useEffect(() => {
    if (!projectContextMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeProjectContextMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeProjectContextMenu();
    };
    const onBlur = () => closeProjectContextMenu();
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [projectContextMenu, closeProjectContextMenu]);

  if (!projectContextMenu || !project) return null;

  const running = runningStates[project.id];
  const isRunning = Boolean(running);
  const liveUrl = running?.detectedUrls[0] ?? project.url;
  const primaryIde = externalTools.find(
    (t) => t.detected && t.commandOrPath && t.id !== 'terminal'
  );

  const runAndClose = (fn: () => void | Promise<void>) => {
    closeProjectContextMenu();
    void fn();
  };

  const itemClass =
    'w-full px-2.5 py-1.5 rounded-[8px] text-left text-xs text-[#EAECEF] hover:bg-[#2E2E37] flex items-center gap-2.5 transition-colors';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`${project.name} actions`}
      style={{ left: pos.left, top: pos.top }}
      className="ld-enter-popover fixed z-50 w-56 rounded-[12px] bg-[#202026] border border-white/[0.08] shadow-2xl p-1.5 select-none"
    >
      <div className="px-2.5 py-1 mb-1 border-b border-white/[0.06]">
        <div className="text-[11px] font-semibold text-[#EAECEF] truncate">{project.name}</div>
      </div>

      {/* Run / Stop / Restart */}
      {isRunning ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => runAndClose(() => stopProject(project.id))}
            className="w-full px-2.5 py-1.5 rounded-[8px] text-left text-xs text-[#F9B4B4] hover:bg-[#E05252]/20 flex items-center gap-2.5 transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current text-[#E05252]" aria-hidden="true" />
            Stop
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => runAndClose(() => restartProject(project.id))}
            className={itemClass}
          >
            <RotateCw className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
            Restart
          </button>
        </>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAndClose(() => launchProject(project.id))}
          className="w-full px-2.5 py-1.5 rounded-[8px] text-left text-xs text-[#EA8949] hover:bg-[#E07A38]/18 font-medium flex items-center gap-2.5 transition-colors"
        >
          {project.kind === 'url' || project.launchTarget === 'url' ? (
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          )}
          Run
        </button>
      )}

      {liveUrl && (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAndClose(() => window.launchdeck.openUrl(liveUrl))}
          className={itemClass}
        >
          <ExternalLink className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
          Open Live URL
        </button>
      )}

      <div className="my-1 h-px bg-white/[0.06]" />

      {/* IDE / Explorer / Copy */}
      {project.rootPath && primaryIde && (
        <button
          type="button"
          role="menuitem"
          onClick={() =>
            runAndClose(async () => {
              try {
                await window.launchdeck.openInTool(primaryIde.id, project.rootPath!);
              } catch (err) {
                pushToast(err instanceof Error ? err.message : String(err), 'error');
              }
            })
          }
          className={itemClass}
        >
          <Code2 className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
          Open in {primaryIde.name}
        </button>
      )}

      {project.rootPath && (
        <button
          type="button"
          role="menuitem"
          onClick={() => runAndClose(() => window.launchdeck.openFolder(project.rootPath!))}
          className={itemClass}
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
          Open Folder
        </button>
      )}

      {project.rootPath && (
        <button
          type="button"
          role="menuitem"
          onClick={() =>
            runAndClose(async () => {
              await navigator.clipboard.writeText(project.rootPath!);
              pushToast('Copied project path.', 'info');
            })
          }
          className={itemClass}
        >
          <Copy className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
          Copy Path
        </button>
      )}

      {liveUrl && (
        <button
          type="button"
          role="menuitem"
          onClick={() =>
            runAndClose(async () => {
              await navigator.clipboard.writeText(liveUrl);
              pushToast('Copied URL.', 'info');
            })
          }
          className={itemClass}
        >
          <Copy className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
          Copy URL
        </button>
      )}

      <div className="my-1 h-px bg-white/[0.06]" />

      {/* Direct Tab Navigation & Favorite */}
      <button
        type="button"
        role="menuitem"
        onClick={() => runAndClose(() => selectProject(project.id, 'logs'))}
        className={itemClass}
      >
        <Terminal className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
        View Logs
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => runAndClose(() => selectProject(project.id, 'chat'))}
        className={itemClass}
      >
        <MessageSquare className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
        Open Chat
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => runAndClose(() => selectProject(project.id, 'config'))}
        className={itemClass}
      >
        <Settings className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
        Configure
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => runAndClose(() => toggleFavorite(project))}
        className={itemClass}
      >
        <Star
          className={`w-3.5 h-3.5 ${
            project.favorite ? 'text-[#E5A93B] fill-current' : 'text-[#9297A3]'
          }`}
          aria-hidden="true"
        />
        {project.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
      </button>

      <div className="my-1 h-px bg-white/[0.06]" />

      <button
        type="button"
        role="menuitem"
        onClick={() =>
          runAndClose(async () => {
            await window.launchdeck.updateProject(project.id, { hidden: true });
            await refreshProjects();
            pushToast(`Hidden "${project.name}".`, 'info');
          })
        }
        className={itemClass}
      >
        <EyeOff className="w-3.5 h-3.5 text-[#9297A3]" aria-hidden="true" />
        Hide Project
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() =>
          runAndClose(async () => {
            await window.launchdeck.deleteProject(project.id);
            await refreshProjects();
            pushToast(`Removed "${project.name}" from Launchdeck.`, 'info');
          })
        }
        className="w-full px-2.5 py-1.5 rounded-[8px] text-left text-xs text-[#F9B4B4] hover:bg-[#E05252]/20 flex items-center gap-2.5 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5 text-[#E05252]" aria-hidden="true" />
        Remove from Launchdeck
      </button>
    </div>
  );
};
