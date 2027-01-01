import fs from 'fs';
import http from 'http';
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
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function callMcpTool(
  url: string,
  token: string | null,
  name: string,
  args: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...extraHeaders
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

function sendRawHttpPost(
  port: number,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method: 'POST',
        headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf-8') });
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function createTestMcp(options?: {
  maxBodyBytes?: number;
  captureFromLivePreview?: (url: string) => Promise<Buffer | null>;
}) {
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

  const captureScreenshot = vi.fn(async () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const mcp = new LaunchdeckMcpServer({
    db,
    assets,
    processManager: pm,
    captureScreenshot,
    captureFromLivePreview: options?.captureFromLivePreview,
    notifyProjectsChanged: () => {},
    maxBodyBytes: options?.maxBodyBytes
  });

  const token = 'test-secret-token-0123456789abcdef';
  const status = await mcp.start({ enabled: true, port: 0, token });
  return {
    dataDir,
    projDir,
    db,
    assets,
    pm,
    mcp,
    token,
    status,
    captureScreenshot,
    cleanup: async () => {
      await mcp.stop();
      await pm.stopAll();
      db.close();
    }
  };
}

describe('LaunchdeckMcpServer', () => {
  it('returns 401 Unauthorized on missing or invalid Bearer token', async () => {
    const ctx = await createTestMcp();
    try {
      const missing = await callMcpTool(ctx.status.url, null, 'launchdeck_list_projects');
      expect(missing.status).toBe(401);

      const invalid = await callMcpTool(ctx.status.url, 'wrong-token', 'launchdeck_list_projects');
      expect(invalid.status).toBe(401);
    } finally {
      await ctx.cleanup();
    }
  });

  it('returns 403 Forbidden on non-loopback Host or Origin headers', async () => {
    const ctx = await createTestMcp();
    try {
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'launchdeck_list_projects', arguments: {} }
      });

      const badHost = await sendRawHttpPost(
        ctx.status.port,
        {
          Host: 'evil.example.com:48215',
          Authorization: `Bearer ${ctx.token}`,
          'Content-Type': 'application/json'
        },
        payload
      );
      expect(badHost.status).toBe(403);

      const badOrigin = await sendRawHttpPost(
        ctx.status.port,
        {
          Host: `127.0.0.1:${ctx.status.port}`,
          Origin: 'https://attacker.evil.com',
          Authorization: `Bearer ${ctx.token}`,
          'Content-Type': 'application/json'
        },
        payload
      );
      expect(badOrigin.status).toBe(403);
    } finally {
      await ctx.cleanup();
    }
  });

  it('returns 413 Payload Too Large on oversized request bodies', async () => {
    const ctx = await createTestMcp({ maxBodyBytes: 1024 });
    try {
      const hugeBody = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'launchdeck_list_projects', arguments: { pad: 'x'.repeat(2048) } }
      });

      const res = await fetch(ctx.status.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ctx.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream'
        },
        body: hugeBody
      });
      expect(res.status).toBe(413);
    } finally {
      await ctx.cleanup();
    }
  });

  it('rejects path traversal and unsupported file extensions in launchdeck_set_media', async () => {
    const ctx = await createTestMcp();
    try {
      const project = ctx.db.createProject({
        name: 'Media Security App',
        kind: 'code',
        rootPath: ctx.projDir
      });

      // Create an unsupported file inside project root
      const txtFile = path.join(ctx.projDir, 'notes.txt');
      fs.writeFileSync(txtFile, 'not an image', 'utf-8');

      // 1. Path traversal attempt
      const traversalRes = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId: project.id,
        target: 'cover',
        filePath: '../../Windows/win.ini'
      });
      expect(traversalRes.status).toBe(200);
      expect(traversalRes.json.result.isError).toBe(true);

      // 2. Unsupported extension inside project root
      const badExtRes = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId: project.id,
        target: 'cover',
        filePath: 'notes.txt'
      });
      expect(badExtRes.status).toBe(200);
      expect(badExtRes.json.result.isError).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('reuses live preview capture when captureFromUrl matches active preview', async () => {
    const previewBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 99]);
    const captureFromLivePreview = vi.fn(async (url: string) =>
      url === 'http://localhost:5173' ? previewBytes : null
    );
    const ctx = await createTestMcp({ captureFromLivePreview });
    try {
      const project = ctx.db.createProject({
        name: 'Live Capture App',
        kind: 'code',
        rootPath: ctx.projDir
      });

      const res = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId: project.id,
        target: 'cover',
        captureFromUrl: 'http://localhost:5173'
      });
      expect(res.status).toBe(200);
      const payload = JSON.parse(res.json.result.content[0].text);
      expect(payload.updated).toBe(true);
      expect(captureFromLivePreview).toHaveBeenCalledWith('http://localhost:5173');
      expect(ctx.captureScreenshot).not.toHaveBeenCalled();
    } finally {
      await ctx.cleanup();
    }
  });

  it('executes upsert_project, set_media, log_session, and get_pending_prompts end-to-end and logs sync events', async () => {
    const ctx = await createTestMcp();
    try {
      // 1. Upsert new project
      const upsertRes = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_upsert_project', {
        rootPath: ctx.projDir,
        name: 'MCP Agent App',
        allowCreate: true,
        description: 'Created over local MCP',
        status: 'prototype',
        techStack: ['TypeScript', 'MCP']
      });
      expect(upsertRes.status).toBe(200);
      const upsertPayload = JSON.parse(upsertRes.json.result.content[0].text);
      expect(upsertPayload.created).toBe(true);
      const projectId: string = upsertPayload.project.id;

      // 2. Lock name and verify second upsert respects lockedFields
      ctx.db.toggleProjectFieldLock(projectId, 'name', true);
      const upsert2 = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_upsert_project', {
        projectId,
        name: 'Should Not Overwrite',
        status: 'shipped'
      });
      const upsert2Payload = JSON.parse(upsert2.json.result.content[0].text);
      expect(upsert2Payload.skippedLockedFields).toContain('name');
      expect(ctx.db.getProject(projectId)?.name).toBe('MCP Agent App');
      expect(ctx.db.getProject(projectId)?.status).toBe('shipped');

      // 3. Set media via base64Png & verify replacement deletes orphan file
      const tinyPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
      const mediaRes = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId,
        target: 'cover',
        base64Png: tinyPng
      });
      const mediaPayload = JSON.parse(mediaRes.json.result.content[0].text);
      const firstFile = path.join(ctx.assets.getCoversDir(), mediaPayload.filename);
      expect(fs.existsSync(firstFile)).toBe(true);

      await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId,
        target: 'hero',
        base64Png: tinyPng
      });
      const mediaRes2 = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_set_media', {
        projectId,
        target: 'cover',
        base64Png: tinyPng
      });
      const mediaPayload2 = JSON.parse(mediaRes2.json.result.content[0].text);
      expect(fs.existsSync(path.join(ctx.assets.getCoversDir(), mediaPayload2.filename))).toBe(true);
      expect(fs.existsSync(firstFile)).toBe(false);

      // 4. Log session note
      const logRes = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_log_session', {
        projectId,
        title: 'MCP Build Complete',
        content: 'Added all 6 tools cleanly.'
      });
      expect(logRes.status).toBe(200);
      const logPayload = JSON.parse(logRes.json.result.content[0].text);
      expect(logPayload.entry.source).toBe('agent');

      // 5. Legacy prompt polling stays registered as a deprecation stub.
      ctx.db.createPrompt({
        projectId,
        type: 'prompt',
        title: 'Add dark mode toggle',
        content: 'Please implement theme toggle.',
      });

      const pendingRes = await callMcpTool(
        ctx.status.url,
        ctx.token,
        'launchdeck_get_pending_prompts',
        {
          projectId,
          markAsSent: true,
          agentName: 'Antigravity'
        }
      );
      expect(pendingRes.status).toBe(200);
      const pendingPayload = JSON.parse(pendingRes.json.result.content[0].text);
      expect(pendingPayload).toMatchObject({ deprecated: true, prompts: [] });

      // Subsequent poll returns 0
      const pendingRes2 = await callMcpTool(
        ctx.status.url,
        ctx.token,
        'launchdeck_get_pending_prompts',
        { projectId }
      );
      const pendingPayload2 = JSON.parse(pendingRes2.json.result.content[0].text);
      expect(pendingPayload2).toMatchObject({ deprecated: true, prompts: [] });

      // Sync events were logged
      const events = ctx.db.listAgentSyncEvents();
      expect(events.length).toBeGreaterThanOrEqual(4);
      expect(events.some((e) => e.action === 'log_session')).toBe(true);
      expect(events.some((e) => e.action === 'upsert_update')).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('updates by normalized Windows path and requires explicit project creation', async () => {
    const ctx = await createTestMcp();
    try {
      const project = ctx.db.createProject({ name: 'Existing', kind: 'code', rootPath: ctx.projDir });
      const updated = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_upsert_project', {
        rootPath: ctx.projDir.replace(/\\/g, '/').toUpperCase(),
        name: 'Updated Existing'
      });
      const updatedPayload = JSON.parse(updated.json.result.content[0].text);
      expect(updatedPayload.created).toBe(false);
      expect(ctx.db.listProjects(true)).toHaveLength(1);
      expect(ctx.db.getProject(project.id)?.name).toBe('Updated Existing');

      const miss = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_upsert_project', {
        rootPath: path.join(ctx.projDir, 'unknown-child'),
        name: 'Unknown'
      });
      expect(JSON.parse(miss.json.result.content[0].text)).toMatchObject({ ok: false, reason: 'not_found' });
      expect(ctx.db.listProjects(true)).toHaveLength(1);

      const created = await callMcpTool(ctx.status.url, ctx.token, 'launchdeck_upsert_project', {
        rootPath: path.join(ctx.projDir, 'unknown-child'),
        name: 'Explicitly Created',
        allowCreate: true
      });
      expect(JSON.parse(created.json.result.content[0].text).created).toBe(true);
      expect(ctx.db.listProjects(true)).toHaveLength(2);
    } finally { await ctx.cleanup(); }
  });
});
