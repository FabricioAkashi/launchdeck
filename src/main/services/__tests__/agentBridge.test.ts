import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentBridgeService,
  buildCliHeadlessCommand,
  buildCliTerminalArgs
} from '../agentBridge';
import { LaunchdeckDatabase } from '../database';
import { ProcessManager } from '../processManager';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-bridge-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('AgentBridgeService', () => {
  it('constructs wt + agy/claude terminal args and headless commands cleanly', () => {
    const wtAgy = buildCliTerminalArgs('C:\\dev\\demo', 'agy', 'Fix build\nnow');
    expect(wtAgy.executable).toBe('wt');
    expect(wtAgy.args).toEqual(['-d', path.resolve('C:\\dev\\demo'), 'agy', '-i', 'Fix build now']);

    const wtClaude = buildCliTerminalArgs('C:\\dev\\demo', 'claude', 'Write tests');
    expect(wtClaude.args).toEqual(['-d', path.resolve('C:\\dev\\demo'), 'claude', 'Write tests']);

    expect(buildCliHeadlessCommand('agy', 'Say "hello"')).toBe('agy -p "Say \\"hello\\""');
    expect(buildCliHeadlessCommand('claude', 'Run check')).toBe('claude -p "Run check"');
  });

  it('dispatches saved prompts through the live session bridge', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'test.db'));
    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: () => {},
      onProjectsChanged: () => {}
    });

    const liveCalls: string[] = [];
    const bridge = new AgentBridgeService({
      db,
      processManager: pm,
      notifyProjectsChanged: () => {},
      liveAgentSession: { send: async (_projectId: string, text: string) => { liveCalls.push(text); return { projectId: 'p', sessionActive: true, status: 'idle', conversationId: null, model: '', effort: 'low', turnCount: 1, maxTurns: 8, streamBuffer: '', lastError: null }; } } as never
    });

    const project = db.createProject({
      name: 'Agent Test App',
      kind: 'code',
      rootPath: dir
    });
    const prompt = db.createPrompt({
      projectId: project.id,
      type: 'prompt',
      title: 'Refactor auth',
      content: 'Migrate to session cookies.'
    });
    expect(prompt.dispatchStatus).toBe('draft');

    const liveResult = await bridge.dispatchPrompt(project.id, prompt.id, 'live', 'antigravity');
    expect(liveResult.prompt.dispatchStatus).toBe('sent');
    expect(liveCalls[0]).toContain('# Refactor auth');
    expect(liveCalls[0]).toContain('Migrate to session cookies.');
    expect(db.listPendingPrompts(project.id)).toHaveLength(0);

    await pm.stopAll();
    db.close();
  });
});
