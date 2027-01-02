import type { GuideModuleId } from '@shared/types';

export interface GuideModule {
  id: GuideModuleId;
  number: number;
  shortTitle: string;
  title: string;
  subtitle: string;
  markdown: string;
}

export const GUIDE_MODULES: GuideModule[] = [
  {
    id: 'discovery',
    number: 1,
    shortTitle: 'Folder Discovery',
    title: 'Folder Discovery & Suggestions',
    subtitle: 'How Launchdeck scans your machine cleanly without bloating your library.',
    markdown: `### How recursive scanning works

When you add a watched root in **Settings → Folders & Discovery**, Launchdeck walks from **depth 0 to 3** looking for recognized project markers—including \`package.json\`, \`pyproject.toml\`, \`Cargo.toml\`, \`go.mod\`, Unity (\`ProjectSettings/\` + \`Assets/\`), C# (\`*.sln\` / \`*.csproj\`), Roblox/Rojo (\`default.project.json\`), and \`.launchdeck.json\`.

- **Stops at project boundaries:** As soon as a folder matches a project, scanning stops descending into its subdirectories so monorepo packages or nested samples do not create duplicates.
- **Prunes noise folders:** Heavy or generated directories (\`node_modules\`, \`.git\`, \`.next\`, \`dist\`, \`out\`, \`target\`, \`.cache\`, \`__pycache__\`) are skipped automatically.
- **Isolated error handling:** Each directory is scanned independently, so locked OneDrive or permission-protected folders never abort the rest of your scan.

### Suggestions vs. auto-import

Discovered folders and Antigravity workspaces land in **+ Add Project → Suggestions** instead of cluttering your sidebar automatically. You choose what enters your library.

### Tips

- **Single-repo roots vs. parent containers:** You can watch either a parent workspace directory (like \`C:\\dev\`) or a single standalone repo—depth 0 detects single repos directly.
- **Keep noise dismissed:** Click **Dismiss** on scratch folders you never want to import. Toggle **Show dismissed** inside Suggestions anytime to restore them.`
  },
  {
    id: 'manifests',
    number: 2,
    shortTitle: 'Manifests & Locks',
    title: '.launchdeck.json Manifest Sync & Field Locks',
    subtitle: 'Keep project metadata synced from code while protecting manual overrides.',
    markdown: `### Repository manifest sync (\`.launchdeck.json\`)

Drop an optional \`.launchdeck.json\` file at the root of any project to declare its display name, description, status, tech stack, primary run command, or live URL. Launchdeck hashes the file with **SHA-256** and only applies updates when the manifest actually changes.

\`\`\`json
{
  "name": "Pulse Synth",
  "status": "wip",
  "description": "Polyphonic WebAudio synthesizer with step sequencer.",
  "url": "https://pulse-synth.vercel.app",
  "techStack": ["React", "TypeScript", "Vite"],
  "aiTools": ["Antigravity"],
  "playCommands": [
    { "label": "Dev Server", "command": "pnpm dev", "autoOpenUrl": true }
  ]
}
\`\`\`

### Field Locks (\`lockedFields\`)

Every editable field in **Overview**, **Inspector**, and **Config** has a small lock toggle:

- **Unlocked:** Both \`.launchdeck.json\` changes and external MCP agents can keep the field up to date automatically.
- **Locked:** Manual edits auto-lock the field so neither manifest sync nor agent updates overwrite your chosen title, status, stack tags, commands, or custom cover art.
- Click the lock icon at any time to re-enable automatic syncing for that field.`
  },
  {
    id: 'mcp',
    number: 3,
    shortTitle: 'External Agent MCP',
    title: 'External Agent Sync (Local MCP Server)',
    subtitle: 'Let Antigravity IDE, App, or CLI update project cards, covers, and dev servers over localhost.',
    markdown: `### What the local MCP server does

Launchdeck runs a **loopback-only** HTTP MCP server on \`127.0.0.1\` secured with a Bearer token and strict \`Host\` / \`Origin\` checks. Connected agents can:

- List your projects (\`launchdeck_list_projects\`)
- Update unlocked metadata fields (\`launchdeck_upsert_project\`) — matches existing repos safely and never creates duplicates unless \`allowCreate: true\` is passed
- Upload or capture cover artwork (\`launchdeck_set_media\`)
- Log completed work milestones (\`launchdeck_log_session\`)
- Start, stop, or inspect running dev servers (\`launchdeck_control_project\`)

Use the live setup snippets below to register Launchdeck with \`agy\` CLI or paste directly into your global \`mcp_config.json\`.`
  },
  {
    id: 'chat',
    number: 4,
    shortTitle: 'Live agy Chat',
    title: 'Live agy Chat Threads & Quota',
    subtitle: 'Persistent, resumable per-project conversations stored locally without bloating your IDE.',
    markdown: `### Zero IDE clutter

The **Chat** tab talks directly to the local \`agy\` CLI in \`stream-json\` mode and persists every thread and message in Launchdeck's local SQLite database (\`agent_conversations\` and \`agent_messages\`). Your Antigravity Desktop sidebar stays clean while every project keeps its own searchable history.

### Session lifecycle & context resume

- **Warm sessions:** After your first message, Launchdeck keeps a warm \`agy\` worker alive for rapid follow-ups (marked with a violet dot in the sidebar and thread list).
- **Automatic resume:** Switching threads, hitting the idle timeout, or restarting Launchdeck automatically resumes full CLI context on your next turn using \`--conversation <agy_conversation_id>\`.
- **Stop vs. End Session:**
  - **Stop** immediately cancels an in-flight streaming turn and preserves partial output marked \`Stopped\`.
  - **End Session** gracefully closes an idle warm \`agy\` worker to free RAM while keeping the thread resumable.
- **Quota & active workers:** Click the quota pill in the top bar anytime to inspect remaining model buckets, reset countdowns, and end any active warm sessions across projects.`
  },
  {
    id: 'preview',
    number: 5,
    shortTitle: 'Runner & Preview',
    title: 'Dev Runner, Local | URL Preview & Backups',
    subtitle: 'Run locally, preview side-by-side against production, and export your entire library as JSON.',
    markdown: `### Two independent \`Local | URL\` switches

Launchdeck separates **what RUN launches** from **what Live Preview displays**:

- **Right Inspector \`Local | URL\`:** Controls what the big **RUN** button executes—either your local dev commands/binary or opening the live production URL in your browser.
- **Live Preview toolbar \`Local | URL\`:** Controls what the embedded preview pane shows. You can run \`pnpm dev\` locally and flip between \`localhost\` and your deployed URL in one click without changing your RUN target.

### Multi-port apps & Chromium DevTools

- **Multi-port override:** Full-stack projects that expose multiple ports (e.g., API + frontend) can pin the exact preview URL from the port pill in Live Preview or via **Config → Local Preview URL Override**.
- **Detached DevTools:** Click **Inspect** in the Live Preview toolbar (or right-click inside the preview → **Inspect Element**) to open full Chromium DevTools in a detached window.

### Local-first portability

Everything—projects, collections, chat threads, settings, and watched folders—lives in \`%APPDATA%\\Launchdeck\\launchdeck.db\` without modifying your Git repositories. Export or restore a full JSON snapshot anytime in **Settings → Backup & Updates**.`
  }
];
