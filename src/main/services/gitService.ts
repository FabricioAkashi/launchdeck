import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { GitStatusInfo } from '../../shared/types';

function runGit(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      { cwd, timeout: 2500, windowsHide: true, maxBuffer: 512 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
}

export function normalizeGitRemoteUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // git@github.com:user/repo.git -> https://github.com/user/repo
  const scpMatch = trimmed.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
  if (scpMatch) {
    return `https://${scpMatch[1]}/${scpMatch[2]}`;
  }

  // ssh://git@github.com/user/repo.git -> https://github.com/user/repo
  const sshMatch = trimmed.match(/^ssh:\/\/git@([^/]+)\/(.+?)(?:\.git)?$/);
  if (sshMatch) {
    return `https://${sshMatch[1]}/${sshMatch[2]}`;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed.replace(/\.git$/, '');
  }

  return null;
}

export async function getGitStatusForFolder(folderPath: string | null): Promise<GitStatusInfo> {
  const empty: GitStatusInfo = {
    isRepo: false,
    branch: null,
    dirtyCount: 0,
    lastCommitHash: null,
    lastCommitMessage: null,
    lastCommitDate: null,
    remoteUrl: null
  };

  if (!folderPath || !fs.existsSync(folderPath)) return empty;
  // Quick check to avoid spawning git unnecessarily on non-repos
  const gitCheck = await runGit(folderPath, ['rev-parse', '--is-inside-work-tree']);
  if (gitCheck !== 'true') {
    if (!fs.existsSync(path.join(folderPath, '.git'))) return empty;
  }

  const [branch, porcelain, logLine, remoteRaw] = await Promise.all([
    runGit(folderPath, ['rev-parse', '--abbrev-ref', 'HEAD']),
    runGit(folderPath, ['status', '--porcelain']),
    runGit(folderPath, ['log', '-1', '--format=%h|%s|%cI']),
    runGit(folderPath, ['remote', 'get-url', 'origin'])
  ]);

  const dirtyCount = porcelain ? porcelain.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0;

  let lastCommitHash: string | null = null;
  let lastCommitMessage: string | null = null;
  let lastCommitDate: string | null = null;
  if (logLine) {
    const parts = logLine.split('|');
    lastCommitHash = parts[0] || null;
    lastCommitDate = parts.length >= 3 ? parts[parts.length - 1] || null : null;
    lastCommitMessage = parts.length >= 3 ? parts.slice(1, -1).join('|') || null : parts[1] || null;
  }

  return {
    isRepo: true,
    branch: branch || 'HEAD',
    dirtyCount,
    lastCommitHash,
    lastCommitMessage,
    lastCommitDate,
    remoteUrl: normalizeGitRemoteUrl(remoteRaw)
  };
}
