import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AppSettings, ExternalToolConfig } from '../../shared/types';

interface BuiltinToolSpec {
  id: string;
  name: string;
  cliNames: string[];
  winPaths: string[];
}

const LOCAL_APP_DATA = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
const PROGRAM_FILES = process.env.ProgramFiles ?? 'C:\\Program Files';

const BUILTIN_TOOLS: BuiltinToolSpec[] = [
  {
    id: 'vscode',
    name: 'VS Code',
    cliNames: ['code.cmd', 'code'],
    winPaths: [
      path.join(LOCAL_APP_DATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(PROGRAM_FILES, 'Microsoft VS Code', 'Code.exe')
    ]
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    cliNames: ['antigravity.cmd', 'antigravity', 'agy.cmd', 'agy'],
    winPaths: [
      path.join(LOCAL_APP_DATA, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(LOCAL_APP_DATA, 'Programs', 'Google Antigravity', 'Antigravity.exe'),
      path.join(LOCAL_APP_DATA, 'Antigravity', 'Antigravity.exe')
    ]
  },
  {
    id: 'cursor',
    name: 'Cursor',
    cliNames: ['cursor.cmd', 'cursor'],
    winPaths: [
      path.join(LOCAL_APP_DATA, 'Programs', 'cursor', 'Cursor.exe'),
      path.join(LOCAL_APP_DATA, 'Cursor', 'Cursor.exe')
    ]
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    cliNames: ['windsurf.cmd', 'windsurf'],
    winPaths: [path.join(LOCAL_APP_DATA, 'Programs', 'Windsurf', 'Windsurf.exe')]
  },
  {
    id: 'terminal',
    name: 'Terminal',
    cliNames: ['wt.exe', 'pwsh.exe', 'powershell.exe'],
    winPaths: [
      path.join(LOCAL_APP_DATA, 'Microsoft', 'WindowsApps', 'wt.exe'),
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    ]
  }
];

function findInPath(cmdName: string): string | null {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmdName], {
      windowsHide: true,
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .toString('utf-8')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    return out[0] ?? null;
  } catch {
    return null;
  }
}

function detectBuiltinPath(spec: BuiltinToolSpec): string | null {
  for (const p of spec.winPaths) {
    if (fs.existsSync(p)) return p;
  }
  for (const cli of spec.cliNames) {
    const found = findInPath(cli);
    if (found) return found;
  }
  return null;
}

export function listExternalTools(settings: AppSettings): ExternalToolConfig[] {
  const result: ExternalToolConfig[] = BUILTIN_TOOLS.map((spec) => {
    const override = settings.toolOverrides[spec.id]?.trim();
    if (override) {
      return {
        id: spec.id,
        name: spec.name,
        commandOrPath: override,
        detected: true,
        isCustom: false
      };
    }
    const detected = detectBuiltinPath(spec);
    return {
      id: spec.id,
      name: spec.name,
      commandOrPath: detected ?? '',
      detected: Boolean(detected),
      isCustom: false
    };
  });

  for (const custom of settings.customTools) {
    result.push({
      id: custom.id,
      name: custom.name,
      commandOrPath: custom.commandOrPath,
      detected: Boolean(custom.commandOrPath.trim()),
      isCustom: true
    });
  }

  return result;
}

export function openTargetInTool(toolId: string, targetPath: string, settings: AppSettings): void {
  const tools = listExternalTools(settings);
  const tool = tools.find((t) => t.id === toolId);
  if (!tool || !tool.commandOrPath) {
    throw new Error(`Tool "${toolId}" is not installed or configured. Set its path in Settings.`);
  }

  const resolvedTarget = path.resolve(targetPath);
  const bin = tool.commandOrPath;
  const lowerBin = bin.toLowerCase();

  // Windows Terminal needs `-d <dir>`
  if (lowerBin.endsWith('wt.exe') || lowerBin === 'wt') {
    const child = spawn(bin, ['-d', resolvedTarget], { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }

  // PowerShell fallback
  if (lowerBin.endsWith('powershell.exe') || lowerBin.endsWith('pwsh.exe')) {
    const child = spawn(bin, ['-NoExit', '-Command', `Set-Location -LiteralPath '${resolvedTarget.replace(/'/g, "''")}'`], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    return;
  }

  // .cmd wrappers (like code.cmd) need shell: true on Windows
  const needsShell = process.platform === 'win32' && (lowerBin.endsWith('.cmd') || lowerBin.endsWith('.bat'));
  const child = spawn(bin, [resolvedTarget], {
    detached: true,
    shell: needsShell,
    windowsHide: needsShell,
    stdio: 'ignore'
  });
  child.unref();
}
