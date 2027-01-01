import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export type CanonicalizeOptions = {
  platform?: 'win32' | 'posix';
  resolveSymlink?: (p: string) => string;
};

export function canonicalizePath(
  input: string | null | undefined,
  opts: CanonicalizeOptions = {}
): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const platform = opts.platform ?? (process.platform === 'win32' ? 'win32' : 'posix');
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  let value = input.trim();
  if (/^file:/i.test(value)) {
    try {
      value = fileURLToPath(value, { windows: platform === 'win32' });
    } catch {
      return null;
    }
  } else {
    try { value = decodeURIComponent(value); } catch { /* keep malformed or literal percent sequences unchanged */ }
  }
  const resolved = pathApi.resolve(value);
  let normalized = resolved;
  const nativePlatform = process.platform === platform;
  if (nativePlatform && fs.existsSync(resolved)) {
    try {
      normalized = (opts.resolveSymlink ?? ((p) => fs.realpathSync.native(p)))(resolved);
    } catch {
      normalized = resolved;
    }
  } else if (opts.resolveSymlink) {
    try {
      normalized = opts.resolveSymlink(resolved);
    } catch {
      normalized = resolved;
    }
  }
  normalized = pathApi.normalize(normalized);
  const root = pathApi.parse(normalized).root;
  while (normalized.length > root.length && /[\\/]$/.test(normalized)) {
    normalized = normalized.slice(0, -1);
  }
  return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function canonicalizeUrl(input: string | null | undefined): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const url = new URL(input.trim());
    url.protocol = url.protocol.toLowerCase();
    url.hostname = url.hostname.toLowerCase();
    url.hash = '';
    if ((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) {
      url.port = '';
    }
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    return url.toString();
  } catch {
    return null;
  }
}

export function canonicalizeGitRemote(input: string | null | undefined): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  let value = input.trim();
  const scp = value.match(/^(?:[^@/]+@)?([^:]+):(.+)$/);
  if (scp && !value.includes('://')) value = `ssh://${scp[1]}/${scp[2]}`;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const repo = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').toLowerCase();
    return host && repo ? `${host}/${repo}` : null;
  } catch {
    return null;
  }
}
