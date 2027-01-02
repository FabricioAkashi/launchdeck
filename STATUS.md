# Launchdeck — Current State & Release History

- **Repository**: https://github.com/FabricioAkashi/launchdeck
- **Local Path**: `C:\dev\launchdeck`
- **Latest Published Release**: `v0.4.1` (2027-01-01)
- **Runtime Data Path**: `%APPDATA%\Launchdeck\` (`launchdeck.db` + `covers/`)
- **Stack**: Electron 35, React 19, TypeScript, Vite (`electron-vite`), Tailwind CSS v4, Zustand, `sql.js` (WASM SQLite), `@modelcontextprotocol/sdk`, `electron-updater`, Vitest

---

## Current State of the App

### 1. Core Desktop Launcher
- **Matte Studio UI (Warm Obsidian + Amber Copper)**: Floating 3-pane desktop layout (`#111113` canvas, `#19191D` floating panels, `#25252C` matte controls, `#E07A38` Amber Copper primary CTA, `#3FB984` Muted Sage live state), fluid `--ease-out-expo` sliding pills & micro-animations, custom multi-size Warm Obsidian + Amber Copper app/tray icon (`resources/icon.ico`, `icon.png`, `tray-icon.png`), collapsible left sidebar, Home cover-art shelf, right-hand floating Project Inspector rail, and `Ctrl+K` Command Palette.
- **Opt-In Single-Instance Live Preview (`WebContentsView`)**: Defaults to static cover art (0 MB overhead) with a segmented **`Cover | Live`** toggle on projects with a running localhost URL or live URL. Runs inside a sandboxed `temp-preview` partition with rounded `10px` native corners, Reload, Desktop / Mobile (`390px`) viewport switch, 1-click **Snap Cover**, external link routing, automatic modal/palette/menu suspension, and native right-click context menu (Back/Forward, Reload, Copy/Paste, Open/Copy Link, Snap Cover, Inspect Element).
- **Right-Click Context Menus**: Matte project context menu across the Sidebar and Home Shelf cards (Run/Stop/Restart, Open Live URL, Open in IDE, Open Folder, Copy Path/URL, Logs/Open Chat/Config, Favorite, Hide, Remove) plus native edit context menus on text inputs/selections.
- **Universal Project Support**: Manages local code/dev-server projects (Node, Vite, Next.js, Python, monorepo multi-command), standalone executables/games (`.exe`, Unity, Godot), and hosted web URLs (Vercel, Lovable, etc.).
- **RUN Button, `.env` Hygiene & Per-Command Env Vars**: Primary **RUN** button supports toggling between **Local** (commands/binary) and **URL** (live deployment), collapsible per-command `KEY=VALUE` env overrides in Config, and automatic `Missing .env` detection with 1-click **Create from Example** in the Inspector.
- **Process Manager, Logs & Send Error to Agent**: Concurrent background processes, real-time ANSI-colored stdout/stderr log viewer (`Logs` tab), automatic `localhost` URL detection & browser open, inline `EADDRINUSE` port conflict alert with 1-click **Free Port & Restart**, 1-click **Send Error to Agent** (extracts ANSI-stripped Markdown diagnostic tail into the docked bottom Agent Prompt bar), Windows process-tree termination (`taskkill /T /F`), and idle-gated 30s playtime tracking.
- **Windows Startup & Low-Memory Tray Mode**: Optional **Start Launchdeck minimized to tray with Windows** (`--hidden`, packaged builds only), reliable Windows window reveal on normal launch, and optional **Low-Memory Tray Mode** (unloads the hidden renderer window after 60s in tray while keeping running projects, scanner, and MCP alive).
- **Artwork & Live Screenshots**: Deterministic procedural cover cards when no custom image is set; custom upload/drag-drop/paste; 1-click **Capture / Snap Cover** (reuses active Live Preview when open, or falls back to an isolated ephemeral `BrowserWindow` with `temp-screenshot` partition); served via privileged `launchdeck-asset://` protocol with `path.basename` path-traversal protection; replaced PNGs are automatically deleted from disk.
- **Git & Developer Tools**: Live Git branch, dirty file count, latest commit, and SSH/HTTPS remote links; quick-open buttons for auto-detected/configurable IDEs and terminals (VS Code, Antigravity, Cursor, Windsurf, Windows Terminal, Explorer).
- **Persistent Chat Threads**: Dedicated top-level **Chat** tab (`Overview | Chat | Logs | Config`) with SQLite-backed `agent_conversations` and `agent_messages`, two-column thread list, Markdown bubbles with fenced code **Copy** buttons, collapsible tool-step chips, live streaming, and warm `--conversation` resume. Replaces the temporary Live Output drawer and standalone **Prompts** tab (underlying `prompt_entries` storage and MCP tools remain intact).

