import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PassThrough } from 'stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));
vi.mock('child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('child_process')>()), spawn: spawnMock }));

import { LaunchdeckDatabase } from '../database';
import { LiveAgentSessionService, parseAgyModels, parseAgyUsage, resolveAgyBinary } from '../liveAgentSession';

class FakeChild extends EventEmitter {
  pid = 42001;
  exitCode: number | null = null;
  killed = false;
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  input = '';
  constructor() {
    super();
    this.stdin.on('data', (chunk: Buffer) => { this.input += chunk.toString(); });
    this.stdin.on('finish', () => setImmediate(() => this.emit('close', 0, null)));
  }
  kill = vi.fn(() => {
    this.killed = true;
    this.exitCode = 0;
    this.emit('close', 0, null);
    return true;
  });
}

const dirs: string[] = [];
const dbs: LaunchdeckDatabase[] = [];

async function setup(settings?: { maxTurns?: number; idleMinutes?: number }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-live-agent-'));
  dirs.push(dir);
  const binary = path.join(dir, 'agy.exe');
  fs.writeFileSync(binary, 'test stub');
  const db = await LaunchdeckDatabase.open(path.join(dir, 'launchdeck.db'));
  dbs.push(db);
  const project = db.createProject({ name: 'Agent test', kind: 'code', rootPath: dir });
  db.updateSettings({ liveAgent: { cliPath: binary, maxTurns: settings?.maxTurns ?? 8, idleMinutes: settings?.idleMinutes ?? 8 } });
  const children: FakeChild[] = [];
  spawnMock.mockImplementation((_binary: string, args: string[]) => {
    const child = new FakeChild();
    if (_binary.toLowerCase().includes('taskkill')) {
      const target = children.find((candidate) => candidate.pid === Number(args?.[1]));
      if (target) {
        target.killed = true;
        target.exitCode = 0;
        target.emit('close', 0, null);
      }
      setImmediate(() => child.emit('close', 0, null));
      return child;
    }
    if (args?.includes('usage')) {
      setImmediate(() => {
        child.stdout.end(JSON.stringify([{ group: 'Gemini Flash', remaining_percent: 80 }]));
        child.exitCode = 0;
        child.emit('close', 0, null);
      });
    } else {
      children.push(child);
    }
    return child;
  });
  const states: unknown[] = [];
  const deltas: Array<{ projectId: string; delta: string }> = [];
  const eventOrder: string[] = [];
  const service = new LiveAgentSessionService({
    db,
    onState: (state) => { states.push(state); eventOrder.push('state'); },
    onDelta: (projectId, delta) => { deltas.push({ projectId, delta }); eventOrder.push('delta'); }
  });
  return { db, project, service, children, states, deltas, eventOrder, binary };
}

function emitResult(child: FakeChild, response: string, inputTokens: number, outputTokens: number, status = 'SUCCESS') {
  child.stdout.write(`${JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: response } })}\n`);
  child.stdout.write(`${JSON.stringify({ event: 'result', result: { status, conversation_id: 'conv-1', response, usage: { input_tokens: inputTokens, output_tokens: outputTokens }, ...(status !== 'SUCCESS' ? { error: 'quota exceeded' } : {}) } })}\n`);
}

async function waitForSpawn(children: FakeChild[], count: number) {
  for (let attempt = 0; children.length < count && attempt < 10; attempt += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(children).toHaveLength(count);
}

afterEach(() => {
  vi.clearAllMocks();
  while (dbs.length) dbs.pop()!.close();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('LiveAgentSessionService', () => {
  it('spawns only on send, parses stream-json, and computes per-turn token deltas', async () => {
    const { project, service, children, deltas, eventOrder, states } = await setup();
    expect(service.hasActiveSessions()).toBe(false);
    const first = service.send(project.id, 'Change the button', { model: 'model-a', preferSingleAgentHint: true });
    await waitForSpawn(children, 1);
    const child = children[0];
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(child.input).toContain('Preference: Handle this directly');
    child.stdout.write(`${JSON.stringify({ event: 'init', conversation_id: 'conv-1' })}\n`);
    emitResult(child, 'Done', 100, 20);
    const firstState = await first;
    expect(firstState).toMatchObject({ status: 'idle', conversationId: 'conv-1', turnCount: 1, lastTurnUsage: { inputTokens: 100, outputTokens: 20 } });
    expect(eventOrder.slice(-2)).toEqual(['delta', 'state']);
    expect(states.at(-1)).toMatchObject({ streamBuffer: 'Done' });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(deltas).toEqual([{ projectId: project.id, delta: 'Done' }]);

    const second = service.send(project.id, 'Continue', { model: 'model-a' });
    await new Promise<void>((resolve) => setImmediate(resolve));
    emitResult(child, 'Finished', 145, 28);
    const secondState = await second;
    expect(secondState.lastTurnUsage).toEqual({ inputTokens: 45, outputTokens: 8 });
    expect(secondState.sessionUsage).toEqual({ inputTokens: 145, outputTokens: 28 });
    expect(children).toHaveLength(1);
  });

  it('uses final result.response when deltas are missing, persists to agent_messages without polluting prompt_entries, and gracefully ends a warm worker', async () => {
    const { project, db, service, children, states } = await setup();
    const turn = service.send(project.id, 'Explain the change');
    await waitForSpawn(children, 1);
    children[0].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'conv-final', response: '# Complete answer\n\nFull Markdown body.', usage: { input_tokens: 4, output_tokens: 9 } } })}\n`);
    const completed = await turn;

    expect(completed.streamBuffer).toBe('# Complete answer\n\nFull Markdown body.');
    expect(completed.sessionActive).toBe(true);
    expect(completed.threadId).toBeTruthy();
    // Prompts & Notes vault must NOT be polluted with Live Agent Log cards
    expect(db.listPrompts(project.id)).toEqual([]);
    const conversations = db.listAgentConversations(project.id);
    expect(conversations).toHaveLength(1);
    expect(conversations[0]).toMatchObject({
      title: 'Explain the change',
      agyConversationId: 'conv-final',
      messageCount: 2
    });
    const messages = db.listAgentMessages(conversations[0].id);
    expect(messages).toMatchObject([
      { role: 'user', content: 'Explain the change', status: 'done' },
      {
        role: 'assistant',
        content: '# Complete answer\n\nFull Markdown body.',
        status: 'done',
        usage: { inputTokens: 4, outputTokens: 9 }
      }
    ]);
    expect(service.getActiveStates()).toHaveLength(1);

    await service.end(project.id);
    expect(children[0].stdin.writableEnded).toBe(true);
    expect(service.getActiveStates()).toHaveLength(0);
    expect(states.at(-1)).toMatchObject({ projectId: project.id, sessionActive: false });
  });

  it('switches between multiple threads via --conversation, captures tool steps, marks stopped messages aborted, and recycles on approvalMode change', async () => {
    const { project, db, service, children } = await setup();

    // Thread 1
    const conv1 = await service.createConversation({ projectId: project.id, title: 'New Chat' });
    const turn1 = service.send(project.id, 'Inspect package.json', { conversationId: conv1.id, model: 'model-a' });
    await waitForSpawn(children, 1);
    children[0].stdout.write(`${JSON.stringify({ event: 'step_update', step_update: { step_id: 's1', step_type: 'read_file', state: 'DONE', path: 'package.json' } })}\n`);
    children[0].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'agy-thread-1', response: 'Read package.json', usage: { input_tokens: 15, output_tokens: 5 } } })}\n`);
    await turn1;

    // Thread 1 auto-titled & stored tool event
    expect(db.getAgentConversation(conv1.id)?.title).toBe('Inspect package.json');
    expect(db.listAgentMessages(conv1.id)[1].toolEvents).toHaveLength(1);

    // "+ New Chat" creates Thread 2 and gracefully ends Thread 1's warm worker
    const conv2 = await service.createConversation({ projectId: project.id, title: 'New Chat' });
    expect(service.hasActiveSessions()).toBe(false);
    const turn2 = service.send(project.id, 'Refactor theme', { conversationId: conv2.id, model: 'model-a' });
    await waitForSpawn(children, 2);
    children[1].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'agy-thread-2', response: 'Refactored!', usage: { input_tokens: 20, output_tokens: 10 } } })}\n`);
    await turn2;

    // Switching back to Thread 1 ends Thread 2's worker and spawns with --conversation agy-thread-1
    const resume1 = service.send(project.id, 'Continue on package.json', { conversationId: conv1.id, model: 'model-a' });
    await waitForSpawn(children, 3);
    const argsForThread1 = spawnMock.mock.calls.at(-1)?.[1] as string[];
    expect(argsForThread1).toContain('--conversation');
    expect(argsForThread1).toContain('agy-thread-1');

    // Stopping mid-stream marks the newest assistant message as 'aborted'
    const stopP = service.stop(project.id);
    await expect(resume1).rejects.toThrow('Live agent session stopped.');
    await stopP;
    const thread1Msgs = db.listAgentMessages(conv1.id);
    expect(thread1Msgs.at(-1)?.status).toBe('aborted');

    // Changing approvalMode recycles warm worker
    const turn3 = service.send(project.id, 'Check approval mode', { conversationId: conv2.id, model: 'model-a' });
    await waitForSpawn(children, 4);
    children[3].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'agy-thread-2', response: 'Checked', usage: { input_tokens: 5, output_tokens: 2 } } })}\n`);
    await turn3;

    db.updateSettings({ liveAgent: { approvalMode: 'auto' } });
    const turn4 = service.send(project.id, 'Now with auto mode', { conversationId: conv2.id, model: 'model-a' });
    await waitForSpawn(children, 5);
    const autoArgs = spawnMock.mock.calls.at(-1)?.[1] as string[];
    expect(autoArgs).toContain('--mode');
    expect(autoArgs).toContain('auto');
    children[4].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'agy-thread-2', response: 'Done auto', usage: { input_tokens: 6, output_tokens: 3 } } })}\n`);
    await turn4;
  });

  it('recycles the process when model or effort changes and uses the verified conversation flag', async () => {
    const { project, service, children } = await setup();
    const first = service.send(project.id, 'First', { model: 'model-a', effort: 'low' });
    await waitForSpawn(children, 1);
    emitResult(children[0], 'Done', 20, 10);
    await first;
    const second = service.send(project.id, 'Second', { model: 'model-b', effort: 'high' });
    await waitForSpawn(children, 2);
    expect(children[0].killed).toBe(true);
    const sessionArgs = [...spawnMock.mock.calls].reverse().find((call) => (call[1] as string[]).includes('--conversation'))?.[1] as string[] | undefined;
    expect(sessionArgs).toContain('--conversation');
    expect(sessionArgs).toContain('conv-1');
    emitResult(children[1], 'Done again', 45, 25);
    await second;
  });

  it('surfaces result errors, rotates at the session limit, and stops all workers', async () => {
    const { project, service, children } = await setup({ maxTurns: 1 });
    const failed = service.send(project.id, 'Fail');
    await waitForSpawn(children, 1);
    emitResult(children[0], '', 0, 0, 'ERROR');
    await expect(failed).rejects.toThrow('quota exceeded');
    const successful = service.send(project.id, 'Try again');
    await new Promise<void>((resolve) => setImmediate(resolve));
    emitResult(children[0], 'Done', 10, 4);
    await successful;
    expect(children[0].stdin.writableEnded).toBe(true);
    expect(service.hasActiveSessions()).toBe(false);

    const next = service.send(project.id, 'New session');
    await waitForSpawn(children, 2);
    emitResult(children[1], 'Okay', 3, 2);
    await next;
    await service.stopAll();
    expect(service.hasActiveSessions()).toBe(false);
  });

  it('resolves explicit CLI paths and ignores the Antigravity desktop executable override', async () => {
    const { db, binary } = await setup();
    db.updateSettings({ toolOverrides: { antigravity: path.join(path.dirname(binary), 'Antigravity.exe') } });
    expect(resolveAgyBinary(db.getSettings())).toBe(binary);
  });

  it('runs two independent project sessions concurrently, resumes after graceful end, and drops buffered chunks on stop', async () => {
    const { db, project: projectA, service, children, deltas } = await setup();
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-live-agent-b-'));
    dirs.push(dirB);
    const projectB = db.createProject({ name: 'Second App', kind: 'code', rootPath: dirB });

    // Start independent sessions for Project A and Project B
    const turnA = service.send(projectA.id, 'Work on A', { model: 'model-a' });
    await waitForSpawn(children, 1);
    const turnB = service.send(projectB.id, 'Work on B', { model: 'model-b' });
    await waitForSpawn(children, 2);

    children[0].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'conv-A', response: 'Reply A', usage: { input_tokens: 10, output_tokens: 5 } } })}\n`);
    children[1].stdout.write(`${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', conversation_id: 'conv-B', response: 'Reply B', usage: { input_tokens: 12, output_tokens: 6 } } })}\n`);
    await Promise.all([turnA, turnB]);

    expect(service.getActiveStates()).toHaveLength(2);
    expect(service.getState(projectA.id)?.conversationId).toBe('conv-A');
    expect(service.getState(projectB.id)?.conversationId).toBe('conv-B');

    // Ending Project A leaves Project B active
    await service.end(projectA.id);
    expect(service.getActiveStates()).toHaveLength(1);
    expect(service.getActiveStates()[0].projectId).toBe(projectB.id);

    // Next turn on Project A resumes conv-A automatically via --conversation
    const resumedA = service.send(projectA.id, 'Follow up on A', { model: 'model-a' });
    await waitForSpawn(children, 3);
    const resumeArgs = spawnMock.mock.calls.at(-1)?.[1] as string[];
    expect(resumeArgs).toContain('--conversation');
    expect(resumeArgs).toContain('conv-A');

    // Emit partial delta and immediately stop mid-stream -> stale buffered delta must NOT leak
    const deltasBeforeStop = deltas.length;
    children[2].stdout.write(`${JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: 'stale-tail' } })}\n`);
    await new Promise<void>((resolve) => setImmediate(resolve));
    const stopPromise = service.stop(projectA.id);
    await expect(resumedA).rejects.toThrow('Live agent session stopped.');
    await stopPromise;
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(deltas.slice(deltasBeforeStop)).toEqual([]);

    // endAll cleans up Project B cleanly
    await service.endAll();
    expect(service.hasActiveSessions()).toBe(false);
  });
});

