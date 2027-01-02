import { spawn } from 'child_process';
import path from 'path';
import type {
  AgentDispatchMode,
  DispatchPromptResult,
  Project,
  PromptEntry
} from '../../shared/types';
import type { LaunchdeckDatabase } from './database';
import type { ProcessManager } from './processManager';
import type { LiveAgentSessionService } from './liveAgentSession';
import type { AgentEffortLevel, LiveAgentState } from '../../shared/types';

export function formatPromptPayload(project: Project, prompt: PromptEntry): string {
  const header = `# ${prompt.title}\n\n`;
  const body = prompt.content.trim() || prompt.title;
  return `${header}${body}`.trim();
}

function escapeForDoubleQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function buildCliTerminalArgs(
  rootPath: string,
  cliName: 'agy' | 'claude',
  promptText: string
): { executable: string; args: string[] } {
  const resolvedDir = path.resolve(rootPath);
  const singleLine = promptText.replace(/\r?\n+/g, ' ').trim();
  const cliArgs = cliName === 'claude' ? ['claude', singleLine] : ['agy', '-i', singleLine];
  return {
    executable: 'wt',
    args: ['-d', resolvedDir, ...cliArgs]
  };
}

export function buildCliHeadlessCommand(cliName: 'agy' | 'claude', promptText: string): string {
  const escaped = escapeForDoubleQuotes(promptText);
  return `${cliName} -p "${escaped}"`;
}

export interface AgentBridgeDependencies {
  db: LaunchdeckDatabase;
  processManager: ProcessManager;
  notifyProjectsChanged: () => void;
  liveAgentSession?: LiveAgentSessionService;
}

export class AgentBridgeService {
  private readonly deps: AgentBridgeDependencies;

  constructor(deps: AgentBridgeDependencies) {
    this.deps = deps;
  }

  async dispatchPrompt(
    projectId: string,
    promptId: string,
    mode: AgentDispatchMode,
    targetAgent = 'antigravity',
    liveOptions: { model?: string; effort?: AgentEffortLevel; preferSingleAgentHint?: boolean } = {}
  ): Promise<DispatchPromptResult> {
    const project = this.deps.db.getProject(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);

    const prompt = this.deps.db.getPrompt(promptId);
    if (!prompt) throw new Error(`Prompt entry not found: ${promptId}`);

    const payload = formatPromptPayload(project, prompt);
    const cliName: 'agy' | 'claude' =
      targetAgent.toLowerCase().includes('claude') ? 'claude' : 'agy';

    if (mode === 'live') {
      if (!this.deps.liveAgentSession) throw new Error('Live agent sessions are unavailable.');
      const state = await this.deps.liveAgentSession.send(projectId, payload, liveOptions);
      const updated = this.deps.db.markPromptStatus(prompt.id, 'sent', 'agy');
      return {
        prompt: updated,
        mode,
        conversationId: state.threadId ?? undefined,
        message: `Completed a live agent turn for ${project.name}.`
      };
    }

    if (!project.rootPath) {
      throw new Error('CLI dispatch requires a local project folder (rootPath).');
    }

    if (mode === 'cli_terminal') {
      const { executable, args } = buildCliTerminalArgs(project.rootPath, cliName, payload);
      const child = spawn(executable, args, { detached: true, stdio: 'ignore' });
      try {
        await new Promise<void>((resolve, reject) => {
          child.once('spawn', () => resolve());
          child.once('error', reject);
        });
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT') {
          throw new Error(
            cliName === 'agy'
              ? 'Antigravity CLI (agy) or Windows Terminal was not found. Install agy from https://antigravity.google/cli and try again (prompt kept as draft).'
              : `Could not launch ${executable} (not found on PATH). Prompt kept as draft.`
          );
        }
        throw err;
      }
      child.unref();
      const updated = this.deps.db.markPromptStatus(prompt.id, 'sent', cliName);
      return {
        prompt: updated,
        mode,
        message: `Launched Windows Terminal with ${cliName} in ${project.name}.`
      };
    }

    // cli_headless: stream output live into project LogsTab via ProcessManager
    const cmdString = buildCliHeadlessCommand(cliName, payload);
    await this.deps.processManager.runSecondaryAction(project, {
      id: `agent-${prompt.id.slice(0, 8)}`,
      label: `Agent (${cliName})`,
      kind: 'command',
      target: cmdString
    });
    const updated = this.deps.db.markPromptStatus(prompt.id, 'sent', cliName);
    return {
      prompt: updated,
      mode,
      message: `Dispatched prompt headlessly via ${cliName}. Watch live output in Logs.`
    };
  }

  async runDraftsBatch(
    projectId: string,
    options: { model?: string; effort?: AgentEffortLevel; preferSingleAgentHint?: boolean } = {}
  ): Promise<{ sentCount: number; conversationId: string; state: LiveAgentState }> {
    if (!this.deps.liveAgentSession) throw new Error('Live agent sessions are unavailable.');
    const project = this.deps.db.getProject(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const drafts = this.deps.db
      .listPrompts(projectId)
      .filter((prompt) => prompt.source === 'user' && prompt.dispatchStatus === 'draft');
    if (!drafts.length) throw new Error('There are no prompt drafts to run.');

    const title =
      drafts.length === 1 ? drafts[0].title : `Drafts (${drafts.length}): ${drafts[0].title}`.slice(0, 56);
    const thread = await this.deps.liveAgentSession.createConversation({
      projectId,
      title,
      model: options.model
    });

    const prompt = [
      `Run these ${drafts.length} saved prompt draft(s) for ${project.name}. Handle each item in order and summarize the result.`,
      ...drafts.map(
        (draft, index) => `## ${index + 1}. ${draft.title}\n\n${draft.content.trim() || draft.title}`
      )
    ].join('\n\n');

    const state = await this.deps.liveAgentSession.send(projectId, prompt, {
      ...options,
      conversationId: thread.id
    });
    for (const draft of drafts) this.deps.db.markPromptStatus(draft.id, 'sent', 'agy');
    this.deps.notifyProjectsChanged();
    return { sentCount: drafts.length, conversationId: thread.id, state };
  }
}
