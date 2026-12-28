# Side Coder 命令面板与快捷键速查

按 `Ctrl+/` 或 `Ctrl+K` 打开浮动命令面板，支持上下方向键选择、`Enter` 执行、`Esc` 关闭。

## 常用命令
- `/help`：在命令面板中列出所有命令；输入 `/help <主题>`（如 `/help commands`、`/help git`、`/help server`）在主视图展开详细帮助文档。
- `/run <命令>`：在当前项目根目录执行终端命令（最长 30 秒超时保护），结果直接展示在顶部卡片；单独输入 `/run` 可一键重跑上一条命令。
  - 示例：`/run pytest`、`/run python -m py_compile side_server.py`
  - 注意：`/run` 为非交互式执行，请避免运行需要终端交互选择的脚手架命令（如 `npm create`、`vitepress init`）；初始化项目建议直接生成配置文件后再执行非交互安装（大依赖可在外部终端安装）。
- `/autotest [命令|off]`：配置或开关「应用补丁后自动运行测试」，失败时自动生成可一键复制给 AI 的报错摘要。
- `/log <路径> [行数]`：读取项目内日志文件末尾（默认 100 行）展示在顶部。
  - 示例：`/log app.log`、`/log logs/error.log 150`
- `/select <关键词>`：按路径关键词批量勾选文件，如 `/select static/` 或 `/select .py`。
- `/clear`：清空当前已勾选的文件。
- `/save <名称>` / `/load <名称>` / `/snaps`：保存、恢复或管理当前勾选文件的上下文快照。
- `/tree`：切换左侧交互目录树 / 纯文本完整目录树（方便右侧 AI 一次看清项目结构）。
- `/trash`：打开项目回收站（`.code_desk_trash`），支持原位还原或彻底清空。
- `/undo`：撤销最近一次补丁或删除操作，从 `.code_desk_bak` 恢复备份。
- `/dev`：打开常驻服务 (Dev Server) 管理面板。
- `/export`：将当前项目打包为干净的源码 ZIP 保存到项目根目录（自动排除 `.git`、备份、回收站、本地配置、敏感文件与 `.gitignore` 规则）。
- `/git`：打开 Git 提交与推送面板。
- `/list`：查看所有通过 `--name` 或 Hub 注册的项目、路径与端口。
- `/settings`：打开工作台设置面板。
- `/lang [zh|en|auto]`：切换界面与协议语言。

## 全局快捷键
- `Ctrl+V`（在页面空白处）：自动识别剪贴板中的 `FILE:` 补丁并预览 Diff，或识别 `SELECT:` / `SELECT_ADD:` 自动勾选文件。
- `Ctrl+/` 或 `Ctrl+K`：打开命令面板。
- `Ctrl+S`（在文件内联编辑框中）：保存当前编辑并自动备份。
- `Esc`：关闭当前弹窗。