import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  type DetectedProjectConfig,
  type EnvStatusInfo,
  type PlayCommand,
  type ProjectKind,
  type SecondaryAction,
  pickDeterministicAccent
} from '../../shared/types';

interface PackageJsonShape {
  name?: string;
  description?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const COVER_BASENAMES = ['cover', 'banner', 'hero', 'screenshot', 'preview', 'og-image', 'thumbnail'];
const COVER_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
const COVER_SEARCH_DIRS = ['', 'public', 'assets', 'docs', 'screenshots', '.github'];

const IGNORED_EXES = ['unins000.exe', 'uninstall.exe', 'setup.exe', 'vc_redist.x64.exe', 'unitycrashhandler64.exe'];

function readJsonSafe<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function detectPackageManager(dir: string): 'pnpm' | 'yarn' | 'bun' | 'npm' {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock'))) {
    return 'bun';
  }
  return 'npm';
}

function formatRunCommand(pm: 'pnpm' | 'yarn' | 'bun' | 'npm', scriptName: string): string {
  if (pm === 'npm') return scriptName === 'start' ? 'npm start' : `npm run ${scriptName}`;
  if (pm === 'yarn') return `yarn ${scriptName}`;
  return `${pm} ${scriptName}`;
}

function extractNodeStack(pkg: PackageJsonShape): string[] {
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const tags: string[] = [];
  const check = (key: string, label: string) => {
    if (deps[key]) tags.push(label);
  };
  check('next', 'Next.js');
  check('react', 'React');
  check('vue', 'Vue');
  check('svelte', 'Svelte');
  check('astro', 'Astro');
  check('vite', 'Vite');
  check('electron', 'Electron');
  check('tailwindcss', 'Tailwind');
  check('typescript', 'TypeScript');
  check('express', 'Express');
  check('fastify', 'Fastify');
  check('three', 'Three.js');
  check('phaser', 'Phaser');
  check('@supabase/supabase-js', 'Supabase');
  check('prisma', 'Prisma');
  return tags;
}

function detectNodeCommand(
  dir: string,
  label: string,
  relativeCwd?: string
): { playCommand: PlayCommand | null; secondary: SecondaryAction[]; stack: string[]; pkg: PackageJsonShape | null } {
  const pkgPath = path.join(dir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return { playCommand: null, secondary: [], stack: [], pkg: null };
  }
  const pkg = readJsonSafe<PackageJsonShape>(pkgPath);
  if (!pkg) {
    return { playCommand: null, secondary: [], stack: [], pkg: null };
  }

  const pm = detectPackageManager(dir);
  const scripts = pkg.scripts ?? {};
  const stack = extractNodeStack(pkg);
  if (stack.length === 0) stack.push('Node.js');

  const preferredOrder = ['dev', 'start', 'serve', 'preview'];
  let chosenScript: string | null = null;
  for (const key of preferredOrder) {
    if (scripts[key]) {
      chosenScript = key;
      break;
    }
  }

  const playCommand: PlayCommand | null = chosenScript
    ? {
        id: crypto.randomUUID(),
        label,
        command: formatRunCommand(pm, chosenScript),
        cwd: relativeCwd,
        autoOpenUrl: true
      }
    : null;

  const secondary: SecondaryAction[] = [];
  if (scripts.build && !relativeCwd) {
    secondary.push({
      id: crypto.randomUUID(),
      label: 'Run Build',
      kind: 'command',
      target: formatRunCommand(pm, 'build')
    });
  }
  if (scripts.test && !relativeCwd) {
    secondary.push({
      id: crypto.randomUUID(),
      label: 'Run Tests',
      kind: 'command',
      target: formatRunCommand(pm, 'test')
    });
  }

  return { playCommand, secondary, stack, pkg };
}

