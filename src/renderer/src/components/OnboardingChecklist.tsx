import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderPlus,
  RefreshCw,
  X
} from 'lucide-react';
import { useLauncherStore } from '../store/useLauncherStore';

const AGY_INSTALL_CMD = 'irm https://antigravity.google/cli/install.ps1 | iex';

export const OnboardingChecklist: React.FC = () => {
  const {
    projects,
    settings,
    agentAvailable,
    agentPath,
    agentUsage,
    hasSyncEvents,
    refreshAgentAvailability,
    refreshAgentUsage,
    refreshHasSyncEvents,
    refreshToolsAndSettings,
    setAddModalOpen,
    setSettingsModalOpen,
    openGuide,
    pushToast
  } = useLauncherStore();

  const [collapsed, setCollapsed] = useState(false);
  const [checkingCli, setCheckingCli] = useState(false);
  const [copiedInstall, setCopiedInstall] = useState(false);

  useEffect(() => {
    void refreshHasSyncEvents();
  }, [refreshHasSyncEvents]);

  if (settings.onboardingDismissed) return null;

  const skipped = new Set(settings.onboardingSkippedSteps ?? []);

  const step1Done = projects.length > 0;
  const step2Done = agentAvailable;
  const step3Done =
    settings.onboardingCompletedPreview || projects.some((p) => p.launchCount > 0);
  const step4Done = hasSyncEvents || skipped.has('mcp');

  const steps = [
    {
      id: 'add_project',
      title: 'Scan a folder & add a project',
      done: step1Done,
      optional: false,
      detail: step1Done
        ? `${projects.length} ${projects.length === 1 ? 'project' : 'projects'} in library.`
        : 'Add a watched folder or import from Suggestions.'
    },
    {
      id: 'verify_agy',
      title: 'Verify agy CLI',
      done: step2Done,
      optional: false,
      detail: step2Done
        ? agentUsage?.supported
          ? 'Detected & authenticated for Live Chat.'
          : `Detected at ${agentPath ?? 'PATH'}.`
        : 'Required for persistent Live Chat threads inside Launchdeck.'
    },
    {
      id: 'run_preview',
      title: 'Run & Preview locally',
      done: step3Done,
      optional: false,
      detail: step3Done
        ? 'Local runner verified.'
        : 'Hit RUN on a project and flip Live Preview to Local.'
    },
    {
      id: 'mcp',
      title: 'Connect external agents (MCP)',
      done: step4Done,
      optional: true,
      detail: hasSyncEvents
        ? 'External agent sync active.'
        : skipped.has('mcp')
          ? 'Skipped — enable anytime from the Guide.'
          : 'Let Antigravity IDE or CLI sync cards and cover art over localhost.'
    }
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const allDone = completedCount === steps.length;

  const handleDismiss = async () => {
    await window.launchdeck.updateSettings({ onboardingDismissed: true });
    await refreshToolsAndSettings();
  };

  const handleSkipMcp = async () => {
    const next = Array.from(new Set([...(settings.onboardingSkippedSteps ?? []), 'mcp']));
    await window.launchdeck.updateSettings({ onboardingSkippedSteps: next });
    await refreshToolsAndSettings();
  };

  const handleRecheckAgy = async () => {
    setCheckingCli(true);
    try {
      await refreshAgentAvailability();
      await refreshAgentUsage();
      const available = useLauncherStore.getState().agentAvailable;
      pushToast(
        available
          ? 'Antigravity CLI detected.'
          : 'agy CLI still not found in PATH. You can set a custom path in Settings → Live Agent.',
        available ? 'success' : 'info'
      );
    } finally {
      setCheckingCli(false);
    }
  };

  const handleCopyInstall = async () => {
    await navigator.clipboard.writeText(AGY_INSTALL_CMD);
    setCopiedInstall(true);
    pushToast('Copied agy CLI install command.', 'success');
    setTimeout(() => setCopiedInstall(false), 1800);
  };

  return (
    <section
      aria-label="Getting Started"
      className="rounded-[14px] bg-[#202026] border border-white/[0.06] overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          className="flex items-center gap-3 min-w-0 text-left flex-1"
        >
          <span className="text-xs font-semibold text-[#EAECEF]">Getting Started</span>
          <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-[#19191D] text-[#9297A3]">
            {completedCount}/{steps.length} complete
          </span>
          <div className="hidden sm:block w-24 h-1.5 rounded-full bg-[#111113] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${(completedCount / steps.length) * 100}%`,
                backgroundColor: allDone ? '#3FB984' : '#E07A38'
              }}
            />
          </div>
          {collapsed ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#646975]" aria-hidden="true" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-[#646975]" aria-hidden="true" />
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openGuide('discovery')}
            className="h-7 px-2.5 rounded-[8px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] inline-flex items-center gap-1.5"
          >
            <BookOpen className="w-3 h-3 text-[#E07A38]" aria-hidden="true" />
            Open Guide
          </button>
          <button
            type="button"
            onClick={() => void handleDismiss()}
            title="Dismiss Getting Started checklist"
            aria-label="Dismiss Getting Started checklist"
            className="h-7 w-7 rounded-[8px] hover:bg-[#25252C] text-[#646975] hover:text-[#EAECEF] flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expandable 4-Step Grid */}
      {!collapsed && (
        <div className="px-4 pb-4 pt-1 border-t border-white/[0.045] grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {steps.map((step, index) => (
            <div
              key={step.id}
              className={`rounded-[11px] px-3.5 py-2.5 flex flex-col justify-between gap-2 transition-colors ${
                step.done ? 'bg-[#19191D]/70' : 'bg-[#19191D]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-mono shrink-0 ${
                    step.done
                      ? 'bg-[#3FB984]/20 text-[#3FB984]'
                      : 'bg-[#25252C] text-[#9297A3]'
                  }`}
                >
                  {step.done ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-xs font-medium ${
                        step.done ? 'text-[#9297A3] line-through' : 'text-[#EAECEF]'
                      }`}
                    >
                      {step.title}
                    </span>
                    {step.optional && !step.done && (
                      <span className="text-[10px] text-[#646975]">Optional</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#646975] leading-snug">{step.detail}</p>
                </div>
              </div>

              {!step.done && (
                <div className="pl-6 flex flex-wrap items-center gap-1.5">
                  {step.id === 'add_project' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setAddModalOpen(true)}
                        className="h-7 px-2.5 rounded-[7px] bg-[#E07A38] hover:bg-[#EA8949] text-[#111113] font-semibold text-[11px] inline-flex items-center gap-1"
                      >
                        <FolderPlus className="w-3 h-3" aria-hidden="true" />
                        Add Project
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsModalOpen(true, 'folders')}
                        className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF]"
                      >
                        Watched Folders
                      </button>
                    </>
                  )}

                  {step.id === 'verify_agy' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyInstall()}
                        className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF] inline-flex items-center gap-1"
                      >
                        {copiedInstall ? (
                          <Check className="w-3 h-3 text-[#3FB984]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3 text-[#E07A38]" aria-hidden="true" />
                        )}
                        Copy Install Command
                      </button>
                      <button
                        type="button"
                        disabled={checkingCli}
                        onClick={() => void handleRecheckAgy()}
                        className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#9297A3] hover:text-[#EAECEF] inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${checkingCli ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        Re-check
                      </button>
                    </>
                  )}

                  {step.id === 'run_preview' && (
                    <button
                      type="button"
                      onClick={() => openGuide('preview')}
                      className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF]"
                    >
                      How Local Preview Works
                    </button>
                  )}

                  {step.id === 'mcp' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openGuide('mcp')}
                        className="h-7 px-2.5 rounded-[7px] bg-[#25252C] hover:bg-[#2E2E37] text-[11px] text-[#EAECEF]"
                      >
                        Setup MCP
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSkipMcp()}
                        className="h-7 px-2 rounded-[7px] text-[11px] text-[#646975] hover:text-[#EAECEF]"
                      >
                        Skip
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
