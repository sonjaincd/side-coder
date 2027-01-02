<p align="center">
  <img src="brand/side-coder.svg" width="128" height="128" alt="Side Coder">
</p>

<h1 align="center">Side Coder</h1>

<p align="center">
  <strong>Use your AI chat quota to code locally.</strong><br>
  Edit files, preview patches, and run tests with your browser’s AI sidebar.<br>
  Works with Gemini in Chrome and Copilot in Edge.<br>
  <em>No API key, browser extension, MCP server, or tunnel required.</em>
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="https://github.com/sonjaincd/side-coder/releases/latest">Download</a> ·
  <a href="#中文说明">中文说明</a> ·
  <a href="https://sonjaincd.github.io/side-coder-devblog/">开发吐槽本 (Dev Blog in Chinese)</a>
</p>

## Demo

https://github.com/user-attachments/assets/b6553ba0-3408-40ef-bf64-920a902acd34

### Screenshots

| Workbench & Full-DOM Code View | Sidebar AI Collaboration & Diff Preview |
| :---: | :---: |
| ![Workbench](docs/screenshots/2026-12-30%20213718.webp) | ![AI Diff Preview](docs/screenshots/2026-12-26%20195001.webp) |
| **Hub Launcher & Project Themes** | **Dev Server & Ask AI Setup** |
| ![Hub Launcher](docs/screenshots/2026-12-26%20205204.webp) | ![Dev Server & Ask AI](docs/screenshots/2026-12-26%20205142.webp) |
| **Light Mode Matching Browser Sidebar** | **Dev Server Script Guard & Ask AI** |
| ![Light Mode](docs/screenshots/2026-12-30%20213809.webp) | ![Dev Server Notice](docs/screenshots/2026-12-26%20204638.webp) |

## At a Glance

- **Full-DOM Reading & Stacked Tabs**: No virtual scrolling—browse clean VS Code-style tabs while the sidebar AI reads all selected files, directory trees, runtime errors, and the always-on protocol layer underneath.
- **One-Click Patch Loop**: Copy an AI patch or `SELECT` block → clipboard watch (Auto / Prompt / Off, or opt-in **Ultra Direct Apply** for docs or all files) with auto-receipts → colorized diff preview → atomic apply.
- **Safety First**: Runs strictly on `127.0.0.1` with random `SESSION_TOKEN`; deletes, warnings, unselected files, and unsaved drafts always require human approval, with hash conflict checks, auto-backups (`.code_desk_bak/`), and one-click `/undo`.
- **Zero Dependencies**: Pure Python 3.10+ standard library + vanilla HTML/CSS/JS, with a Hub launcher (`:49999`), project color themes, Dev Server manager, Git helper, and bilingual UI (`/lang`).

## Quick Start

Requires **Python 3.10+**.

- **One-Click Launch**: Double-click `start.bat` (Windows) or run `./start.sh` (macOS/Linux) to start the Hub in the background and open `[http://127.0.0.1:49999](http://127.0.0.1:49999)`.

```bash
# Start Hub dashboard in background (recommended)
python side_server.py --hub --bg

# Or launch a single project via CLI
python side_server.py --root D:\your_project --name my-app
python side_server.py --name my-app --bg    # Silent background mode
python side_server.py --list                # List registered projects
python side_server.py --name my-app --stop  # Stop project server
python side_server.py --hub --stop          # Stop Hub
```

### Start with a request

Your sidebar AI can automatically read the **built-in instructions** when you share the workbench tab. You don’t need to explain how to use Side Coder.

1. Open a project in the Hub and share the **workbench tab** with Gemini in Chrome or Copilot in Edge.
2. Ask for what you want. For example, “Add a dark mode toggle to the home page.”
3. Copy the AI’s `SELECT` block or patch. By default, Clipboard Watch prompts you with a floating bar in the workbench. Click to select files or preview a patch. No need to press `Ctrl+V`.

## Command Palette (`/` or `Ctrl+K`)

| Command | Description |
| :--- | :--- |
| `/dev` | Manage project Dev Server (start/stop, auto-restart & live logs) |
| `/run <cmd>` | Run a command in the project root (`/run` repeats the last one) |
| `/log <path> [lines]` | Tail a log file (default 100 lines) at the top of the page |
| `/git` | Selective file Git commit & push with safety guards |
| `/export` | Export a clean release ZIP in the project root |
| `/select <keyword>` | Batch-select files matching a path keyword |
| `/save` / `/load` / `/snaps` | Save, restore, or manage file selection snapshots |
| `/undo` / `/trash` | One-click undo last write or restore deleted files |
| `/tree` / `/lang` / `/settings` | Toggle ASCII tree, switch UI language, or open settings |
| `/help [topic]` | Built-in docs (`commands`, `git`, `server`) |

## Docs & Tests

- Detailed guides: [Commands](helps/commands.md) · [Git Workflow](helps/git.md) · [Dev Server](helps/server.md) · [AI Protocol](docs/ai-protocol.md)
- Run tests: `python -m unittest discover -s tests -v`

---

## 中文说明

**Antigravity 额度不够用，Gemini 网页版额度却用不完？** Side Coder 让你直接使用聊天额度，利用浏览器原生 AI 侧边栏（**Chrome Gemini 侧栏** / **Edge Copilot 侧栏**）进行本地编程、修改项目文件、预览补丁、运行测试——无需 API Key、浏览器扩展、MCP 服务或公网穿透。