function detectPythonCommand(
  dir: string,
  label: string,
  relativeCwd?: string
): { playCommand: PlayCommand | null; stack: string[] } {
  const hasPyproject = fs.existsSync(path.join(dir, 'pyproject.toml'));
  const hasReqs = fs.existsSync(path.join(dir, 'requirements.txt'));
  const hasManage = fs.existsSync(path.join(dir, 'manage.py'));
  const hasAppPy = fs.existsSync(path.join(dir, 'app.py'));
  const hasMainPy = fs.existsSync(path.join(dir, 'main.py'));

  if (!hasPyproject && !hasReqs && !hasManage && !hasAppPy && !hasMainPy) {
    return { playCommand: null, stack: [] };
  }

  const venvPython = path.join(dir, '.venv', 'Scripts', 'python.exe');
  const altVenvPython = path.join(dir, 'venv', 'Scripts', 'python.exe');
  const pythonBin = fs.existsSync(venvPython)
    ? '.venv\\Scripts\\python.exe'
    : fs.existsSync(altVenvPython)
      ? 'venv\\Scripts\\python.exe'
      : 'python';

  const manifestText = [
    hasPyproject ? fs.readFileSync(path.join(dir, 'pyproject.toml'), 'utf-8') : '',
    hasReqs ? fs.readFileSync(path.join(dir, 'requirements.txt'), 'utf-8') : ''
  ]
    .join('\n')
    .toLowerCase();

  const stack = ['Python'];
  let command = `${pythonBin} main.py`;
  let autoOpenUrl = false;

  if (hasManage || manifestText.includes('django')) {
    stack.push('Django');
    command = `${pythonBin} manage.py runserver`;
    autoOpenUrl = true;
  } else if (manifestText.includes('streamlit')) {
    stack.push('Streamlit');
    const entry = hasAppPy ? 'app.py' : 'main.py';
    command = `${pythonBin} -m streamlit run ${entry}`;
    autoOpenUrl = true;
  } else if (manifestText.includes('fastapi') || manifestText.includes('uvicorn')) {
    stack.push('FastAPI');
    const entryMod = hasMainPy ? 'main:app' : 'app:app';
    command = `${pythonBin} -m uvicorn ${entryMod} --reload`;
    autoOpenUrl = true;
  } else if (manifestText.includes('gradio')) {
    stack.push('Gradio');
    command = `${pythonBin} ${hasAppPy ? 'app.py' : 'main.py'}`;
    autoOpenUrl = true;
  } else if (manifestText.includes('flask')) {
    stack.push('Flask');
    command = `${pythonBin} -m flask run`;
    autoOpenUrl = true;
  } else if (hasAppPy && !hasMainPy) {
    command = `${pythonBin} app.py`;
  }

  return {
    playCommand: {
      id: crypto.randomUUID(),
      label,
      command,
      cwd: relativeCwd,
      autoOpenUrl
    },
    stack
  };
}

function findExecutableInDir(dir: string): string | null {
  const candidates = ['', 'Build', 'Builds', 'bin', 'dist'];
  for (const sub of candidates) {
    const checkDir = sub ? path.join(dir, sub) : dir;
    if (!fs.existsSync(checkDir)) continue;
    try {
      const entries = fs.readdirSync(checkDir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.isFile() &&
          entry.name.toLowerCase().endsWith('.exe') &&
          !IGNORED_EXES.includes(entry.name.toLowerCase())
        ) {
          return path.join(checkDir, entry.name);
        }
      }
    } catch {
      // Ignore unreadable folders
    }
  }
  return null;
}

function findCoverImageInDir(dir: string): string | null {
  for (const sub of COVER_SEARCH_DIRS) {
    const checkDir = sub ? path.join(dir, sub) : dir;
    if (!fs.existsSync(checkDir)) continue;
    try {
      const entries = fs.readdirSync(checkDir, { withFileTypes: true });
      for (const base of COVER_BASENAMES) {
        for (const ext of COVER_EXTENSIONS) {
          const target = `${base}${ext}`;
          const match = entries.find((e) => e.isFile() && e.name.toLowerCase() === target);
          if (match) {
            return path.join(checkDir, match.name);
          }
        }
      }
    } catch {
      // Ignore unreadable folders
    }
  }
  return null;
}

