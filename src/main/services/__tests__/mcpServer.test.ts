import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn()
  }
}));

import { AssetStore } from '../assetStore';
import { LaunchdeckDatabase } from '../database';
import { LaunchdeckMcpServer } from '../mcpServer';
import { ProcessManager } from '../processManager';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ld-mcp-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function callMcpTool(
  url: string,
  token: string | null,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream'
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args }
    })
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('LaunchdeckMcpServer', () => {
  it('enforces Bearer token 401 and executes upsert, set_media, log_session, and pending_prompts tools', async () => {
    const dataDir = makeTempDir('data');
    const projDir = makeTempDir('proj');
    const db = await LaunchdeckDatabase.open(path.join(dataDir, 'launchdeck.db'));
    const assets = new AssetStore(dataDir);
    const pm = new ProcessManager(db, {
      onStateChange: () => {},
      onLogs: () => {},
      onOpenExternalUrl: () => {},
      onProjectsChanged: () => {}
    });

    const mcp = new LaunchdeckMcpServer({
      db,
      assets,
      processManager: pm,
      captureScreenshot: async () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      notifyProjectsChanged: () => {}
    });

    // Boot on ephemeral 127.0.0.1 port (0)
    const token = 'test-secret-token-0123456789abcdef';
    const status = await mcp.start({ enabled: true, port: 0, token });
    expect(status.running).toBe(true);
    expect(status.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    try {
      // 1. Unauthorized without token -> 401
      const unauth = await callMcpTool(status.url, null, 'launchdeck_list_projects');
      expect(unauth.status).toBe(401);

      // 2. Unauthorized with wrong token -> 401
      const wrongAuth = await callMcpTool(status.url, 'wrong-token', 'launchdeck_list_projects');
      expect(wrongAuth.status).toBe(401);

      // 3. Upsert new project
      const upsertRes = await callMcpTool(status.url, token, 'launchdeck_upsert_project', {
        rootPath: projDir,
        name: 'MCP Agent App',
        description: 'Created over local MCP',
        status: 'prototype',
        techStack: ['TypeScript', 'MCP']
      });
      expect(upsertRes.status).toBe(200);
      const upsertPayload = JSON.parse(upsertRes.json.result.content[0].text);
      expect(upsertPayload.created).toBe(true);
      const projectId: string = upsertPayload.project.id;

      // Lock name and verify second upsert respects lockedFields
      db.toggleProjectFieldLock(projectId, 'name', true);
      const upsert2 = await callMcpTool(status.url, token, 'launchdeck_upsert_project', {
        projectId,
        name: 'Should Not Overwrite',
        status: 'shipped'
      });
      const upsert2Payload = JSON.parse(upsert2.json.result.content[0].text);
      expect(upsert2Payload.skippedLockedFields).toContain('name');
      expect(db.getProject(projectId)?.name).toBe('MCP Agent App');
      expect(db.getProject(projectId)?.status).toBe('shipped');

      // 4. Set media via base64Png & verify replacement deletes orphan file
      const tinyPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
      const mediaRes = await callMcpTool(status.url, token, 'launchdeck_set_media', {
        projectId,
        target: 'cover',
        base64Png: tinyPng
      });
      expect(mediaRes.status).toBe(200);
      const mediaPayload = JSON.parse(mediaRes.json.result.content[0].text);
      expect(mediaPayload.updated).toBe(true);
      const firstFile = path.join(assets.getCoversDir(), mediaPayload.filename);
      expect(fs.existsSync(firstFile)).toBe(true);

      // Verify launchdeck_list_projects reports hasCoverImage: true
      const listRes = await callMcpTool(status.url, token, 'launchdeck_list_projects');
      const listPayload = JSON.parse(listRes.json.result.content[0].text);
      expect(listPayload.projects[0].hasCoverImage).toBe(true);

      // Replace hero & cover with new PNGs -> old cover file is removed from disk
      await callMcpTool(status.url, token, 'launchdeck_set_media', {
        projectId,
        target: 'hero',
        base64Png: tinyPng
      });
      const mediaRes2 = await callMcpTool(status.url, token, 'launchdeck_set_media', {
        projectId,
        target: 'cover',
        base64Png: tinyPng
      });
      const mediaPayload2 = JSON.parse(mediaRes2.json.result.content[0].text);
      expect(fs.existsSync(path.join(assets.getCoversDir(), mediaPayload2.filename))).toBe(true);
      expect(fs.existsSync(firstFile)).toBe(false);

      // 5. Log session note
      const logRes = await callMcpTool(status.url, token, 'launchdeck_log_session', {
        projectId,
        title: 'MCP Build Complete',
        content: 'Added all 6 tools cleanly.'
      });
      expect(logRes.status).toBe(200);
      const logPayload = JSON.parse(logRes.json.result.content[0].text);
      expect(logPayload.entry.source).toBe('agent');

      // 6. Queue prompt and fetch via launchdeck_get_pending_prompts
      const queued = db.createPrompt({
        projectId,
        type: 'prompt',
        title: 'Add dark mode toggle',
        content: 'Please implement theme toggle.',
        dispatchStatus: 'queued'
      });

      const pendingRes = await callMcpTool(status.url, token, 'launchdeck_get_pending_prompts', {
        projectId,
        markAsSent: true,
        agentName: 'Antigravity'
      });
      expect(pendingRes.status).toBe(200);
      const pendingPayload = JSON.parse(pendingRes.json.result.content[0].text);
      expect(pendingPayload.prompts).toHaveLength(1);
      expect(pendingPayload.prompts[0].id).toBe(queued.id);
      expect(pendingPayload.prompts[0].dispatchStatus).toBe('sent');

      // Subsequent poll should return 0 queued prompts
      const pendingRes2 = await callMcpTool(status.url, token, 'launchdeck_get_pending_prompts', {
        projectId
      });
      const pendingPayload2 = JSON.parse(pendingRes2.json.result.content[0].text);
      expect(pendingPayload2.prompts).toHaveLength(0);
    } finally {
      await mcp.stop();
      await pm.stopAll();
      db.close();
    }
  });
});
