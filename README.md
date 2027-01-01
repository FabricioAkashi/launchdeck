# Launchdeck

A desktop launcher for managing AI-built projects — local dev servers, Python apps, compiled `.exe` binaries/games, and hosted web deployments — in one library.

Built with **Electron**, **React**, **TypeScript**, and **SQLite (`sql.js`)**, featuring a matte Warm Obsidian & Amber Copper interface, opt-in embedded Live Preview, a local loopback MCP server for AI agents, and silent in-place Windows auto-updates.

---

## Download (Windows)

Grab the latest Windows installer or portable build from **[GitHub Releases](https://github.com/FabricioAkashi/launchdeck/releases/latest)**:

- **`Launchdeck-Setup-x.y.z.exe`** — NSIS installer with silent background auto-updates (`electron-updater`).
- **`Launchdeck-x.y.z-portable.exe`** — Standalone portable executable.

---

## Features

### Universal Project Library
- **Intentional Discovery**: Watch root folders and find Antigravity workspaces as suggestions in **Add Project**. Add only the projects you want in your library, or add hosted URLs and executables manually.
- **One-Click RUN (`Local | URL`)**: Launch multi-command dev servers, compiled executables, or switch any deployed local project to open its live URL directly.
- **Process Manager & Live Logs**: Real-time ANSI-colored console output, automatic `localhost` URL detection, inline `EADDRINUSE` port conflict detection with 1-click **Free Port & Restart**, clean Windows process-tree shutdown (`taskkill /T /F`), and idle-gated playtime tracking.
- **Right-Click Context Menus & `Ctrl+K` Palette**: Quick Run/Stop/Restart, Open in IDE, Copy Path/URL, and instant fuzzy search across projects.

### Opt-In Live Preview (`WebContentsView`)
- Defaults to static cover art (`0 MB` browser overhead) with a **`Cover | Live`** toggle on any project that has a running `localhost` or hosted URL.
- Runs in a sandboxed, ephemeral `temp-preview` partition with:
  - **Reload**, **Desktop / Mobile (`390px`)** viewport toggle, **Snap Cover** artwork capture, and **Open External**.
  - Native right-click menu (**Back / Forward**, **Reload / Hard Reload**, **Copy / Paste**, **Snap Cover**, **Inspect Element**).
  - Automatic suspension whenever modals, `Ctrl+K`, or context menus are open, and immediate teardown when switching tabs or projects.

### Developer QoL
- **`.env` Hygiene**: Detects missing `.env` files when `.env.example` / `.env.sample` exists, with 1-click **Create from Example** in the Project Inspector.
- **Per-Command Env Vars**: Collapsible `KEY=VALUE` environment overrides per run command in **Config**.
- **Send Error to Agent**: Detects non-zero exits and build/runtime errors in **Logs** and formats the last 40 ANSI-stripped lines into the docked Agent Prompt bar.
- **Git & External Tools**: Live branch, dirty file count, latest commit, remote link, and quick-open buttons for auto-detected/custom IDEs and terminals.
- **Prompts & Notes Vault**: Per-project Markdown vault (`Prompt`, `Spec`, `Chat Link`, `Idea`) with auto-indexed `AGENTS.md`, `CLAUDE.md`, and `README.md`.

### Agent & Local MCP Integration
- **Local Loopback MCP Server**: Runs strictly on `127.0.0.1:48215/mcp` with loopback `Host`/`Origin` enforcement, constant-time Bearer token auth, and payload/path-traversal guards.
  - `launchdeck_list_projects`
  - `launchdeck_upsert_project` (updates existing projects by default, respects user-locked fields, and creates only with `allowCreate: true`)
  - `launchdeck_set_media` (`filePath`, `imageUrl`, `base64Png`, or `captureFromUrl` with Live Preview capture reuse and automatic orphan PNG cleanup)
  - `launchdeck_log_session`
  - `launchdeck_control_project` (`start` / `stop` / `status`)
- **`.launchdeck.json` Manifest Sync**: Optional per-repo manifest watched with SHA-256 change detection and per-field user locks (`lockedFields`).
- **Sync Visibility**: Amber Copper unread indicators when an agent updates a project since you last viewed it, plus a 50-entry **Recent Sync Activity** log in Settings.
- **Prompt Dispatch**: Send through Copy & Focus Antigravity, Open Terminal (`agy`), Run Headless (`agy -p`), or a persistent live `agy` session with streamed output, or save a local draft for later. Run saved drafts together in one live turn.
- **Quota & Session Controls**: Optional quota visibility, model and effort selection, turn limits, idle worker cleanup, and explicit session stop/reset controls.
- **What's New**: Release history with cached notes and a first-run summary after app updates.

### Windows Tray, Startup & Auto-Updates
- **System Tray**: Minimize to tray on close while keeping running servers and the local MCP server alive.
- **Start with Windows & Low-Memory Tray Mode**: Optional hidden login startup (`--hidden`) and 60-second renderer unload when hidden in tray.
- **Silent Auto-Updates**: Checks GitHub Releases on startup and every 15 minutes, downloads updates in the background, and installs silently on restart.

---

## Local Data Storage

All runtime state is stored locally outside your project Git repositories in `%APPDATA%\Launchdeck\`:

- `launchdeck.db` — SQLite database (`sql.js` WASM with serialized atomic writes)
- `covers/` — Cover and hero artwork served via the privileged `launchdeck-asset://` protocol

Full JSON **Export / Import Backup** is available in **Settings**.

---

## Development

### Prerequisites
- Windows 10/11
- Node.js 22+
- pnpm 12+

### Commands

```bash
# Install dependencies
pnpm install

# Start Electron + Vite dev mode (HMR)
pnpm dev

# Type-check main, preload, and renderer
pnpm run typecheck

# Run unit & integration tests (Vitest)
pnpm test

# Production bundle
pnpm run build

# Build Windows NSIS installer & portable .exe locally
pnpm run package:win
```

> **Windows PowerShell note:** If PowerShell execution policy blocks `pnpm.ps1`, invoke `pnpm.cmd` instead.

### Regenerating App Icons

```bash
node scripts/generate-icons.mjs
```

Generates `resources/icon.png` (256×256), `resources/tray-icon.png` (32×32), and multi-resolution `resources/icon.ico` (`16`, `24`, `32`, `48`, `64`, `256`).

---

## Project Structure

```text
├── .github/workflows/release.yml   # Tagged Windows CI build & atomic GitHub Release
├── resources/                      # App icon (.ico/.png) and tray icon
├── scripts/generate-icons.mjs      # Zero-dependency SDF icon generator
├── src/
│   ├── main/
│   │   ├── index.ts                # Electron lifecycle, tray, window reveal, startup flags
│   │   ├── ipcHandlers.ts          # IPC bridge registration
│   │   └── services/               # database, processManager, previewManager, mcpServer,
│   │                               # manifestSync, detector, scanner, gitService, updater
│   ├── preload/index.ts            # Context-isolated window.launchdeck API
│   ├── shared/                     # Shared TypeScript types, IPC contract, Zod schemas, ANSI parser
│   └── renderer/src/               # React 19 UI (Zustand store, matte components, detail tabs)
├── electron-builder.yml            # NSIS + portable Windows packaging config
└── STATUS.md                       # Detailed current state & release changelog
```

---

## Releasing

Tagging a commit with `v*` triggers `.github/workflows/release.yml` on `windows-latest`:

```bash
git tag -a v0.3.0 -m "Launchdeck v0.3.0"
git push origin main --follow-tags
```

The workflow runs `typecheck` and `vitest`, pre-creates a draft GitHub Release, builds and uploads the NSIS installer, `.blockmap`, `latest.yml`, and portable `.exe`, then publishes the release atomically.