> *让 Google 和 Microsoft 负责把侧栏 AI 变得更聪明，Side Coder 负责给越来越聪明的它们，提供一个越来越顺手的工作环境。*

### 演示视频

https://github.com/user-attachments/assets/376aff9b-ded1-4a6a-864a-e844987d0ab6

#### 界面截图

| 工作台全景与完整 DOM 代码视图 | 侧栏 AI 协作与 Diff 变更预览 |
| :---: | :---: |
| ![工作台全景](docs/screenshots/2026-12-30%20213718.webp) | ![AI 协作与 Diff 预览](docs/screenshots/2026-12-26%20195001.webp) |
| **Hub 总控台与项目主题配色** | **常驻服务管理与 Ask AI 配置** |
| ![Hub 总控台](docs/screenshots/2026-12-26%20205204.webp) | ![Dev Server 与 AI 联动](docs/screenshots/2026-12-26%20205142.webp) |
| **与侧边栏融为一体的白天模式** | **命令行防踩坑提醒与 Ask AI** |
| ![白天模式](docs/screenshots/2026-12-30%20213809.webp) | ![命令行防踩坑提醒](docs/screenshots/2026-12-26%20204638.webp) |

### 开箱速览

- **完整 DOM 渲染与叠层标签栏**：告别虚拟滚动，前端以清爽的 VS Code 叠层标签页浏览单文件，侧栏 AI 同时穿透通读全部已选源码、目录树、运行报错与底层常驻协议。
- **丝滑补丁闭环**：复制 AI 输出的补丁或选文件指令 → 剪贴板感应（自动 / 逐次确认 / 关闭，或可在设置中解锁 **Ultra 免确认直写**，支持仅文本文档或全部文件）与自动回执 → 红绿 Diff 预览 → 原子写入。
- **安全可回退**：仅监听 `127.0.0.1` 并校验随机 `SESSION_TOKEN`；删除操作、语法/完整性告警、未勾选已有文件及含未保存草稿的文件始终强制人工确认，写入前做哈希冲突检查并自动备份（`.code_desk_bak/`），支持一键 `/undo`。
- **零依赖开箱即用**：纯 Python 3.10+ 标准库 + 原生前端，内置 Hub 总控台（`:49999`）、项目主题色、常驻服务管理、Git 提交助手与中英双语切换（`/lang`）。

### 快速开始

需要 **Python 3.10+**。

- **一键启动**：Windows 双击 `start.bat`（macOS / Linux 运行 `./start.sh`）即可后台启动 Hub 并自动打开 `[http://127.0.0.1:49999](http://127.0.0.1:49999)`。

```bash
# 推荐：后台启动 Hub 总控台
python side_server.py --hub --bg

# 或通过命令行直接管理单个项目
python side_server.py --root D:\your_project --name my-app
python side_server.py --name my-app --bg    # 后台静默启动
python side_server.py --list                # 查看已注册项目与端口
python side_server.py --name my-app --stop  # 停止单个项目
python side_server.py --hub --stop          # 停止 Hub
```

#### 直接说你想做什么

工作台已内置 **AI 交互指令**，侧栏 AI 可自动读取，无需手动说明操作方式。

1. 在 Hub 中打开项目，把**工作台标签页**分享给 Chrome 的 Gemini 或 Edge 的 Copilot。
2. 直接说出你的需求，比如「帮我给首页加个深色模式切换按钮」。
3. 复制 AI 给出的 `SELECT` 指令或补丁。剪贴板感应默认开启，采用「逐次确认」模式。点击工作台浮动条即可选取文件或预览补丁，无需按 `Ctrl+V`。

### 常用命令速查（按 `/` 或 `Ctrl+K`）

| 命令 | 说明 |
| :--- | :--- |
| `/dev` | 打开常驻服务面板（启停、自动重启与实时日志） |
| `/run <cmd>` | 在项目目录执行命令（单独 `/run` 重跑上次命令） |
| `/log <path> [lines]` | 查看日志文件末尾（默认 100 行）并置顶展示 |
| `/git` | 勾选文件精准提交并一键推送（带敏感/大文件把关） |
| `/export` | 在项目根目录一键打包干净的发布源码 ZIP |
| `/select <keyword>` | 按路径关键词批量勾选文件 |
| `/save` / `/load` / `/snaps` | 保存、恢复或管理上下文文件快照 |
| `/undo` / `/trash` | 一键撤销上次写入，或从项目回收站恢复删除文件 |
| `/tree` / `/lang` / `/settings` | 切换纯文本目录树、界面语言或打开设置 |
| `/help [topic]` | 展开内置指南（`commands`、`git`、`server`） |

### 更多文档与自检

- 详细说明：[命令手册](helps/commands.md) · [Git 指南](helps/git.md) · [常驻服务](helps/server.md) · [AI 协作协议](docs/ai-protocol.md)
- 运行回归测试：`python -m unittest discover -s tests -v`

### [Side Coder 开发吐槽本](https://sonjaincd.github.io/side-coder-devblog/)

Gemini 写代码，Codex 找 Bug，我负责在两个 AI 之间复制粘贴。至于 Side Coder 当初是为了解决什么问题来着？

从[前言](https://sonjaincd.github.io/side-coder-devblog/posts/01.html)读起，或者直接看看[我们是怎么调查第一颗 Star 的](https://sonjaincd.github.io/side-coder-devblog/posts/03.html)。
