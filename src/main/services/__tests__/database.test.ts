import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { LaunchdeckDatabase } from '../database';

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-db-'));
  tempDirs.push(dir);
  return path.join(dir, 'launchdeck.db');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('LaunchdeckDatabase', () => {
  it('persists projects, prompts, collections, playtime, and restores from backup JSON', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);

    const project = db.createProject({
      name: 'Vibe Synth',
      kind: 'code',
      status: 'prototype',
      rootPath: 'C:\\dev\\vibe-synth',
      aiTools: ['Antigravity'],
      techStack: ['React', 'Vite'],
      playCommands: [{ id: 'c1', label: 'Dev', command: 'pnpm dev', autoOpenUrl: true }]
    });

    const sessionId = db.recordLaunch(project.id);
    db.addPlaytimeDelta(project.id, sessionId, 125, true);

    const prompt = db.createPrompt({
      projectId: project.id,
      type: 'prompt',
      title: 'Audio engine prompt',
      content: 'Build a WebAudio synth',
      chatUrl: 'https://example.com/chat/1'
    });

    const col = db.createCollection('Audio Experiments', '#10B981');
    db.setProjectCollections(project.id, [col.id]);
    db.addWatchedFolder('C:\\dev');
    db.updateSettings({ minimizeToTray: false });

    const backup = db.exportBackup();
    db.close();

    // Reopen from disk to verify atomic persistence
    const reopened = await LaunchdeckDatabase.open(dbPath);
    const loadedProject = reopened.getProject(project.id)!;
    expect(loadedProject.name).toBe('Vibe Synth');
    expect(loadedProject.launchCount).toBe(1);
    expect(loadedProject.totalPlaySeconds).toBe(125);
    expect(reopened.listPrompts(project.id)).toHaveLength(1);
    expect(reopened.listPrompts(project.id)[0].id).toBe(prompt.id);
    expect(reopened.listCollections()[0].projectIds).toEqual([project.id]);
    expect(reopened.getSettings().minimizeToTray).toBe(false);
    reopened.close();

    // Restore backup into a brand-new database
    const freshDb = await LaunchdeckDatabase.open(makeTempDbPath());
    const summary = freshDb.importBackup(backup);
    expect(summary).toEqual({ projects: 1, prompts: 1, collections: 1 });
    expect(freshDb.getProject(project.id)?.totalPlaySeconds).toBe(125);
    expect(freshDb.listWatchedFolders()).toHaveLength(1);
    freshDb.close();

    // Closing twice and querying after close must never throw sql.js OOM errors
    expect(() => freshDb.close()).not.toThrow();
    expect(() => freshDb.getSettings()).not.toThrow();
    expect(freshDb.listProjects()).toEqual([]);
  });
});