describe('agy output parsers', () => {
  it('parses model rows and quota buckets without turning unknown schemas into false data', () => {
    expect(parseAgyModels('Models:\nfast-model  Fast model\npro-model  Pro model')).toHaveLength(2);
    expect(parseAgyUsage(JSON.stringify([{ group: 'Gemini Flash', remaining_percent: 72, reset_at: '2027-01-02T00:00:00Z' }])))
      .toMatchObject([{ group: 'Gemini Flash', remainingPercent: 72 }]);
    expect(parseAgyUsage('{"unrecognized":true}')).toBeNull();
  });

  it('parses the installed CLI tab-separated models and nested usage JSON', () => {
    expect(parseAgyModels('Fetching available models...\ngemini-4-neon-high\tGemini Neon (High)\nclaude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)'))
      .toEqual([
        { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
        { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' }
      ]);
    expect(parseAgyUsage(JSON.stringify({ command: { data: { groups: [{
      name: 'Gemini Models',
      buckets: [
        { name: 'Weekly Limit Remaining', remaining_fraction: 0.048, reset_time: '2027-01-03T20:57:40Z' },
        { name: 'Five Hour Limit Remaining', remaining_fraction: 0.99 }
      ]
    }] } } }))).toEqual([
      { group: 'Gemini Models · Weekly Limit Remaining', remainingPercent: 4.8, resetAt: '2027-01-03T20:57:40Z' },
      { group: 'Gemini Models · Five Hour Limit Remaining', remainingPercent: 99, resetAt: null }
    ]);
  });
});
