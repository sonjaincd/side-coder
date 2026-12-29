# Side Coder 的 AI 协作协议怎么拆

给下一轮开发的 Gemini。本文按 2026-12-28 的工作区源码整理，包含 v0.3.3 发布后的本地改动。**第 1、2 节记录现状，第 3、4 节是设计建议。** 本文不会被工作台自动加载，示例也不代表新增了指令。

建议先明确工作台与目标项目的关系，再拆分现有中英文协议，最后接入项目级「函数索引」。用户只需要决定项目是否需要索引，不必自己编写协议，也不必先选项目类型。

## 0. 先说清楚在用什么、要做什么（优先提案）

现有中英文 `protocolBody` 的最后一条已经提醒 AI 不要要求最终用户使用 Side Coder。新建项目时，AI 在设计架构之前就需要知道这一点。建议将这条移到协议开头并改写，替换原来的末条，避免重复。无论项目是否开启索引，协议折叠时也在标题旁保留第一句。项目名取当前工作台的 `metaInfo.project`，不要从文件内容猜测。

### 建议常驻文案

> 你正在使用 Side Coder 开发「{project}」。默认交付一个能脱离 Side Coder 独立运行的应用。
>
> 你是协助开发的 AI。下方协议用于你与开发者选取文件、修改源码和验证结果。目标应用里的 AI、提示词、输入输出格式和操作步骤，按该应用的需求设计。即使流程相似，也不要自行把 Side Coder 当作应用的界面、底座或运行依赖。
>
> 如果用户明确要修改 Side Coder 本身、开发它的扩展或集成指定组件，按明确的范围处理。已有项目先核对源码和文档，保留已有依赖。只有在交付形式确实不清楚且会影响架构时，才先向用户确认。

英文对应文案：

> You are using Side Coder to develop “{project}”. By default, deliver an application that runs independently of Side Coder.
>
> You are the development assistant. Use the protocol below with the developer to select files, edit source code, and verify changes. Design the target application's AI roles, prompts, data formats, and workflow from its own requirements. Similar workflows do not imply that the application should embed Side Coder or depend on it at runtime.
>
> If the user explicitly requests changes to Side Coder itself, an extension, or a specific integration, follow that scope. For existing projects, check the source and docs and respect existing dependencies. Ask for clarification only when the intended deliverable is unclear and the answer would change the architecture.

### 实例：德语课程制作台

用户说「像 Side Coder 一样，每一步生成提示词，交给侧边栏 AI，再把结果复制回来」。这里明确借鉴的是交互方式。即使开发和制作课程用的是同一个 Gemini，也要区分它此刻在做哪件事。

| 问题 | 开发课程制作台时 | 老师制作课程时 |
| --- | --- | --- |
| 谁在使用什么？ | 开发者打开 Side Coder，编辑课程制作台项目 | 老师打开课程制作台，选择语言等级和主题 |
| AI 收到什么任务？ | 实现「生成听力对话」这个步骤 | 按课程提示词写一段 A2 德语对话 |
| AI 返回什么？ | 发给工作台的文件选择指令或源码补丁 | 发给课程制作台的对话、词汇和练习，格式由制作台定义 |
| 谁处理结果？ | Side Coder 展示差异，开发者确认写入 | 制作台校验课程内容，老师预览、修改、保存 |

例如，开发者说「给第二步写一个生成听力对话的提示词」，应把这段提示词做进课程制作台。不要在开发会话里直接完成一节课，也不要让老师拿着 `PROJECT / FILE / MODE` 补丁去更新教材。开发时可以用 `/dev` 启动预览，交付时要说明应用自身的启动方式。独立运行不妨碍老师继续使用浏览器侧边栏，也不意味着需要另接模型 API。

**验收办法**：用新会话提出上面的建站需求，不提示答案，检查第一版方案里谁生成提示词、谁接收课程内容、内容保存在哪里。按应用自己的说明启动它，关闭 Side Coder 后，老师仍应能完成一轮「生成提示词 → 复制给 AI → 导入结果 → 保存课程」。再用「给 Side Coder 本身加一个课程预览面板」做对照，确保 AI 能识别明确的集成需求。以上为测试场景，无需逐项加入常驻文案。

## 1. 现有协议清单

目前 [static/i18n.js](../static/i18n.js) 里的中英文 `protocolBody` 各是一整段文本。[static/app.js](../static/app.js) 的 `getProtocolText()` 填入当前项目名，`renderProtocolBox()` 将结果写到页面的 `#proto-body`。以下分类名供重构时使用。最后一列是建议的展示方式。

