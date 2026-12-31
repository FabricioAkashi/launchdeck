import React, { useEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { AddProjectModal } from './components/AddProjectModal';
import { CommandPalette } from './components/CommandPalette';
import { HomeShelf } from './components/HomeShelf';
import { ProjectDetail } from './components/ProjectDetail';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useLauncherStore } from './store/useLauncherStore';

export default function App() {
  const {
    bootstrap,
    projects,
    selectedProjectId,
    selectProject,
    applyRunningStates,
    appendLogs,
    setUpdateStatus,
    refreshProjects,
    setCommandPaletteOpen,
    toasts,
    dismissToast
  } = useLauncherStore();

  useEffect(() => {
    void bootstrap();

    const offState = window.launchdeck.onProcessStateChange((states) => {
      applyRunningStates(states);
    });
    const offLogs = window.launchdeck.onProcessLogs((entries) => {
      appendLogs(entries);
    });
    const offProjects = window.launchdeck.onProjectsChanged(() => {
      void refreshProjects();
    });
    const offTray = window.launchdeck.onTrayNavigate((projectId) => {
      selectProject(projectId);
    });
    const offUpdate = window.launchdeck.onUpdateStatus((status) => {
      setUpdateStatus(status);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      offState();
      offLogs();
      offProjects();
      offTray();
      offUpdate();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    bootstrap,
    applyRunningStates,
    appendLogs,
    setUpdateStatus,
    refreshProjects,
    selectProject,
    setCommandPaletteOpen
  ]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B0E13] text-[#F1F5F9] overflow-hidden">
      <TopBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />
        <main className="flex-1 min-w-0 h-full overflow-y-auto bg-[#0B0E13]">
          {selectedProject ? <ProjectDetail project={selectedProject} /> : <HomeShelf />}
        </main>
      </div>

      {/* Modals */}
      <AddProjectModal />
      <SettingsModal />
      <CommandPalette />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-lg px-3.5 py-2.5 text-xs border shadow-xl flex items-center justify-between gap-3 ${
                toast.tone === 'error'
                  ? 'bg-red-950/95 border-red-500/50 text-red-100'
                  : toast.tone === 'success'
                    ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                    : 'bg-[#161C26] border-[#334155] text-slate-100'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-current opacity-60 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
