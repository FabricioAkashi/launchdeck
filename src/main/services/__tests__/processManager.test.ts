import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { LaunchdeckDatabase } from '../database';
import {
  extractLocalhostUrls,
  extractPortConflict,
  formatErrorTailMarkdown,
  ProcessManager,
  stripAnsi
} from '../processManager';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-proc-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('processManager helpers', () => {
  it('strips ANSI codes and extracts normalized localhost URLs', () => {
    const viteLog = '\x1b[32m  ➜\x1b[39m  Local:   \x1b[36mhttp://0.0.0.0:5173/\x1b[39m\n  Alt: http://127.0.0.1:8000/docs';
    expect(stripAnsi(viteLog)).toContain('http://0.0.0.0:5173/');
    expect(extractLocalhostUrls(viteLog)).toEqual([
      'http://localhost:5173/',
      'http://localhost:8000/docs'
    ]);
  });

  it('extracts conflicting port from EADDRINUSE errors', () => {
    expect(extractPortConflict('Error: listen EADDRINUSE: address already in use :::3000')).toBe(3000);
    expect(extractPortConflict('\x1b[31mPort 5173 is already in use\x1b[39m')).toBe(5173);
    expect(extractPortConflict('Server started cleanly')).toBeNull();
  });

  it('spawns a real child process, detects localhost URL, and stops cleanly', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'test.db'));
    const openedUrls: string[] = [];

    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: (u) => openedUrls.push(u),
      onProjectsChanged: () => {}
    });

    const project = db.createProject({
      name: 'Echo Server',
      kind: 'code',
      rootPath: dir,
      playCommands: [
        {
          id: 'cmd-1',
          label: 'Node',
          command: 'node -e "console.log(\'Ready on http://127.0.0.1:4321\'); setInterval(() => {}, 1000)"',
          autoOpenUrl: true
        }
      ]
    });

    await pm.launchProject(project);

    // Wait up to 4s for stdout to emit URL
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && openedUrls.length === 0) {
      await new Promise((r) => setTimeout(r, 100));
    }

    expect(openedUrls).toEqual(['http://localhost:4321']);
    expect(pm.getRunningStates()).toHaveLength(1);
    expect(pm.getRunningStates()[0].detectedUrls).toContain('http://localhost:4321');

    await pm.stopProject(project.id);
    expect(pm.getRunningStates()).toHaveLength(0);

    await pm.stopAll();
    db.close();
  });

  it('opens project URL directly when a local code project has launchTarget set to url', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'test-url-target.db'));
    const openedUrls: string[] = [];

    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: (u) => openedUrls.push(u),
      onProjectsChanged: () => {}
    });

    const project = db.createProject({
      name: 'Hybrid Web App',
      kind: 'code',
      rootPath: dir,
      url: 'https://hybrid-demo.vercel.app',
      launchTarget: 'url',
      playCommands: [{ id: 'c1', label: 'Dev', command: 'pnpm dev' }]
    });

    const state = await pm.launchProject(project);
    expect(state).toBeNull();
    expect(openedUrls).toEqual(['https://hybrid-demo.vercel.app']);
    expect(pm.getRunningStates()).toHaveLength(0);
    expect(db.getProject(project.id)?.launchCount).toBe(1);

    // Passing forceLocal launches local commands without changing project.launchTarget
    const localProject = db.updateProject(project.id, {
      playCommands: [
        {
          id: 'c1',
          label: 'Dev',
          command: 'node -e "console.log(\'Ready http://127.0.0.1:4322\'); setInterval(() => {}, 1000)"',
          autoOpenUrl: false
        }
      ]
    });
    const localState = await pm.launchProject(localProject, { forceLocal: true });
    expect(localState).not.toBeNull();
    expect(pm.getRunningStates()).toHaveLength(1);
    expect(db.getProject(project.id)?.launchTarget).toBe('url');

    await pm.stopAll();
    db.close();
  });

  it('injects PlayCommand.env into spawned child processes', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'test-env.db'));

    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: () => {},
      onProjectsChanged: () => {}
    });

    const project = db.createProject({
      name: 'Env Runner',
      kind: 'code',
      rootPath: dir,
      playCommands: [
        {
          id: 'env-cmd',
          label: 'EnvCheck',
          command: 'node -e "console.log(\'PORT=\' + process.env.PORT + \';TAG=\' + process.env.LD_TEST_TAG)"',
          autoOpenUrl: false,
          env: { PORT: '4455', LD_TEST_TAG: 'copper-matte' }
        }
      ]
    });

    await pm.launchProject(project);

    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && pm.getRunningStates().length > 0) {
      await new Promise((r) => setTimeout(r, 80));
    }

    const joined = pm.getLogs(project.id).map((l) => l.text).join('\n');
    expect(joined).toContain('PORT=4455;TAG=copper-matte');

    await pm.stopAll();
    db.close();
  });

  it('extracts ANSI-stripped Markdown diagnostic error tail for agent dispatch', async () => {
    const dir = makeTempDir();
    const db = await LaunchdeckDatabase.open(path.join(dir, 'test-err.db'));

    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: () => {},
      onProjectsChanged: () => {}
    });

    const project = db.createProject({
      name: 'Broken Build',
      kind: 'code',
      rootPath: dir,
      playCommands: [
        {
          id: 'fail-cmd',
          label: 'Dev',
          command: 'node -e "console.error(\'\\x1b[31mTypeError: cannot read foo\\x1b[39m\'); process.exit(2)"',
          autoOpenUrl: false
        }
      ]
    });

    await pm.launchProject(project);

    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && pm.getRunningStates().length > 0) {
      await new Promise((r) => setTimeout(r, 80));
    }

    const markdown = pm.extractErrorTail(project.id, 20);
    expect(markdown).not.toBeNull();
    expect(markdown).toContain('**Project:** Broken Build');
    expect(markdown).toContain('**Exit Code:** 2');
    expect(markdown).toContain('TypeError: cannot read foo');
    expect(markdown).not.toContain('\x1b[31m');

    // Pure helper respects maxLines truncation
    const synthetic = formatErrorTailMarkdown({
      projectName: 'Demo',
      command: 'pnpm dev',
      exitCode: 1,
      logs: Array.from({ length: 10 }, (_, i) => ({
        id: String(i),
        projectId: 'p1',
        commandId: 'c1',
        label: 'Dev',
        stream: 'stderr' as const,
        text: `\x1b[31mline-${i + 1}\x1b[39m`,
        timestamp: new Date().toISOString()
      })),
      maxLines: 3
    });
    expect(synthetic).toContain('line-8');
    expect(synthetic).toContain('line-10');
    expect(synthetic).not.toContain('line-7');
    expect(synthetic).not.toContain('\x1b[');

    await pm.stopAll();
    db.close();
  });
});