| 分类 | 现有内容 | 建议展示 |
| --- | --- | --- |
| 工作边界 | Side Coder 是开发工具。设计目标应用、编写用户文档时，不要要求最终用户安装或使用 Side Coder。 | 首条常驻，见第 0 节 |
| 阅读与核查 | 修改或核查已有文件前，确认文件已勾选且能看到原文。目录树只能说明路径，不能证明内容正确。 | 常驻 |
| 获取上下文 | 缺文件时先发 `SELECT` 或 `SELECT_ADD`。需要全局结构时请用户点目录树或输入 `/tree`。 | 常驻 |
| 修改文件 | 带语言标识的代码块，项目名、相对路径、修改模式、唯一匹配的上下文、整段结束标记。 | 常驻 |
| 协作节奏 | 多步骤任务先简述方案并确认，每轮只处理少量相关文件。给可直接预览的补丁，说明如何验证，等待用户反馈。 | 常驻 |
| Markdown 编辑 | 修改前先切到源码模式，确认原始标记、空格和链接，避免拿渲染结果做 SEARCH。 | 选中 Markdown 时 |
| 命令与上下文管理 | `Ctrl+/` 或 `Ctrl+K` 打开命令面板。`/list` 管理项目，`/save` 和 `/load` 保存与恢复勾选列表。 | 常驻简述，细节放帮助 |
| 执行与排错 | `/run` 跑非交互短命令，默认超时 30 秒；`/log` 查看日志末尾。避免交互式脚手架，初始化可用 FULL 写配置，大依赖安装可用外部终端。 | 常驻简述，细节放帮助 |
| 常驻服务 | 长时间运行的开发服务走顶部「常驻服务」或 `/dev`，别塞进 `/run`。 | 常驻一句，即使尚未配置服务 |
| 测试、恢复与提交 | 预览时可勾选应用后测试并生成反馈。改写有备份，`/undo` 撤销，`/trash` 恢复删除，服务无法启动时可用 `python rollback.py`，`/git` 提交。 | 常驻简述，细节放帮助 |
| 帮助入口 | 底部「帮助」或 `/help commands`、`/help server`、`/help git`。让用户展开后，AI 读取再指导。 | 常驻 |

**折叠提示也属于协作流程。** 没选文件时展开协议并禁用折叠。首次选中文件会自动折叠。折叠状态由 `protoSubCollapsed` 提醒尚未看过完整协议的 AI 请用户先展开。切换语言时也要保持提示与实际状态一致。

## 2. 哪些文本可以交给工作台处理

### AI 输出给工作台的两种文本

以下示例使用项目别名 `demo`。实际输出时换成页面显示的当前项目名，标记本身不随界面语言翻译。选文件和改文件分轮进行。

**选文件。** `SELECT:` 替换当前勾选，保留原勾选时改用 `SELECT_ADD:`。每行一个相对路径。选文件不需要补丁结束标记。等待原文展示后再判断。

```text
PROJECT: demo
SELECT:
src/app.py
README.md
```

**改文件。** 一个代码块只放一份补丁，顶部一个 `PROJECT:`，中间可重复 `FILE:` 和 `MODE:`，最后单独一行 `=== END ===`。不要把两个完整补丁首尾拼接。正文含 Markdown 三反引号时，外层可用四反引号。

```text
PROJECT: demo
FILE: src/app.py
MODE: PATCH
<<<< SEARCH
def greet(name):
    message = "Hi " + name
    return message
====
def greet(name):
    message = "Hello " + name
    return message
>>>> REPLACE
FILE: notes.txt
MODE: FULL
Greeting updated.
=== END ===
```

- `PATCH` 用于局部替换，SEARCH 带 2–3 行上下文确保唯一匹配，可有多组替换。
- `FULL` 用于新建或完整重写，提供全文。`DELETE` 将目标移入回收站，不需要正文。
- 输出规范要求带项目名。手动解析对省略项目名有兼容处理，剪贴板自动识别要求项目名匹配。不要把兼容行为写成推荐格式。
- 当前预览界面会拦截缺失末尾标记、项目不符、匹配失败、Python/JSON 语法错误及整批无变化等情况。重复项目头或文件交界处多余的结束标记会被解析器拒绝。混合补丁跳过无变化文件。提示词不能代替这些检查。

### 用户操作与工作台反馈

