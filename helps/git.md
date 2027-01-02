# Side Coder Git 提交与推送指南

点击顶栏「Git」按钮或输入 `/git` 打开 Git 提交与推送面板。

## 1. 日常提交流程
1. 面板会自动读取当前分支、远程仓库与变更文件列表（自动忽略 `.code_desk_bak`、`.code_desk_trash` 与 `.code_desk.json`）。
2. 勾选需要纳入本次提交的文件（默认全选）。
3. 填写提交说明（Commit Message），例如：`feat: add built-in help docs`。
4. 点击 **仅提交**（本地 commit）或 **提交并推送**（commit + push；首次推送无 upstream 分支时会自动执行 `git push -u`）。

## 2. 提交前安全把关（内置保护）
打开 Git 面板时会自动进行三项检查，防止首次提交踩坑：
- **敏感与大文件拦截**：检测到 `.env`、`.key`、`.pem` 等敏感文件或超过 10MB 的大文件时，自动取消勾选并标注提醒（确需提交再手动勾选）。
- **`.gitignore` 缺失/漏项补全**：若项目缺少 `.gitignore` 或漏掉常用忽略规则（如 `.env`、`.code_desk_bak/`、`*.zip`），顶部会提示并支持一键生成或补全。
- **作者身份兜底**：未配置 `user.name` 或 `user.email` 时，顶部会直接提示并支持一键配置当前仓库的提交身份。

## 3. 绑定或修改远程仓库
- 点击面板右上角的 **绑定远程** / **修改远程**，填入 SSH 或 HTTPS 地址（如 `git@github.com:user/repo.git`）。
- 面板顶部会展示当前 `origin` 地址以及当前仓库生效的 `user.name <user.email>`，点击作者信息旁的 **铅笔图标** 即可随时修改当前项目的提交身份。

## 4. 多账号（GitHub / Gitee 等）配置建议
如果需要为不同项目使用不同的 Git 账号，可直接为当前仓库单独设置局部提交身份（仅写入 `git config --local`，不会影响其他项目及全局配置）：
- 在 Git 面板顶部点击当前作者姓名/邮箱旁的 **铅笔图标**，修改 `user.name` 与 `user.email` 并保存即可；修改后不会影响远程仓库地址或 SSH 推送认证。
- 也可在命令面板手动执行：
  - `/run git config --local user.name "你的用户名"`
  - `/run git config --local user.email "你的邮箱"`
- 若使用多把 SSH Key，可在 `~/.ssh/config` 中配置不同 `Host` 别名，再通过「修改远程」将远程地址改为对应别名（例如 `git@github-work:user/repo.git`）。

## 5. 常见排查
- **提示不是 Git 仓库**：先在项目目录执行 `git init` 初始化仓库。
- **推送超时或失败**：检查网络/代理或 SSH Key 权限，可在命令面板用 `/run git status` 或 `/run git remote -v` 排查。