function formatFolderName(folderName: string): string {
  return folderName
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function detectAiToolFingerprints(dir: string): string[] {
  const found = new Set<string>();
  const exists = (rel: string) => fs.existsSync(path.join(dir, rel));

  if (exists('.antigravity') || exists('.gemini') || exists('.agents') || exists('GEMINI.md')) {
    found.add('Antigravity');
  }
  if (exists('.cursor') || exists('.cursorrules')) {
    found.add('Cursor');
  }
  if (exists('.claude') || exists('CLAUDE.md')) {
    found.add('Claude Code');
  }
  if (exists('.windsurfrules') || exists('.windsurf')) {
    found.add('Windsurf');
  }
  return Array.from(found);
}

function collectRepoSpecFiles(dir: string): Array<{ title: string; filePath: string; content: string }> {
  const candidates = ['AGENTS.md', 'CLAUDE.md', 'README.md'];
  const specs: Array<{ title: string; filePath: string; content: string }> = [];
  const MAX_CHARS = 50_000;

  for (const filename of candidates) {
    const fullPath = path.join(dir, filename);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      const raw = fs.readFileSync(fullPath, 'utf-8');
      if (!raw.trim()) continue;
      specs.push({
        title: filename,
        filePath: fullPath,
        content: raw.slice(0, MAX_CHARS)
      });
    } catch {
      // Ignore unreadable files
    }
  }
  return specs;
}

function hasCSharpProjectFile(dir: string): boolean {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.some(
      (e) =>
        e.isFile() &&
        (e.name.toLowerCase().endsWith('.sln') || e.name.toLowerCase().endsWith('.csproj'))
    );
  } catch {
    return false;
  }
}

function isUnityProjectFolder(dir: string): boolean {
  return (
    fs.existsSync(path.join(dir, 'ProjectSettings', 'ProjectVersion.txt')) ||
    (fs.existsSync(path.join(dir, 'ProjectSettings')) && fs.existsSync(path.join(dir, 'Assets')))
  );
}

export function isLikelyProjectFolder(folderPath: string): boolean {
  try {
    if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) return false;
  } catch {
    return false;
  }

  const markers = [
    'package.json',
    'pyproject.toml',
    'requirements.txt',
    'manage.py',
    'main.py',
    'app.py',
    'Cargo.toml',
    'go.mod',
    'project.godot',
    'default.project.json',
    '.launchdeck.json',
    'index.html',
    '.git'
  ];
  for (const m of markers) {
    if (fs.existsSync(path.join(folderPath, m))) return true;
  }
  if (isUnityProjectFolder(folderPath)) return true;
  if (hasCSharpProjectFile(folderPath)) return true;
  if (findExecutableInDir(folderPath)) return true;

  // Check monorepo frontend/backend pairs
  for (const sub of ['frontend', 'backend', 'client', 'server', 'web', 'api']) {
    if (
      fs.existsSync(path.join(folderPath, sub, 'package.json')) ||
      fs.existsSync(path.join(folderPath, sub, 'pyproject.toml'))
    ) {
      return true;
    }
  }
  return false;
}

