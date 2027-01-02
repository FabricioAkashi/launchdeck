import React, { useEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { AddProjectModal } from './components/AddProjectModal';
import { CommandPalette } from './components/CommandPalette';
import { GuideModal } from './components/GuideModal';
import { HomeShelf } from './components/HomeShelf';
import { ProjectContextMenu } from './components/ProjectContextMenu';
import { ProjectDetail } from './components/ProjectDetail';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { WhatsNewModal } from './components/WhatsNewModal';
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
    setSettingsModalOpen,
    setLiveAgentState,
    appendLiveAgentDelta,
    upsertConversation,
    upsertMessage,
    setWhatsNewOpen,
    initialized,
    appVersion,
    settings,
    releaseHistory,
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
      void useLauncherStore.getState().refreshSuggestionCount();
    });
    const offTray = window.launchdeck.onTrayNavigate((projectId) => {
      selectProject(projectId);
    });
    const offUpdate = window.launchdeck.onUpdateStatus((status) => {
      setUpdateStatus(status);
    });
    const offLiveDelta = window.launchdeck.onLiveAgentDelta((projectId, delta, conversationId, messageId) =>
      appendLiveAgentDelta(projectId, delta, conversationId, messageId)
    );
    const offLiveState = window.launchdeck.onLiveAgentState((state) => setLiveAgentState(state));
    const offConvUpdated = window.launchdeck.onAgentConversationUpdated((conversation) =>
      upsertConversation(conversation)
    );
    const offMsgUpdated = window.launchdeck.onAgentMessageUpdated((message) =>
      upsertMessage(message)
    );

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        const isOpen = useLauncherStore.getState().settingsModalOpen;
        setSettingsModalOpen(!isOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      offState();
      offLogs();
      offProjects();
      offTray();
      offUpdate();
      offLiveDelta();
      offLiveState();
      offConvUpdated();
      offMsgUpdated();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    bootstrap,
    applyRunningStates,
    appendLogs,
    setUpdateStatus,
    setLiveAgentState,
    appendLiveAgentDelta,
    upsertConversation,
    upsertMessage,
    refreshProjects,
    selectProject,
    setCommandPaletteOpen,
    setSettingsModalOpen
  ]);

  useEffect(() => {
    if (!initialized || !appVersion || !releaseHistory.length) return;
    if (settings.lastSeenReleaseVersion !== `v${appVersion}`) setWhatsNewOpen(true);
  }, [initialized, appVersion, settings.lastSeenReleaseVersion, releaseHistory.length, setWhatsNewOpen]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#111113] text-[#EAECEF] overflow-hidden">
      <TopBar />

      <div className="flex-1 flex min-h-0 overflow-hidden px-2.5 pb-2.5 gap-2.5">
        <Sidebar />
        <main className="flex-1 min-w-0 h-full overflow-hidden">
          {selectedProject ? (
            <ProjectDetail key={selectedProject.id} project={selectedProject} />
          ) : (
            <div key="home-shelf" className="h-full rounded-[14px] bg-[#19191D] overflow-y-auto ld-enter-stage">
              <HomeShelf />
            </div>
          )}
        </main>
      </div>

      {/* Modals & Context Menu */}
      <AddProjectModal />
      <SettingsModal />
      <GuideModal />
      <CommandPalette />
      <ProjectContextMenu />
      <WhatsNewModal />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`ld-enter-toast rounded-[12px] px-3.5 py-2.5 text-xs shadow-2xl flex items-center justify-between gap-3 border border-white/[0.06] ${
                toast.tone === 'error'
                  ? 'bg-[#2A191B] text-[#F9B4B4]'
                  : toast.tone === 'success'
                    ? 'bg-[#172821] text-[#A8ECCE]'
                    : 'bg-[#25252C] text-[#EAECEF]'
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
