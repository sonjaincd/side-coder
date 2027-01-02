# v0.3.7 · New Chat, Same Project / 新开对话，接着干活

## 🧠 Recent Changes Memory

- Side Coder keeps the last 15 project changes, including timestamps, affected files, summaries, and undo records.
- The AI can use the optional `SUMMARY` field to explain what changed and why.
- Share the workbench tab in a new conversation so the sidebar AI can read recent changes.
- Use `/recent` to review and copy the full list when switching conversations or AI assistants.
- The notification center now has **Messages** and **Recent Changes** tabs.

## 🌐 Built-in HTML Preview

- Preview static HTML pages directly in the workbench.
- Switch between code and preview, refresh the preview, or open it in a new tab.
- Previews run in a sandbox with file type and size limits.

## ✨ Improvements & Fixes

- Newly created files are automatically selected and opened, with their parent folders expanded.
- Diff Preview shows the patch summary and affected file count when a summary is provided.
- The welcome screen now shows instructions for the active clipboard mode.
- Fixed missed clicks during Hub refreshes and when returning from the AI sidebar.
- Improved isolation for HTML, SVG, and XML previews.
- Fixed an issue where delayed responses could restore cleared change history.

**Still zero third-party runtime dependencies. No API keys or browser extensions required.**

---

## 中文更新说明

### 🧠 AI 最近修改记忆

- 工作台自动保留最近 15 条项目修改记录，包括时间、涉及文件、修改摘要及撤销记录。
- AI 交互协议新增可选字段 `SUMMARY`，用于说明改了什么、为什么改。
- 新开对话后，把工作台标签页分享给侧栏 AI，它就能读取近期修改记录。
- 输入 `/recent` 可查看并一键复制全部记录，方便切换对话或交给其他 AI 接着做。
- 消息中心新增「消息记录」和「最近修改」两个标签页。

### 🌐 内置 HTML 预览

- 在工作台内直接预览静态 HTML 页面。
- 可切换源码与预览、刷新预览，或在新标签页中打开。
- 预览在沙箱中运行，并限制可访问的文件类型和大小。

### ✨ 体验优化与问题修复

- 新建文件写入后，工作台会自动勾选文件、展开所在目录并打开文件。
- 补丁带有摘要时，Diff 预览会显示修改摘要和涉及的文件数量。
- 欢迎页根据当前剪贴板模式显示操作提示。
- 修复了 Hub 自动刷新及从 AI 侧栏切回工作台时偶发的点击失效问题。
- 加强了 HTML、SVG、XML 预览的隔离。
- 修复了请求延迟返回时，已清空的修改记录可能重新出现的问题。

**依然零第三方运行依赖，无需 API Key，无需浏览器扩展。**