export function detectProjectInFolder(folderPath: string): DetectedProjectConfig {
  const resolved = path.resolve(folderPath);
  const folderName = path.basename(resolved);
  let name = formatFolderName(folderName);
  let description = '';
  let kind: ProjectKind = 'code';
  let executablePath: string | null = null;
  const playCommands: PlayCommand[] = [];
  const secondaryActions: SecondaryAction[] = [];
  const stackSet = new Set<string>();

  // 1. Check root Node project
  const rootNode = detectNodeCommand(resolved, 'Dev Server');
  if (rootNode.pkg) {
    if (rootNode.pkg.description) description = rootNode.pkg.description;
    if (rootNode.playCommand) playCommands.push(rootNode.playCommand);
    secondaryActions.push(...rootNode.secondary);
    rootNode.stack.forEach((s) => stackSet.add(s));
  }

  // 2. Check root Python project
  if (playCommands.length === 0) {
    const rootPy = detectPythonCommand(resolved, 'Python App');
    if (rootPy.playCommand) {
      playCommands.push(rootPy.playCommand);
      rootPy.stack.forEach((s) => stackSet.add(s));
    }
  }

  // 3. Check monorepo frontend+backend / client+server if no root play command
  if (playCommands.length === 0) {
    const pairs: Array<[string, string]> = [
      ['backend', 'Backend'],
      ['server', 'Server'],
      ['api', 'API'],
      ['frontend', 'Frontend'],
      ['client', 'Client'],
      ['web', 'Web']
    ];
    for (const [sub, label] of pairs) {
      const subDir = path.join(resolved, sub);
      if (!fs.existsSync(subDir)) continue;
      const subNode = detectNodeCommand(subDir, label, sub);
      if (subNode.playCommand) {
        playCommands.push(subNode.playCommand);
        subNode.stack.forEach((s) => stackSet.add(s));
        continue;
      }
      const subPy = detectPythonCommand(subDir, label, sub);
      if (subPy.playCommand) {
        playCommands.push(subPy.playCommand);
        subPy.stack.forEach((s) => stackSet.add(s));
      }
    }
  }

  // 4. Game engines, Native stacks & Executables
  const isUnity = isUnityProjectFolder(resolved);
  const isGodot = fs.existsSync(path.join(resolved, 'project.godot'));
  const isRojo = fs.existsSync(path.join(resolved, 'default.project.json'));
  const isRust = fs.existsSync(path.join(resolved, 'Cargo.toml'));
  const isGo = fs.existsSync(path.join(resolved, 'go.mod'));
  const isCSharp = hasCSharpProjectFile(resolved);
  if (isUnity) stackSet.add('Unity');
  if (isGodot) stackSet.add('Godot');
  if (isRojo) stackSet.add('Roblox / Rojo');
  if (isRust) stackSet.add('Rust');
  if (isGo) stackSet.add('Go');
  if (isCSharp) stackSet.add('C#');

  const foundExe = findExecutableInDir(resolved);
  if (foundExe) {
    if (playCommands.length === 0) {
      kind = 'executable';
      executablePath = foundExe;
    } else {
      secondaryActions.push({
        id: crypto.randomUUID(),
        label: `Launch ${path.basename(foundExe)}`,
        kind: 'executable',
        target: foundExe
      });
    }
  }

  // 5. Fallback static HTML
  if (playCommands.length === 0 && kind === 'code' && fs.existsSync(path.join(resolved, 'index.html'))) {
    stackSet.add('HTML');
    playCommands.push({
      id: crypto.randomUUID(),
      label: 'Static Server',
      command: 'npx --yes serve .',
      autoOpenUrl: true
    });
  }

  const detectedCoverPath = findCoverImageInDir(resolved);
  const aiTools = detectAiToolFingerprints(resolved);
  const repoSpecFiles = collectRepoSpecFiles(resolved);

  return {
    name,
    kind,
    description,
    rootPath: resolved,
    executablePath,
    playCommands,
    secondaryActions,
    aiTools,
    techStack: Array.from(stackSet),
    detectedCoverPath,
    repoSpecFiles,
    accentColor: pickDeterministicAccent(name)
  };
}

const ENV_EXAMPLE_CANDIDATES = ['.env.example', '.env.sample', '.env.local.example'];
const ENV_ACTUAL_CANDIDATES = ['.env', '.env.local'];

export function checkEnvStatusForFolder(rootPath: string | null): EnvStatusInfo {
  if (!rootPath || !fs.existsSync(rootPath)) {
    return {
      hasExample: false,
      hasEnv: false,
      missingEnv: false,
      exampleFile: null,
      envFile: null
    };
  }

  let exampleFile: string | null = null;
  for (const candidate of ENV_EXAMPLE_CANDIDATES) {
    const full = path.join(rootPath, candidate);
    if (fs.existsSync(full)) {
      exampleFile = candidate;
      break;
    }
  }

  let envFile: string | null = null;
  for (const candidate of ENV_ACTUAL_CANDIDATES) {
    const full = path.join(rootPath, candidate);
    if (fs.existsSync(full)) {
      envFile = candidate;
      break;
    }
  }

  const hasExample = Boolean(exampleFile);
  const hasEnv = Boolean(envFile);
  return {
    hasExample,
    hasEnv,
    missingEnv: hasExample && !hasEnv,
    exampleFile,
    envFile
  };
}

export function createEnvFromExampleForFolder(
  rootPath: string | null
): { created: boolean; envPath: string | null } {
  if (!rootPath || !fs.existsSync(rootPath)) {
    return { created: false, envPath: null };
  }
  const status = checkEnvStatusForFolder(rootPath);
  if (!status.exampleFile) {
    return { created: false, envPath: null };
  }
  const targetPath = path.join(rootPath, '.env');
  if (fs.existsSync(targetPath)) {
    return { created: false, envPath: targetPath };
  }
  const sourcePath = path.join(rootPath, status.exampleFile);
  fs.copyFileSync(sourcePath, targetPath);
  return { created: true, envPath: targetPath };
}