### 2. Agent & MCP Integration
- **Local Loopback MCP Server**: Bound strictly to `127.0.0.1:48215/mcp` with loopback `Host`/`Origin` enforcement (`403`), constant-time Bearer token auth (`401`), `413 Payload Too Large` guard, and media path-traversal/extension validation, exposing 5 tools:
  - `launchdeck_list_projects` (includes `hasCoverImage`, `hasHeroImage`, `isRunning`, `pendingPromptCount`)
  - `launchdeck_upsert_project` (Zod-validated, respects user `lockedFields`)
  - `launchdeck_set_media` (`filePath`, `imageUrl`, `base64Png`, or `captureFromUrl` with Live Preview capture reuse, traversal/extension guard, 10MB/MIME limit, and orphan PNG cleanup)
  - `launchdeck_log_session` (appends `Agent Log` entries)
  - `launchdeck_control_project` (`start` / `stop` / `status`)
- **Sync Activity & Unread Indicators**: Tracks the latest 50 automated sync events (`agent_sync_events` in Settings → Recent Sync Activity) and displays a subtle Amber Copper unread dot on projects updated by agents since last viewed (`lastAgentSyncAt > lastViewedAt`).
- **Live Agent Bridge**: User-triggered persistent `agy` streaming sessions with visible output, session limits, idle cleanup, batched drafts, model/effort selection, optional quota hints, and a cached What's New release history modal.
- **Antigravity Integration**:
  - Antigravity workspaces from `storage.json` and `workspaceStorage/*/workspace.json`, plus watched-folder project candidates, appear in Add Project suggestions and require an explicit add action.
  - `.launchdeck.json` manifest watcher with SHA-256 skip-unchanged hashing and `lockedFields` protection.
  - **Send to Agent** prompt dispatch (`Open Terminal (agy)`, `Run Headless (agy -p)`, `Live`) plus local user drafts.
  - Connected in global Antigravity `mcp_config.json` and global rule `launchdeck.md`.
- **Scheduled Background Automation (`Launchdeck Daily Sync`)**:
  - Enabled and running (`SIDECAR_STATUS_RUNNING`) on `CRON_TZ=America/Sao_Paulo 0 9 * * *` (daily at 9:00 AM, `flash_lite`).
  - Syncs missing/changed metadata and only captures screenshots when `hasCoverImage` is `false` or a live URL changed.

### 3. Auto-Updates & Release Pipeline
- **Silent In-Place Updates**: `electron-updater` checks GitHub Releases 5 seconds after startup and every 15 minutes in the background, auto-downloads new NSIS updates quietly, shows a **Restart to Update** button in the TopBar + Tray menu, and applies silently with automatic relaunch (`quitAndInstall(true, true)`).
- **GitHub Actions CI (`.github/workflows/release.yml`)**: Pushing any `v*` tag runs `pnpm run typecheck`, `pnpm test`, pre-creates a single draft GitHub Release, builds & uploads NSIS + portable `.exe`, `.blockmap`, and `latest.yml`, then publishes atomically.

### 4. Automated Test Coverage
- **15 test files, 70/70 tests passing** (`pnpm.cmd test`), **0 TypeScript errors** (`pnpm.cmd run typecheck`):
  - `database.test.ts` (15)
  - `liveAgentSession.test.ts` (9)
  - `mcpServer.test.ts` (7)
  - `processManager.test.ts` (6)
  - `detector.test.ts` (5)
  - `scanner.test.ts` (5)
  - `previewManager.test.ts` (4)
  - `canonicalize.test.ts` (4)
  - `releaseNotes.test.ts` (3)
  - `gitService.test.ts` (2)
  - `securityAndAnsi.test.ts` (2)
  - `antigravityDiscovery.test.ts` (2)
  - `manifestSync.test.ts` (2)
  - `agentBridge.test.ts` (2)
  - `updater.test.ts` (2)

---

## Release History & Past Updates

### `v0.4.1` (2027-01-01)
- **Onboarding Checklist & 5-Module Guide**: Added collapsible auto-detecting Getting Started checklist on Home (persisted in `app_settings` + backup JSON), a 2-column 5-module **Launchdeck Guide** modal with live MCP status/masked Bearer token snippets (`agy mcp` + `mcp_config.json`), contextual `"How this works"` links throughout the UI, `Ctrl+K` chapter jumps, and native `WebContentsView` suspension.
- **Left Slide-Over Settings & Project Config**: Redesigned App Settings into a spacious `940px` left slide-over 2-column sheet (`Ctrl+,` / `Esc`) below the 44px titlebar with 6 category tabs, and added section-jump pills + sticky **Save Configuration** bar to Project Config.
- **App-Wide UI Polish**: Unified the double left sidebar into a single `236px` floating panel, flattened the TopBar into a clean native titlebar, fixed procedural card badge collisions & duplicate titles, deduplicated `Recently Used` for ≤ 6 projects, locked the Chat header to a single row, and added distinct short labels (`VS Code`, `Agy`, `Term`) on quick-open IDE buttons.
- **Validation**: 70 tests pass across 15 files; typecheck and production build pass.

