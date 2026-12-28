# Side Coder

English | [中文说明](#中文说明)

A zero-dependency local code workbench built specifically for **browser sidebar AI assistants**—including **Chrome (Gemini Side Panel)** and **Microsoft Edge (Copilot Sidebar)**. **Harnesses the built-in page-reading power of your browser's native AI side panel for local AI coding—directly using your web chat quota, with no API key needed.**

> *Let Google and Microsoft make sidebar AI smarter—Side Coder gives them an ever-better local workspace to work in.*

> **Note on AI capability**: Side Coder provides full-DOM context visibility and the local patch/test/dev-server execution loop. Actual code comprehension and editing quality is determined by the sidebar AI model you use.

## Demo

https://github.com/user-attachments/assets/01cd27bb-0289-433a-b3e5-7d121a3248bb

### Screenshots

| Workbench & Full-DOM Code View | Sidebar AI Collaboration & Diff Preview |
| :---: | :---: |
| ![Workbench](docs/screenshots/2026-12-26%20234853.webp) | ![AI Diff Preview](docs/screenshots/2026-12-26%20195001.webp) |
| **Hub Launcher & Project Themes** | **Dev Server & Ask AI Setup** |
| ![Hub Launcher](docs/screenshots/2026-12-26%20205204.webp) | ![Dev Server & Ask AI](docs/screenshots/2026-12-26%20205142.webp) |
| **Light Mode Matching Browser Sidebar** | **Dev Server Script Guard & Ask AI** |
| ![Light Mode](docs/screenshots/2026-12-26%20200349.webp) | ![Dev Server Notice](docs/screenshots/2026-12-26%20204638.webp) |

## Why Side Coder?

Mainstream web IDEs (e.g., `code-server` / Monaco Editor) rely on virtual scrolling for performance, meaning only a few dozen visible lines exist in the DOM at any time. Sidebar AI assistants therefore cannot read full file context or inspect multiple files together.

**Side Coder** renders complete DOM views with multi-file concatenation so any browser sidebar AI (Chrome Gemini, Edge Copilot, etc.) can directly read full source files, the project directory tree, and runtime errors—completing the local loop of **auto-select files → diff preview → backup → atomic apply → run/test/auto-restart → one-click undo**.

## Key Features

- **Zero External Dependencies**: Built purely with Python standard library + vanilla HTML/CSS/JS. Ready to run out of the box.
- **Bilingual UI (`/lang`)**: Instant English / Chinese switching for the web interface, with a clean English backend and CLI.
- **Full-DOM Multi-File View**: Select multiple files to concatenate with line numbers, lightweight syntax highlighting, and live character/token estimates.
- **Built-in AI Collaboration Protocol**: Includes an inline protocol reference so sidebar AI can directly output `SEARCH / REPLACE`, `FULL`, `DELETE` patches, or `SELECT:` / `SELECT_ADD:` auto-selection commands.
- **Global `Ctrl+V` to Diff / Select**: Copy an AI patch or file-selection block and press `Ctrl+V` anywhere on the page to open a colorized diff preview or auto-select files.
- **Clipboard Auto-Detection Floating Bar**: Automatically detects patches or `SELECT` commands copied from the sidebar AI (filtered by current `PROJECT:`) and pops up a one-click floating bar in the corner—no need to switch focus or press `Ctrl+V`.
- **Smart Patch Mismatch Diagnostics**: When a `SEARCH` block fails to match, reports all failed blocks in the file at once with the closest line number, exact diverging line/column, and snippet comparison—plus one-click "Copy Fix Prompt".
- **Conflict Guard & Atomic Rollback**: Verifies file hashes before writing to block external modification conflicts; automatically rolls back partial writes on error.
- **Auto-Backup, Trash & One-Click Undo**: Every write or delete creates a microsecond-stamped backup in `.code_desk_bak/` and moves deleted items to project trash (`/trash`), with one-click undo (`/undo`) and a standalone `rollback.py` recovery script.
- **Command Palette (`/` or `Ctrl+K`)**: Keyboard-navigable palette for running commands, tailing logs, managing context snapshots, switching language, and more.
- **Run, Auto-Test & Log Loop (`/run`, `/log`)**: Run project commands (30s timeout, tail-200-line cap) or inspect log tails with status-colored output cards. Supports auto-testing after saves/applies and one-click **Rerun** directly from failed entries in the Notifications panel.
- **Plain-Text Directory Tree (`/tree`)**: Toggle between the interactive file tree and a full ASCII directory tree for AI visibility.
- **Git Commit & Push with Safety Guards (`/git`)**: Automatically excludes `.code_desk_bak/`, trash, and `.code_desk.json`; supports per-file selective commits (`--only`) and one-click push. Includes pre-commit guards that auto-uncheck sensitive or large (>10MB) files, offer one-click `.gitignore` creation/completion, and prompt to configure missing Git author identity.
- **One-Click Clean Source ZIP Export (`/export`)**: Package the current project into a clean release ZIP in the project root, automatically excluding `.git`, backups, trash, local configs, sensitive files, root-level ZIPs, and `.gitignore` rules.
- **Lightweight Inline Editing**: Edit multiple files simultaneously (`Tab` indent, `Ctrl+S` save) with automatic unsaved draft warnings.
- **Local Session Security**: Listens strictly on `127.0.0.1` with a per-launch random `SESSION_TOKEN` and localhost `Origin` validation.
- **Dev Server Manager & Auto-Restart (`/dev`)**: Manage long-running project servers with per-project start commands, port shorthand auto-completion (e.g. `8000` → `http://127.0.0.1:8000`), script-command guards, one-click **Ask AI** setup, live log tailing with one-click copy for AI, new-tab preview, optional auto-restart after applying patches or saving code, and one-click pinning to the Hub **Apps** tab.
- **Hub Launcher Dashboard & Standalone Apps Tab (`--hub`)**: A fixed-port control panel (default `http://127.0.0.1:49999`) with dedicated **Projects** and **Apps** tabs (customizable default landing tab). Manage all registered projects with a native OS folder picker (Windows & macOS), or launch, open, and stop pinned web apps directly from the Hub without opening the code workbench.
- **Project Color Themes & Visual Sync**: 10 curated dark themes (Morandi & Gem/Neon) with 3 tint depths (light/medium/deep), synced across Hub cards, workbench sidebar, protocol header, and dynamic colored Favicon—with a global toggle in Hub.
- **Built-in Help Docs (`/help <topic>`)**: Cross-project help guides (`commands`, `git`, `server`) readable on demand by both humans and sidebar AI.
- **Multi-Project Isolation & Aliases**: Auto-assigns stable ports (`50000–65000`), remembers `--name` aliases, and supports silent background mode (`--bg`).

## Security Design

- **Strictly Local**: Binds only to `127.0.0.1` with a per-launch random `SESSION_TOKEN` and localhost `Origin` validation; no cloud proxy or external telemetry.
- **Human-in-the-Loop Confirmation**: AI cannot silently write to disk—every patch opens a colorized diff preview requiring explicit human approval.
- **Cross-Project Paste Guard**: Patches and `SELECT` commands carry a `PROJECT:` header; pasting into the wrong project tab is strictly blocked on both frontend and backend.
- **Conflict Guard & One-Click Rollback**: Verifies file hashes before writing, rolls back partial multi-file writes on failure, keeps microsecond-stamped backups in `.code_desk_bak/`, and provides one-click undo (`/undo`) plus standalone `rollback.py`.
- **Local-Only Clipboard Auto-Detection**: Clipboard inspection runs strictly on your local machine, never saves clipboard history, requires `SESSION_TOKEN` authentication, only exposes content matching the current project's protocol (`PROJECT:` + `MODE:` / `SELECT:`), and can be turned off anytime via the bottom status bar toggle or `/clip off`.

## Command Palette Reference (`/` or `Ctrl+K`)

| Command | Description |
| :--- | :--- |
| `/dev` | Open the Dev Server panel (start/stop/restart, auto-restart & live logs) |
| `/run <cmd>` | Run a command in the project root (run `/run` alone to repeat the last command) |
| `/log <path> [lines]` | Tail a log file (default 100 lines) and display it at the top |
| `/save <name>` | Save the current file selection as a context snapshot |
| `/load <name>` | Restore a saved context snapshot |
| `/snaps` | View, load, or delete context snapshots |
| `/select <keyword>` | Batch-select files matching a path keyword (e.g., `/select static/`) |
| `/trash` | View, restore, or empty items in the project trash |
| `/lang [zh\|en]` | Switch UI language between Chinese and English |
| `/list` | View all registered `--name` projects, paths, and ports |
| `/tree` | Toggle interactive tree / plain-text ASCII directory tree |
| `/export` | Package the current project as a clean source ZIP in the project root |
| `/git` | Open the Git commit & push modal |
| `/settings` | Open the workbench settings panel |
| `/help [topic]` | Show command list, or open built-in docs (`/help commands`, `/help git`, `/help server`) |
| `/undo` / `/clear` / `/refresh` / `/msg` | Undo, clear selection, refresh tree, notifications |

## Quick Start

Requires Python 3.10+.

- **One-Click Launch**: Double-click `start.bat` (Windows) or run `./start.sh` (macOS/Linux) to start the Hub in the background and open `127.0.0.1:49999`.

```bash
# Recommended: Launch the Hub dashboard in background (http://127.0.0.1:49999)
# Bookmark it to add, start, open, and stop all projects from the browser
python side_server.py --hub --bg

# Or manage projects via CLI:
# 1. First launch & register a project alias (add -c to auto-create missing directory)
python side_server.py --root D:\your_project --name my-app

# 2. Subsequent launches in silent background mode (closing terminal keeps server alive)
python side_server.py --name my-app --bg

# 3. List all registered projects and ports
python side_server.py --list

# 4. Stop a project server or the Hub
python side_server.py --name my-app --stop
python side_server.py --hub --stop
```

## Releasing & Upgrading

- **Release a new version of your project**:
  1. Click the edit (pencil) icon on your project card in the **Hub** to update its **Project Version** (e.g., `0.1.0` → `0.2.0`).
  2. In the workbench, click the top-bar export icon (or run `/export`) to generate a clean source archive named `<project>-v<version>.zip` (repeated exports for the same version automatically append `-2`, `-3`, etc.).
  3. Open the Git panel (`/git`) to selectively commit and push your release.
- **Upgrade Side Coder**: Run `git pull` (or extract a newer release ZIP over the source files) and restart the Hub and any running project workbenches. Your `projects.json`, `hub_settings.json`, and per-project `.code_desk.json` configurations are preserved.

## Running Tests

`tests/` contains automated regression tests built with Python's `unittest` (covering patch parsing, mismatch diagnostics, integrity checks, backups/rollback, conflict detection, trash, security, and Git commits). All tests run in isolated temporary directories.

```bash
python -m unittest discover -s tests -v
```

You can also run `/run python -m unittest discover -s tests -v` directly inside the workbench.

---

## 中文说明

专为**浏览器侧栏 AI** 打造的零依赖本地代码工作台，已实测适配 **Chrome（Gemini 侧栏）** 与 **Microsoft Edge（Copilot 侧栏）**。**利用浏览器原生 AI 侧边栏强大的读页能力，实现本地项目网页端 AI 编程——直接使用网页端 AI 聊天额度，无需 API Key。**

> *让 Google 和 Microsoft 负责把侧栏 AI 变得更聪明，Side Coder 负责给越来越聪明的它们，提供一个越来越顺手的工作环境。*

> **关于 AI 能力说明**：Side Coder 负责提供完整 DOM 上下文与本地补丁/测试/服务执行闭环；实际的代码理解与修改能力由你所使用的侧栏 AI 模型本身决定。

### 演示视频

https://github.com/user-attachments/assets/01cd27bb-0289-433a-b3e5-7d121a3248bb

#### 界面截图

| 工作台全景与完整 DOM 代码视图 | 侧栏 AI 协作与 Diff 变更预览 |
| :---: | :---: |
| ![工作台全景](docs/screenshots/2026-12-26%20234853.webp) | ![AI 协作与 Diff 预览](docs/screenshots/2026-12-26%20195001.webp) |
| **Hub 总控台与项目主题配色** | **常驻服务管理与 Ask AI 配置** |
| ![Hub 总控台](docs/screenshots/2026-12-26%20205204.webp) | ![Dev Server 与 AI 联动](docs/screenshots/2026-12-26%20205142.webp) |
| **与侧边栏融为一体的白天模式** | **命令行防踩坑提醒与 Ask AI** |
| ![白天模式](docs/screenshots/2026-12-26%20200349.webp) | ![命令行防踩坑提醒](docs/screenshots/2026-12-26%20204638.webp) |

### 为什么做这个工具？

主流 Web IDE（如 `code-server` / Monaco Editor）为了性能默认开启虚拟滚动，页面 DOM 中同一时间只渲染屏幕可见的几十行代码，导致浏览器侧栏 AI 无法读全上下文，也难以同时查看多个文件。

**Side Coder** 采用完整 DOM 渲染 + 多文件拼接视图，让 Chrome Gemini、Edge Copilot 等侧栏 AI 能够直接读取完整的项目代码、目录树与运行报错，并通过标准补丁协议完成「自动选文件 → 预览 Diff → 备份 → 原子落盘 → 运行验证 / 自动重启服务 → 一键撤销」的本地闭环。

### 核心特性

- **零外部依赖**：仅使用 Python 标准库 + 原生 HTML/CSS/JS，开箱即用。
- **中英双语界面（`/lang`）**：前端支持一键切换中英文界面，后端与 CLI 统一为简洁英文输出。
- **多文件完整 DOM 展示**：勾选多个文件自动拼接，带行号、轻量语法高亮与实时字符/Token 估算。
- **页面内置 AI 协议**：顶部自带格式规范，侧栏 AI 可直接输出 `SEARCH / REPLACE`、`FULL`、`DELETE` 补丁，或 `SELECT:` / `SELECT_ADD:` 自动选文件指令。
- **全局 `Ctrl+V` 直达 Diff**：复制 AI 输出的补丁或选文件指令，在页面空白处按 `Ctrl+V` 直接弹出红绿 Diff 预览或自动勾选文件。
- **剪贴板自动感应浮动条**：在右侧侧栏点击复制后，本机自动识别属于当前 `PROJECT:` 的补丁或 `SELECT` 指令，右下角秒弹「一键勾选 / 一键预览」浮动卡片，无需切焦点、不用按 `Ctrl+V`，单手即可完成协作。
- **补丁失配精准定位诊断**：`SEARCH` 块匹配失败时，一次性报出单文件内所有失败位置，精确提示最接近行号、首个不一致的行/列及片段对比，支持一键「复制修复提示」。
- **冲突保护与原子回滚**：写入前校验文件哈希拦截外部修改冲突；多文件写入中途异常时自动回滚已改文件，避免项目处于半修改状态。
- **自动备份、回收站与一键撤销**：每次写入或删除自动备份至 `.code_desk_bak/`，删除文件移入项目回收站（`/trash`），支持一键撤销（`↩️`）及独立应急脚本 `rollback.py`。
- **浮动命令面板（`/` 或 `Ctrl+K`）**：支持方向键选择与回车执行，内置命令运行、日志查看、上下文快照、回收站与语言切换。
- **运行、自动测试与日志闭环（`/run`、`/log`）**：在项目目录执行命令（30 秒超时保护、末尾 200 行截断）或查看日志末尾；支持保存/应用后自动测试，并可在通知栏（Notifications）的失败记录中一键重跑。
- **左侧纯文本目录树（`/tree`）**：原地切换交互勾选树与完整 ASCII 目录树，方便 AI 读取全项目结构。
- **Git 勾选提交与安全把关（`🚀` / `/git`）**：自动排除 `.code_desk_bak/`、回收站与 `.code_desk.json`，支持按文件勾选精准提交（`--only`）与一键推送；内置提交前把关，自动取消勾选敏感文件与超大文件（>10MB），支持一键生成/补全 `.gitignore` 及配置缺失的 Git 作者身份。
- **一键打包干净源码 ZIP（`/export`）**：点击顶栏下载图标或输入 `/export`，在项目根目录生成干净的发布用源码压缩包，自动排除 `.git`、备份、回收站、本地配置、敏感文件、根目录 ZIP 与 `.gitignore` 规则。
- **轻量在线编辑与草稿缓存**：支持多文件同时编辑（`Tab` 缩进、`Ctrl+S` 保存），未保存草稿自动缓存并防误丢提醒。
- **本地会话安全保护**：仅监听 `127.0.0.1`，每次启动生成随机 `SESSION_TOKEN` 并在后端校验请求令牌与本机 `Origin`。
- **常驻服务管理与自动重启（`🌐` / `/dev`）**：支持为每个项目配置启动命令与预览地址，实时查看输出日志并一键复制给 AI、新标签页打开预览、应用补丁或保存代码后自动重启服务，并支持一键将应用固定到 Hub「应用」页。
- **Hub 总控台与独立「应用」启动台（`--hub`）**：固定端口的控制中心（默认 `http://127.0.0.1:49999`），内置「项目」与「应用」双视图并支持自定义默认首页。既可总览、筛选、启停与通过系统原生文件夹选择器（兼容 Windows/macOS）添加代码项目，也可直接在「应用」页独立启动、打开和停止已固定的本地 Web 应用，无需打开代码工作台。
- **项目主题色与视觉联动**：内置 10 款暗色主题（莫兰迪 + 宝石霓虹）与 3 档染色深度（轻度/中度/浓郁），Hub 卡片、工作台目录树、协议标题栏与浏览器动态彩色 Favicon 实时联动，并支持在 Hub 顶部一键总开关。
- **跨项目内置帮助文档（`❓` / `/help <主题>`）**：内置 `commands`、`git`、`server` 等使用指南，在任意项目中均可按需展开，方便人阅读或让侧栏 AI 直接读取后逐步指导操作。
- **多项目隔离与别名管理**：自动在 `50000-65000` 分配固定端口，支持 `--name` 别名记忆与 `--bg` 后台静默运行。

### 安全设计

- **纯本地运行**：仅监听 `127.0.0.1`，每次启动生成随机 `SESSION_TOKEN` 并校验本机 `Origin`，无任何云端中转与遥测。
- **人工确认落盘**：AI 无法静默改写本地文件，所有补丁必须先弹出红绿 Diff 预览，经人工确认后才会写入。
- **跨项目防误贴拦截**：补丁与 `SELECT` 指令均携带 `PROJECT:` 标识，在错误的项目标签页中前后端双重强拦截，彻底避免改错仓库。
- **冲突保护与一键回滚**：写入前校验文件哈希拦截外部冲突；多文件写入异常自动原子回滚；每次改动均自动备份至 `.code_desk_bak/`，支持一键撤销（`↩️`）及独立应急脚本 `rollback.py`。
- **剪贴板本地隐私保护**：剪贴板自动感应仅在本机处理、不保存剪贴板历史、接口受 `SESSION_TOKEN` 会话令牌保护、仅将严格匹配当前项目协议（含 `PROJECT:` 与 `MODE:` / `SELECT:`）的内容提供给工作台，且可随时通过底部状态栏开关或 `/clip off` 关闭监听。

### 快速开始

需要 Python 3.10+。

- **一键启动**：Windows 双击 `start.bat`（macOS / Linux 运行 `./start.sh`）即可后台启动 Hub 并自动打开 `127.0.0.1:49999`。

```bash
# 推荐：后台启动 Hub 总控台（默认 http://127.0.0.1:49999）
# 存为浏览器书签，以后直接在网页里添加、启动、切换和停止所有项目
python side_server.py --hub --bg

# 也可通过命令行直接管理单个项目：
# 1. 首次启动并注册项目别名（目录不存在时可加 -c 自动创建）
python side_server.py --root D:\your_project --name my-app

# 2. 以后直接用别名在后台静默启动（关闭终端不影响服务）
python side_server.py --name my-app --bg

# 3. 查看所有已注册项目与端口
python side_server.py --list

# 4. 停止单个项目或停止总控台
python side_server.py --name my-app --stop
python side_server.py --hub --stop
```

### 发布新版本与升级

- **为你的项目发布新版本**：
  1. 在 **Hub** 项目卡片上点击编辑（铅笔图标），更新**项目版本**（如 `0.1.0` → `0.2.0`）。
  2. 回到工作台点击顶栏导出图标（或输入 `/export`），自动在根目录生成带版本号的干净源码包 `<项目名>-v<版本号>.zip`（同一版本重复打包会自动顺延为 `-2`、`-3`）。
  3. 打开内置 Git 面板（`/git`）勾选提交并一键推送。
- **升级 Side Coder 本体**：直接执行 `git pull`（或下载新版 ZIP 覆盖源码），然后重启 Hub 与运行中的工作台即可。本地的 `projects.json`、`hub_settings.json` 及各项目的 `.code_desk.json` 配置均会完整保留。

### 运行测试

`tests/` 目录内置基于 Python `unittest` 的自动化回归测试（覆盖补丁解析、失配诊断、完整性校验、备份回滚、冲突检测、回收站、安全校验与 Git 提交），所有用例均在隔离的临时目录中运行。

```bash
python -m unittest discover -s tests -v
```

也可直接在工作台按 `/` 输入 `/run python -m unittest discover -s tests -v` 执行自检。