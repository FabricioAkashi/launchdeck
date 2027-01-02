import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { LaunchdeckDatabase } from '../database';
import { canonicalizeGitRemote } from '../../utils/canonicalize';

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
  it('matches normalized project roots and reports ambiguous remotes without merging distinct checkouts', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const first = db.createProject({ name: 'One', kind: 'code', rootPath: 'C:\\work\\one', gitRemote: 'git@github.com:org/shared.git' });
    const second = db.createProject({ name: 'Two', kind: 'code', rootPath: 'C:\\work\\two', gitRemote: 'https://github.com/org/shared.git' });
    expect(db.findMatchingProject({ rootPath: 'c:/WORK/one/' })).toMatchObject({ status: 'matched', project: { id: first.id } });
    expect(db.findMatchingProject({ gitRemote: 'ssh://git@github.com/org/shared.git' })).toMatchObject({ status: 'ambiguous', candidates: [{ id: first.id }, { id: second.id }] });
    expect(canonicalizeGitRemote(first.gitRemote)).toBe(canonicalizeGitRemote(second.gitRemote));
    expect(db.listProjects(true)).toHaveLength(2);
    db.close();
  });

  it('does not fall through from an explicit id or an unmatched local root to another checkout', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const checkout = db.createProject({ name: 'Checkout', kind: 'code', rootPath: 'C:\\work\\checkout', gitRemote: 'https://github.com/org/shared.git', url: 'https://example.com/shared' });
    const urlOnly = db.createProject({ name: 'URL card', kind: 'url', url: 'https://example.com/shared' });

    expect(db.findMatchingProject({ projectId: 'missing-id', gitRemote: checkout.gitRemote, url: checkout.url }))
      .toEqual({ status: 'not_found', candidates: [] });
    expect(db.findMatchingProject({ rootPath: 'C:\\work\\other-clone', gitRemote: checkout.gitRemote }))
      .toMatchObject({ status: 'not_found' });
    expect(db.findMatchingProject({ rootPath: 'C:\\work\\new-folder', url: urlOnly.url }))
      .toMatchObject({ status: 'matched', project: { id: urlOnly.id } });

    const updated = db.mergeAgentProjectUpdate(checkout.id, { url: 'https://example.com/changed', gitRemote: 'git@github.com:org/changed.git' }).project;
    expect(updated.url).toBe('https://example.com/changed');
    expect(updated.gitRemote).toBe('git@github.com:org/changed.git');
    expect(db.findMatchingProject({ url: 'https://example.com/changed' }))
      .toMatchObject({ status: 'matched', project: { id: checkout.id } });
    db.close();
  });

  it('keeps a merged project visible when only a duplicate was hidden', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const winner = db.createProject({ name: 'Visible winner', kind: 'code', rootPath: 'C:\\work\\visibility', lockedFields: ['name'] });
    db.createProject({ name: 'Hidden duplicate', kind: 'code', rootPath: 'c:/work/visibility/', hidden: true });
    const internals = db as unknown as { db: { run: (sql: string) => void }; runCanonicalDedupeMigration: () => void };
    internals.db.run("DELETE FROM schema_migrations WHERE id = 'v0.2.1_canonical_dedupe'");
    internals.runCanonicalDedupeMigration();

    expect(db.getProject(winner.id)?.hidden).toBe(false);
    db.close();
  });

  it('merges same-root duplicates with linked rows and keeps a pre-merge recovery copy', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);
    const first = db.createProject({ name: 'Original', kind: 'code', rootPath: 'C:\\work\\same', description: 'First description', coverImage: 'first.png' });
    const winner = db.createProject({ name: 'Richer', kind: 'code', rootPath: 'c:/WORK/same/', description: 'Second description', lockedFields: ['name'], heroImage: 'hero.png' });
    const col = db.createCollection('Shared', '#10B981');
    db.setProjectCollections(first.id, [col.id]);
    db.setProjectCollections(winner.id, [col.id]);
    const firstSession = db.recordLaunch(first.id);
    db.addPlaytimeDelta(first.id, firstSession, 25, true);
    const secondSession = db.recordLaunch(winner.id);
    db.addPlaytimeDelta(winner.id, secondSession, 40, true);
    db.createPrompt({ projectId: first.id, type: 'prompt', title: 'Keep me', content: 'Original prompt' });
    const internals = db as unknown as { db: { run: (sql: string) => void }; runCanonicalDedupeMigration: () => void };
    internals.db.run("DELETE FROM schema_migrations WHERE id = 'v0.2.1_canonical_dedupe'");
    internals.runCanonicalDedupeMigration();

    expect(db.listProjects(true)).toHaveLength(1);
    expect(db.getProject(winner.id)).toMatchObject({ totalPlaySeconds: 65, launchCount: 2, coverImage: 'first.png', heroImage: 'hero.png' });
    expect(db.listPrompts(winner.id).map((p) => p.title)).toEqual(expect.arrayContaining(['Keep me', 'Merged Duplicate Backup']));
    expect(db.listCollections()[0].projectIds).toEqual([winner.id]);
    expect(fs.existsSync(`${dbPath}.bak-pre-v021-merge`)).toBe(true);
    db.close();
  });

  it('rolls back the full duplicate merge when a dependent delete fails', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const one = db.createProject({ name: 'One', kind: 'code', rootPath: 'C:\\work\\rollback' });
    const two = db.createProject({ name: 'Two', kind: 'code', rootPath: 'c:/work/rollback/' });
    const internals = db as unknown as { db: { run: (sql: string) => void }; runCanonicalDedupeMigration: () => void };
    internals.db.run("DELETE FROM schema_migrations WHERE id = 'v0.2.1_canonical_dedupe'");
    internals.db.run(`CREATE TRIGGER fail_duplicate_delete BEFORE DELETE ON projects WHEN OLD.id IN ('${one.id}', '${two.id}') BEGIN SELECT RAISE(ABORT, 'injected failure'); END`);
    expect(() => internals.runCanonicalDedupeMigration()).toThrow();
    expect(db.getProject(one.id)).not.toBeNull();
    expect(db.getProject(two.id)).not.toBeNull();
    db.close();
  });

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

  it('hydrates live-agent and release settings when importing a v0.2.1 backup', async () => {
    const db = await LaunchdeckDatabase.open(makeTempDbPath());
    const backup = db.exportBackup();
    delete (backup.settings as Partial<typeof backup.settings>).liveAgent;
    delete (backup.settings as Partial<typeof backup.settings>).lastSeenReleaseVersion;
    delete (backup.settings as Partial<typeof backup.settings>).cachedReleases;

    db.importBackup(backup);
    expect(db.getSettings().liveAgent).toMatchObject({
      cliPath: '', defaultModel: '', defaultEffort: 'low', preferSingleAgentHint: true,
      approvalMode: 'accept-edits', idleMinutes: 8, maxTurns: 8, quotaWarnThreshold: 15
    });
    expect(db.getSettings().lastSeenReleaseVersion).toBeNull();
    expect(db.getSettings().cachedReleases).toEqual([]);
    db.close();
  });

  it('normalizes legacy dispatch modes and keeps agent logs out of user drafts', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);
    const project = db.createProject({ name: 'Migration test', kind: 'code', rootPath: 'C:\\work\\migration' });
    const log = db.createPrompt({ projectId: project.id, type: 'spec', title: 'Live Agent Log', content: 'Answer', source: 'agent', dispatchStatus: 'draft' });
    expect(log.dispatchStatus).toBe('done');

    const internals = db as unknown as { db: { run: (sql: string, params?: unknown[]) => void }; runLiveAgentLogMigration: () => void };
    internals.db.run("UPDATE prompt_entries SET dispatch_status = 'draft' WHERE source = 'agent'");
    const settings = db.getSettings();
    internals.db.run("UPDATE app_settings SET value = ? WHERE key = 'settings'", [JSON.stringify({ ...settings, defaultDispatchMode: 'clipboard_focus' })]);
    internals.db.run("DELETE FROM schema_migrations WHERE id = 'v0.3.1_live_agent_log_and_dispatch'");
    internals.runLiveAgentLogMigration();
    db.close();

    const reopened = await LaunchdeckDatabase.open(dbPath);
    expect(reopened.getSettings().defaultDispatchMode).toBe('live');
    expect(reopened.getPrompt(log.id)?.dispatchStatus).toBe('done');
    expect(reopened.updateSettings({ defaultDispatchMode: 'mcp_queue' } as never).defaultDispatchMode).toBe('live');
    expect(reopened.updateSettings({ defaultDispatchMode: 'clipboard_focus' } as never).defaultDispatchMode).toBe('live');

    const backup = reopened.exportBackup();
    (backup.settings as unknown as { defaultDispatchMode: string }).defaultDispatchMode = 'mcp_queue';
    reopened.importBackup(backup);
    expect(reopened.getSettings().defaultDispatchMode).toBe('live');
    reopened.close();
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

  it('persists agent conversations and messages, cascades deletes, aborts orphaned streaming rows, and round-trips backups', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);
    const project = db.createProject({ name: 'Chat App', kind: 'code', rootPath: 'C:\\work\\chat-app' });

    const conv = db.createAgentConversation({
      projectId: project.id,
      title: 'Fix auth redirect',
      model: 'gemini-pro',
      agyConversationId: 'agy-conv-42'
    });
    const userMsg = db.createAgentMessage({
      conversationId: conv.id,
      role: 'user',
      content: 'Why does login loop?',
      status: 'done'
    });
    const assistantMsg = db.createAgentMessage({
      conversationId: conv.id,
      role: 'assistant',
      content: 'Checking middleware...',
      toolEvents: [
        { id: 't1', type: 'read_file', label: 'Read File', detail: 'auth.ts', status: 'done', timestamp: new Date().toISOString() }
      ],
      usage: { inputTokens: 120, outputTokens: 45 },
      status: 'streaming'
    });

    const listed = db.listAgentConversations(project.id);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: conv.id,
      agyConversationId: 'agy-conv-42',
      messageCount: 2,
      lastMessagePreview: 'Checking middleware...'
    });
    expect(db.listAgentMessages(conv.id).map((m) => m.id)).toEqual([userMsg.id, assistantMsg.id]);

    const backup = db.exportBackup();
    expect(backup.agentConversations).toHaveLength(1);
    expect(backup.agentMessages).toHaveLength(2);
    db.close();

    // Reopening from disk marks orphaned 'streaming' rows as 'aborted'
    const reopened = await LaunchdeckDatabase.open(dbPath);
    const reopenedMsgs = reopened.listAgentMessages(conv.id);
    expect(reopenedMsgs[1].status).toBe('aborted');
    expect(reopenedMsgs[1].toolEvents).toHaveLength(1);
    expect(reopenedMsgs[1].usage).toEqual({ inputTokens: 120, outputTokens: 45 });

    // Deleting conversation cascades messages
    reopened.deleteAgentConversation(conv.id);
    expect(reopened.listAgentConversations(project.id)).toHaveLength(0);
    expect(reopened.listAgentMessages(conv.id)).toEqual([]);
    reopened.close();

    // Restoring backup restores conversations & messages (converting 'streaming' -> 'aborted')
    const restoredDb = await LaunchdeckDatabase.open(makeTempDbPath());
    restoredDb.importBackup(backup);
    expect(restoredDb.listAgentConversations(project.id)).toHaveLength(1);
    expect(restoredDb.listAgentMessages(conv.id)[1].status).toBe('aborted');

    // Legacy backups without agentConversations/agentMessages still import cleanly
    const legacyBackup = { ...backup };
    delete legacyBackup.agentConversations;
    delete legacyBackup.agentMessages;
    restoredDb.importBackup(legacyBackup);
    expect(restoredDb.listProjects(true)).toHaveLength(1);
    expect(restoredDb.listAgentConversations(project.id)).toEqual([]);
    restoredDb.close();
  });

  it('persists onboarding checklist settings and hydrates defaults for older backups', async () => {
    const dbPath = makeTempDbPath();
    const db = await LaunchdeckDatabase.open(dbPath);

    expect(db.getSettings()).toMatchObject({
      onboardingDismissed: false,
      onboardingSkippedSteps: [],
      onboardingCompletedPreview: false
    });

    db.updateSettings({
      onboardingDismissed: true,
      onboardingSkippedSteps: ['mcp'],
      onboardingCompletedPreview: true
    });
    const backup = db.exportBackup();
    db.close();

    const reopened = await LaunchdeckDatabase.open(dbPath);
    expect(reopened.getSettings()).toMatchObject({
      onboardingDismissed: true,
      onboardingSkippedSteps: ['mcp'],
      onboardingCompletedPreview: true
    });

    // Legacy backup missing onboarding fields falls back cleanly to defaults
    const legacy = {
      ...backup,
      settings: { ...backup.settings }
    };
    delete (legacy.settings as Partial<typeof legacy.settings>).onboardingDismissed;
    delete (legacy.settings as Partial<typeof legacy.settings>).onboardingSkippedSteps;
    delete (legacy.settings as Partial<typeof legacy.settings>).onboardingCompletedPreview;

    reopened.importBackup(legacy);
    expect(reopened.getSettings()).toMatchObject({
      onboardingDismissed: false,
      onboardingSkippedSteps: [],
      onboardingCompletedPreview: false
    });
    reopened.close();
  });
});
