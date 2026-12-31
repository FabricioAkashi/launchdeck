import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkEnvStatusForFolder,
  createEnvFromExampleForFolder,
  detectProjectInFolder,
  isLikelyProjectFolder
} from '../detector';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ld-det-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('detector', () => {
  it('detects pnpm + React + Vite project with cover art', () => {
    const dir = makeTempDir('node-vite');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'my-ai-dashboard',
        description: 'AI generated dashboard',
        scripts: { dev: 'vite', build: 'vite build' },
        dependencies: { react: '^19.0.0' },
        devDependencies: { vite: '^6.0.0', typescript: '^5.0.0', tailwindcss: '^4.0.0' }
      })
    );
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0');
    fs.mkdirSync(path.join(dir, 'public'));
    fs.writeFileSync(path.join(dir, 'public', 'cover.png'), Buffer.from([137, 80, 78, 71]));

    expect(isLikelyProjectFolder(dir)).toBe(true);
    const detected = detectProjectInFolder(dir);
    expect(detected.kind).toBe('code');
    expect(detected.playCommands).toHaveLength(1);
    expect(detected.playCommands[0].command).toBe('pnpm dev');
    expect(detected.secondaryActions.some((a) => a.target === 'pnpm build')).toBe(true);
    expect(detected.techStack).toEqual(expect.arrayContaining(['React', 'Vite', 'TypeScript', 'Tailwind']));
    expect(detected.detectedCoverPath).toBe(path.join(dir, 'public', 'cover.png'));
  });

  it('detects monorepo with frontend + backend concurrent play commands', () => {
    const dir = makeTempDir('monorepo');
    fs.mkdirSync(path.join(dir, 'frontend'));
    fs.mkdirSync(path.join(dir, 'backend'));
    fs.writeFileSync(
      path.join(dir, 'frontend', 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite' }, dependencies: { react: '^19.0.0' } })
    );
    fs.writeFileSync(path.join(dir, 'backend', 'requirements.txt'), 'fastapi\nuvicorn\n');
    fs.writeFileSync(path.join(dir, 'backend', 'main.py'), 'app = None\n');

    expect(isLikelyProjectFolder(dir)).toBe(true);
    const detected = detectProjectInFolder(dir);
    expect(detected.playCommands).toHaveLength(2);
    expect(detected.playCommands.map((c) => c.cwd)).toEqual(['backend', 'frontend']);
    expect(detected.playCommands[0].command).toContain('uvicorn main:app');
    expect(detected.playCommands[1].command).toBe('npm run dev');
  });

  it('detects Python project with .venv', () => {
    const dir = makeTempDir('python');
    fs.mkdirSync(path.join(dir, '.venv', 'Scripts'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.venv', 'Scripts', 'python.exe'), '');
    fs.writeFileSync(path.join(dir, 'requirements.txt'), 'streamlit==1.40.0\n');
    fs.writeFileSync(path.join(dir, 'app.py'), 'print("hi")\n');

    const detected = detectProjectInFolder(dir);
    expect(detected.kind).toBe('code');
    expect(detected.playCommands[0].command).toBe('.venv\\Scripts\\python.exe -m streamlit run app.py');
    expect(detected.techStack).toContain('Streamlit');
  });

  it('detects Unity executable game folder', () => {
    const dir = makeTempDir('unity');
    fs.mkdirSync(path.join(dir, 'ProjectSettings'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0');
    fs.mkdirSync(path.join(dir, 'Builds'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Builds', 'SpacePrototype.exe'), '');

    const detected = detectProjectInFolder(dir);
    expect(detected.kind).toBe('executable');
    expect(detected.executablePath).toBe(path.join(dir, 'Builds', 'SpacePrototype.exe'));
    expect(detected.techStack).toContain('Unity');
  });

  it('detects missing .env when .env.example exists and creates .env from example', () => {
    const dir = makeTempDir('env');
    fs.writeFileSync(path.join(dir, '.env.example'), 'API_KEY=changeme\nPORT=3000\n', 'utf-8');

    const before = checkEnvStatusForFolder(dir);
    expect(before.hasExample).toBe(true);
    expect(before.hasEnv).toBe(false);
    expect(before.missingEnv).toBe(true);
    expect(before.exampleFile).toBe('.env.example');

    const created = createEnvFromExampleForFolder(dir);
    expect(created.created).toBe(true);
    expect(created.envPath).toBe(path.join(dir, '.env'));
    expect(fs.readFileSync(path.join(dir, '.env'), 'utf-8')).toContain('API_KEY=changeme');

    const after = checkEnvStatusForFolder(dir);
    expect(after.hasEnv).toBe(true);
    expect(after.missingEnv).toBe(false);
  });
});
