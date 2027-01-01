import { describe, expect, it } from 'vitest';
import { canonicalizeGitRemote, canonicalizePath, canonicalizeUrl } from '../canonicalize';

describe('canonicalization helpers', () => {
  it('normalizes Windows paths independent of the host platform', () => {
    expect(canonicalizePath('C:/Users/Name/Área de Trabalho/', { platform: 'win32' })).toBe('c:\\users\\name\\área de trabalho');
    expect(canonicalizePath('C:/Users/%C3%81rea%20de%20Trabalho', { platform: 'win32' })).toBe('c:\\users\\área de trabalho');
    expect(canonicalizePath('C:\\', { platform: 'win32' })).toBe('c:\\');
  });

  it('normalizes POSIX separators and keeps the root separator', () => {
    expect(canonicalizePath('/work/project///', { platform: 'posix' })).toBe('/work/project');
    expect(canonicalizePath('/', { platform: 'posix' })).toBe('/');
  });

  it('strips URL fragments and default ports while preserving queries', () => {
    expect(canonicalizeUrl('HTTPS://EXAMPLE.COM:443/app/?mode=dev#section')).toBe('https://example.com/app?mode=dev');
  });

  it('maps SSH, scp-style, and HTTPS remotes to one key', () => {
    const expected = 'github.com/org/repo';
    expect(canonicalizeGitRemote('git@github.com:Org/Repo.git')).toBe(expected);
    expect(canonicalizeGitRemote('ssh://git@github.com/Org/Repo.git')).toBe(expected);
    expect(canonicalizeGitRemote('https://github.com/Org/Repo.git')).toBe(expected);
  });
});