### `v0.4.0` (2027-01-01)
- **Persistent Chat Threads**: Added `agent_conversations` and `agent_messages` SQLite tables (`ON DELETE CASCADE`, startup orphan recovery, backward-compatible JSON backup/restore) and bound warm `agy` sessions to threads with automatic `--conversation` resume and `approvalMode` worker recycling.
- **Two-Column Chat UI**: Promoted **Chat** to a top-level tab (`Overview | Chat | Logs | Config`) with thread list (`+ New Chat`, inline rename, delete confirm, warm/streaming dots), Markdown bubbles with fenced code **Copy** buttons, collapsible tool-step chips, live streaming inside the newest bubble, and pinned two-row composer.
- **Streamlined UI & Handoffs**: Removed the standalone **Prompts** tab and **Save Draft** button, replaced **Recent Notes & Agent Logs** in **Overview** with **Recent Conversations**, updated the context menu to **Open Chat**, and routed **Send Error to Agent** and TopBar active-session clicks straight into **Chat**.
- **Validation**: 69 tests pass across 15 files; typecheck and production build pass.

### `v0.3.3` (2027-01-01)
- **Live Preview `Local | URL` Switch**: Added an independent `Local | URL` segmented toggle inside the Live Preview toolbar (decoupled from the right-hand RUN switch), Start Local Server & Starting dev server placeholders, HTTP readiness polling, multi-port / `localPreviewUrl` override, persistent `persist:launchdeck-preview` partition, and detached DevTools **Inspect** button.
- **TopBar Quota & Active Sessions Popover**: Added progress bar, per-bucket reset countdowns with exact local time on hover, freshness indicator + throttled refresh, error/auth messaging, individual **End** / **End All** session controls, **Agent Settings** link, and `WebContentsView` suspension while open.
- **Live Agent Bridge Polish**: Added sidebar live-agent status dots, graceful idle auto-close with automatic `--conversation` resume, stale stream buffer clearing on stop/error, and explicit `ENOENT` install guidance (`antigravity.google/cli`).
- **Recursive Multi-Root Project Scanner**: Replaced depth-1 scanning with bounded depth `0..3` recursion, depth-0 root detection, stop-descent on project match, noise directory pruning (`target`, `.cache`, `node_modules`, etc.), per-directory `try/catch` isolation for OneDrive/permission errors, and expanded detector markers (Unity `ProjectSettings/` + `Assets/`, C# `*.sln`/`*.csproj`, Roblox/Rojo `default.project.json`, Rust, Go, `.launchdeck.json`).
- **Validation**: 67 tests pass across 15 files; typecheck and production build pass.

### `v0.3.0` (2027-01-01)
- **Live Agent Bridge**: Added persistent Antigravity CLI streaming sessions with per-project conversation reuse, live output, model and effort selection, session limits, stop/reset controls, and idle cleanup.
- **Prompt Workflow**: Added live dispatch for prompts and batched drafts, with explicit quota confirmation and optional single-agent preference hints.
- **Usage & Models**: Added CLI discovery, model selection, usage summaries, and quota display; parser support follows the installed CLI's model and usage formats.
- **What's New**: Added cached GitHub release history with a first-run summary modal and sidebar access.
- **MCP Cleanup**: Removed the deprecated pending-prompts tool.
- **Validation**: 59 tests pass across 15 files; typecheck and production build pass.

### `v0.3.1` (2027-01-01)
- **Live Session Controls**: Added a persistent session bar with Stop and End Session actions, graceful worker shutdown, and awaited session cleanup on app quit.
- **Agent Responses & Drafts**: Streamed assistant text into Live Output and saved Agent Logs; excluded agent entries from draft actions and normalized legacy dispatch modes to Live.
- **Usage Details**: Added clickable quota details with usage buckets and active session information; clarified remaining quota polarity.
- **What's New**: Improved release descriptions and routed release links to the external browser so the modal remains available.
- **Validation**: Typecheck, tests, and production build pass.

### `v0.3.2` (2027-01-01)
- **Prompt Composer**: Gave the prompt input a full-width row so its placeholder and typed text remain readable beside the dispatch controls.
- **Live Response Output**: Deliver buffered stream chunks before the final state update, preventing late chunks from duplicating text in the output drawer.
- **Validation**: Typecheck, focused Live Agent tests, and production build pass.

### `v0.2.0` (2026-12-31)
- **Matte Studio UI Refresh & Custom Icon**: Redesigned interface in Warm Obsidian + Amber Copper with floating 3-pane cards, right-hand `ProjectInspector` rail, docked Agent Prompt bar, fluid `--ease-out-expo` sliding pills & animations, and a new multi-resolution Warm Obsidian + Amber Copper app/tray icon (`scripts/generate-icons.mjs`).
- **Opt-In Live Preview (`WebContentsView`)**: Added single-instance `Cover | Live` toggle on Overview with rounded `10px` native corners, Reload, Desktop / Mobile (`390px`), Snap Cover, scroll clamping, modal/palette/menu suspension, and Live Preview right-click context menu (including Inspect Element).
- **Right-Click Context Menus**: Added Warm Obsidian project context menu on Sidebar & Home Shelf cards plus native text edit context menu.
- **Startup, Low-Memory Tray & Window Reveal**: Added Start with Windows (`--hidden` in packaged builds), optional 60s Low-Memory Tray Mode, and reliable Windows window reveal on startup.
- **Developer QoL & Agent Sync Visibility**: Added per-command `env` overrides, `.env` missing detection + 1-click Create from Example, 1-click **Send Error to Agent** from Logs, `agent_sync_events` activity log in Settings, and Amber Copper unread agent-sync indicators.
- **Security & Test Hardening**: Enforced loopback `Host`/`Origin` (`403`), `413 Payload Too Large`, and media path/extension validation in `mcpServer.ts`; expanded test suite from 22 to 38 passing tests across 11 files; includes atomic draft GitHub Releases (`c60f3a1`).

### `v0.2.1` (2027-01-01)
- **Project Sync & Library Cleanup**: Added canonical project matching and duplicate merging, durable discovery suggestions, safer MCP project upserts, and local prompt drafts; removed the legacy MCP prompt queue and cleaned up orphaned artwork.
- **Merge Safety**: Preserved visible projects when hidden duplicates merge, prevented remote or URL fallback from selecting a different local checkout, and moved post-commit cleanup outside the rollback handler.
- **Agent Sync Reliability**: Kept normalized project keys current during MCP updates and limited startup backfills to rows missing normalized keys.
- **Validation**: 49 tests pass across 13 files; typecheck and production build pass.

### `v0.1.3` — Commit `c651106` (2026-12-31)
- **Fixed `sql.js` crash on quit & update restart**: Resolved uncaught `Error: out of memory` caused by `mainWindow.on('close')` calling `db.getSettings()` after `prepareForInstall()` had already closed `sql.js`.
- Made `LaunchdeckDatabase.close()` idempotent, added `closed` guards across query/flush paths, cached settings in memory for safe shutdown access, short-circuited `close`/`window-all-closed` when `isQuitting` is true, and added a regression test in `database.test.ts`.
- Cleaned up duplicate `.blockmap`-only GitHub Releases from `v0.1.0`–`v0.1.3`.

### `v0.1.2` — Commit `9186272` (2026-12-31)
- **Silent restart-to-update**: Enabled `autoUpdater.autoDownload = true` and `quitAndInstall(true, true)` so updates install silently without popping up the NSIS setup wizard and relaunch automatically.
- **Background update listener**: Added 15-minute periodic update polling alongside the 5-second startup check.
- **Live update UI**: Added `Updating X%` progress badge and **Restart to Update** button in `TopBar.tsx`, hydrated initial update state on boot (`updater:getStatus`), and added **Restart & Update to vX.Y.Z** to the Windows System Tray menu.

### `v0.1.1` — Commit `5e0f54f` (2026-12-31)
- **PLAY → RUN**: Renamed primary launch labels to **RUN** across detail view, cards, command palette, logs, and config.
- **Local / URL target switch**: Added persisted `launchTarget` (`'local' | 'url'`) with an inline **Local | URL** switch next to **RUN** (and in Config), allowing deployed local projects to launch their live URL directly and removing the extra **Open Browser** button.
- **Screenshot hygiene**: Added `hasCoverImage` / `hasHeroImage` to `launchdeck_list_projects` and automatic deletion of replaced cover/hero PNG files on disk.

### `v0.1.0` — Commits `c983c67`, `cea66f7`, `1577d3c` (2026-12-31)
- **Initial release**: Complete Electron + React + TypeScript + `sql.js` desktop launcher moved outside OneDrive to `C:\dev\launchdeck`.
- Included hybrid folder discovery, multi-command process manager with ANSI log viewer & `EADDRINUSE` port conflict handling, Windows system tray, Git & playtime tracking, procedural + live screenshot artwork, Markdown prompt vault, Antigravity workspace auto-discovery, `.launchdeck.json` manifest sync, 4-mode agent prompt dispatch, user field locks, local Bearer-authenticated MCP server, `electron-updater` auto-update foundation, and GitHub Actions Windows NSIS/portable release workflow.
- Fixed CI path portability in `antigravityDiscovery.test.ts` (`process.cwd()`) and added `*.tsbuildinfo` to `.gitignore`.
