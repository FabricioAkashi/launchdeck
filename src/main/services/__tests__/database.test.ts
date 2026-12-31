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
    db.updateSettings({ minimizeToTray: false, launchAtLogin: true, lowMemoryTrayMode: true });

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
    expect(reopened.getSettings().launchAtLogin).toBe(true);
    expect(reopened.getSettings().lowMemoryTrayMode).toBe(true);
    reopened.close();

    // Restore backup into a brand-new database
    const freshDb = await LaunchdeckDatabase.open(makeTempDbPath());
    const summary = freshDb.importBackup(backup);
    expect(summary).toEqual({ projects: 1, prompts: 1, collections: 1 });
    expect(freshDb.getProject(project.id)?.totalPlaySeconds).toBe(125);
    expect(freshDb.listWatchedFolders()).toHaveLength(1);
    freshDb.close();
  });

  it('preserves lockedFields during agent metadata and media merges', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const project = db.createProject({
      name: 'Locked Name',
      kind: 'code',
      status: 'wip',
      description: 'Original manual description',
      coverImage: 'cover-manual.png',
      lockedFields: ['name', 'coverImage']
    });

    const mergeRes = db.mergeAgentProjectUpdate(project.id, {
      name: 'Agent Overwrite Attempt',
      description: 'Updated by agent',
      status: 'shipped',
      coverImage: 'cover-agent.png',
      heroImage: 'hero-agent.png'
    });

    expect(mergeRes.skippedLockedFields).toEqual(expect.arrayContaining(['name', 'coverImage']));
    expect(mergeRes.appliedFields).toEqual(expect.arrayContaining(['description', 'status', 'heroImage']));
    expect(mergeRes.project.name).toBe('Locked Name');
    expect(mergeRes.project.coverImage).toBe('cover-manual.png');
    expect(mergeRes.project.heroImage).toBe('hero-agent.png');
    expect(mergeRes.project.description).toBe('Updated by agent');
    expect(mergeRes.project.status).toBe('shipped');
    expect(mergeRes.project.lastAgentSyncAt).toBeTruthy();

    db.close();
  });

  it('coalesces 10 rapid concurrent mutations without launchdeck.db.tmp race errors', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);
    const project = db.createProject({ name: 'Race Test', kind: 'code' });

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        Promise.resolve().then(() => {
          db.updateProject(project.id, { description: `Update #${idx + 1}` });
          db.recordAgentSyncEvent({
            projectId: project.id,
            projectName: project.name,
            source: 'mcp',
            action: `burst_${idx + 1}`,
            changedFields: ['description'],
            skippedLockedFields: []
          });
        })
      )
    );

    await db.flushAsync();
    expect(fs.existsSync(`${dbPath}.tmp`)).toBe(false);
    expect(fs.existsSync(dbPath)).toBe(true);
    db.close();

    const reopened = await LaunchdeckDatabase.open(dbPath);
    expect(reopened.getProject(project.id)?.description).toBe('Update #10');
    expect(reopened.listAgentSyncEvents()).toHaveLength(10);
    reopened.close();
  });

  it('inserts agent_sync_events and prunes to the latest 50 rows', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const baseMs = Date.UTC(2026, 11, 1, 12, 0, 0);

    for (let i = 1; i <= 65; i++) {
      db.recordAgentSyncEvent({
        projectId: 'p-1',
        projectName: 'Demo',
        source: 'mcp',
        action: `event_${i}`,
        changedFields: ['status'],
        skippedLockedFields: [],
        createdAt: new Date(baseMs + i * 1000).toISOString()
      });
    }

    const events = db.listAgentSyncEvents(100);
    expect(events).toHaveLength(50);
    expect(events[0].action).toBe('event_65');
    expect(events[49].action).toBe('event_16');
    db.close();
  });

  it('tracks unread agent syncs via lastAgentSyncAt vs lastViewedAt', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const project = db.createProject({ name: 'Unread Tracker', kind: 'code' });
    expect(project.lastAgentSyncAt).toBeNull();
    expect(project.lastViewedAt).toBeNull();

    const syncedAt = '2026-12-31T10:00:00.000Z';
    db.updateProject(project.id, { lastAgentSyncAt: syncedAt });
    const afterSync = db.getProject(project.id)!;
    const isUnreadBefore =
      afterSync.lastAgentSyncAt !== null &&
      (afterSync.lastViewedAt === null || afterSync.lastAgentSyncAt > afterSync.lastViewedAt);
    expect(isUnreadBefore).toBe(true);

    const viewed = db.markProjectViewed(project.id)!;
    expect(viewed.lastViewedAt).toBeTruthy();
    expect(viewed.lastViewedAt! >= syncedAt).toBe(true);

    // Newer agent sync after view makes it unread again
    const newerSync = new Date(Date.parse(viewed.lastViewedAt!) + 5000).toISOString();
    db.updateProject(project.id, { lastAgentSyncAt: newerSync });
    const reSynced = db.getProject(project.id)!;
    expect(reSynced.lastAgentSyncAt! > reSynced.lastViewedAt!).toBe(true);

    db.close();
  });

  it('handles idempotent close() and guards post-close reads cleanly', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    db.updateSettings({ minimizeToTray: true, launchAtLogin: false });
    const beforeSettings = db.getSettings();
    expect(beforeSettings.minimizeToTray).toBe(true);

    db.close();
    expect(db.isClosed()).toBe(true);
    expect(() => db.close()).not.toThrow();
    expect(() => db.getSettings()).not.toThrow();
    expect(db.getSettings().minimizeToTray).toBe(true);
    expect(db.listProjects()).toEqual([]);
    expect(db.markProjectViewed('nonexistent')).toBeNull();
    expect(db.listAgentSyncEvents()).toEqual([]);
  });
});
