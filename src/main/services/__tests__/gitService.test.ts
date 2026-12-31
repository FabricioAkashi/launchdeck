import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { getGitStatusForFolder, normalizeGitRemoteUrl } from '../gitService';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('gitService', () => {
  it('normalizes SSH and HTTPS git remotes cleanly', () => {
    expect(normalizeGitRemoteUrl('git@github.com:octocat/launchdeck.git')).toBe(
      'https://github.com/octocat/launchdeck'
    );
    expect(normalizeGitRemoteUrl('ssh://git@gitlab.com/team/app.git')).toBe(
      'https://gitlab.com/team/app'
    );
    expect(normalizeGitRemoteUrl('https://github.com/octocat/launchdeck.git')).toBe(
      'https://github.com/octocat/launchdeck'
    );
  });

  it('reads branch, dirty count, commit, and remote from a real repo', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-git-'));
    tempDirs.push(dir);

    execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'test@launchdeck.local'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'Launchdeck Test'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:test/demo.git'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\n');
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'dirty.txt'), 'untracked');

    const status = await getGitStatusForFolder(dir);
    expect(status.isRepo).toBe(true);
    expect(status.branch).toBe('main');
    expect(status.dirtyCount).toBe(1);
    expect(status.lastCommitMessage).toBe('Initial commit');
    expect(status.remoteUrl).toBe('https://github.com/test/demo');
  });
});
