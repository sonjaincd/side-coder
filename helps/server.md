# Side Coder 启动、Hub 总控台与常驻服务指南

## 1. 启动 Side Coder Hub（推荐）
在 Side Coder 所在目录运行：
- 前台启动：`python side_server.py --hub`（默认端口 `49999`，访问 `http://127.0.0.1:49999`）
- 后台静默启动：`python side_server.py --hub --bg`
- 停止 Hub：点击页面右上角「停止总控台」电源按钮，或运行 `python side_server.py --hub --stop`

在 Hub 页面中可以：
- 点击 **+ 添加项目** 浏览选择目录并注册别名；
- 一键启动/停止单个项目或全部项目；
- 点击项目卡片右上角的彩色圆点自定义项目主题色与染色深度，或在顶部一键开关「项目配色」。

## 2. 命令行直接启动单个项目
- 首次启动并注册别名：`python side_server.py --root D:\your_project --name my-app --bg`
- 后续按别名启动：`python side_server.py --name my-app --bg`
- 停止指定项目：`python side_server.py --name my-app --stop`
- 查看已注册项目：`python side_server.py --list`

## 3. 常驻服务 (Dev Server) 管理
点击工作台顶栏「常驻服务」按钮或输入 `/dev` 打开常驻服务面板，适合需要一直运行的前后端项目（如 `npm run dev`、`python server.py`、`uvicorn ...`）：
1. 填写 **启动命令** 与 **访问地址**（如 `http://127.0.0.1:8000`）。
2. 可勾选 **应用补丁 / 保存代码后自动重启（仅在运行中触发）**。
3. 点击 **启动** 后，面板会实时滚动输出日志；遇到报错可点 **复制给 AI** 一键粘贴回侧栏排查。

## 4. 应急回滚
如果误改代码导致项目服务无法启动，可在项目根目录终端运行 `python rollback.py` 恢复最近一次自动备份。