- `/run`、`/dev`、`/git` 等由用户在命令面板执行。AI 可以建议操作，不要把它们塞进补丁。完整命令见 [命令速查](../helps/commands.md)。特别注意 `/select 关键词` 按路径筛选，与 `SELECT:` 列出具体文件不同。
- 「让 AI 帮我填」会生成启动命令和预览地址的问询。`copyDevAskAiPrompt()` 负责复制问题，用户将答案填回表单。
- 「复制修复提示」、测试反馈和常驻服务日志由工作台生成，交给 AI 排错。它们在出错时才有具体内容，无需常驻在协议正文中。

## 3. 项目级函数索引怎么接入（提案）

在 Hub 创建或导入项目时提供一个「启用函数索引」开关，已有项目可以在 Settings 里随时改变。启用后再显示子选项「为新增或修改的函数补充用途说明」。建议旧项目默认关闭，避免打开别人的仓库就改变源文件。

| 项目设置 | AI 读到的附加规则 | 对源文件的影响 |
| --- | --- | --- |
| 关闭索引 | 无 | 保持原有工作流 |
| 只开索引 | 如何查看函数、定位文件、请求原文 | 可读取已有注释，扫描过程不改文件 |
| 索引和说明均开启 | 再追加下方的函数说明规范 | 仅随本次明确要求的代码修改提交，由用户预览 |

**可以给 AI 的说明片段草案**

> 项目已启用函数索引。索引只用于定位。修改或核查之前，先读取对应的源码。新增函数或改变函数用途时，写一句简短说明，指出它解决的问题或重要副作用。已有准确的文档注释就复用；缺少说明时可按下例标注。不要顺手给无关函数补注释。

```python
# @side: 生成补丁预览，检查匹配和语法，不写入磁盘
def preview_operations(raw_text: str) -> dict:
    ...
```

```javascript
// @side: 切换文件勾选状态，新增选择时滚动到对应代码块
async function toggleFile(f) {
    // ...
}
```

**缺标记时的处理顺序**

1. 后台先尝试识别函数、所在类、签名和范围，读取现有文档注释。Python 可用标准库 `ast`。无法可靠确定边界时回退到文件，不猜结束行。
2. 有名称没说明，先照常显示。用户点「让 AI 补全说明」后，只展示缺说明的相关源码，生成问询。例：“请阅读下列函数原文，按文件路径、限定名、用途各写一行。看不到实现的跳过，不修改源码。”
3. 建议把生成的说明作为本地索引数据保存，按项目、路径、限定名和内容版本核对。文件已变更时不沿用旧答案。只补说明不应产生源代码补丁。

第一版可先用现有 `SELECT:` 读取函数所在文件。**当前没有 `INDEX:`、`SELECT_SYMBOL:` 或按行号选取的解析入口。** 等相应功能真正可用，再把示例放进运行时协议。如果未来只展示函数片段，必须清楚标识“局部内容”，并防止把片段当作整文件 FULL 写回。

## 4. 建议的实施顺序和验收

1. 先拆文案。中英文使用同一组分类键和顺序，保留 `getProtocolText()` 作为组装入口，项目名继续来自 `metaInfo.project`。第一步全部加载，核对拆分前后没有丢规则。
2. 再做按需展示。项目开关控制索引片段，当前勾选文件控制 Markdown 提醒。初始化、切换语言、更新项目设置及选择变化时重新组装，保留用户当前的展开状态。只折叠 DOM 不会缩短协议文本，未启用的片段应从组装结果中移除。
3. 工作台能力与提示文案同步上线。仅改协议文案时不改补丁语法，不增加模型 API 调用，不自动改写用户文件。

验收时用两个项目同时打开，分别开启和关闭索引，检查刷新后开关互不影响。再测试中文、英文和跟随浏览器三种设置，确认项目名正确、协议无重复、示例仍可解析。最后用一次真实任务验证：让 AI 核查一个没勾选的文件，它应先要求读取原文；让它启动博客，它应能找到 `/dev`。

### 代码入口

- [static/i18n.js](../static/i18n.js) — 两份 `protocolBody`、折叠提示、修复提示、Dev Server 问询。
- [static/app.js](../static/app.js) — `getProtocolText`、`renderProtocolBox`、`setProtocolCollapsed`、`tryHandleSelectCommand`、`previewPatchText`、`runCmdPalette`。
- [side_server.py](../side_server.py) — `parse_patch_payload`、`preview_operations`、`inspect_clipboard_for_project`、`load_project_config`、`save_project_config`。
- [tests/test_patch.py](../tests/test_patch.py) — 补丁边界、匹配与无变化文件的回归用例。
