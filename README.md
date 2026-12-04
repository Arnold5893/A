# A

当前源码已按 2026-12-01 要求移除全部模板功能：没有模板设置、文件夹默认模板、模板接口或编辑回写；已有文档和事项保留。升级时执行 `pnpm db:generate`、`pnpm db:migrate`；开发运行使用 `pnpm dev:desktop`；根 PRD 已原位修订，见 [本轮实施与验证](docs/V2_IMPLEMENTATION.md)。
release 中已有的 1.0.0 安装包及源码压缩包为前一版产物，不包含本轮修改。

Windows 优先的计划、文档与记录桌面应用。React 界面打包在 Electron 内，独立 Fastify API 与 PostgreSQL 保存账号和私人数据。采用 Notion 风格的黑白灰界面，不依赖模型 API 或商业编辑器服务。

## 使用

安装 `release/A Setup 1.0.0.exe`，启动 **A**。首次登录可展开“服务地址”填写已部署的 API 地址；远程服务使用 HTTPS，本机开发可以使用 `http://localhost:3001`。每位用户注册自己的邮箱与密码。

- **Today** 是每日计划快速入口：每天首次打开创建当天计划，跨零点自动切换，不补建历史。顶部日期按钮可浏览其他日期；没有计划时需点击创建。存放目录在设置→工作区选择，每位用户每天定位一份主计划；删除后可恢复或明确重建。日历与总记录消费同一 Task，修改后同步。
- 文件树包含每日计划、文档、随笔；支持子文件夹、画廊/列表、移动、重命名和回收恢复；普通新建文档统一为空白正文。
- **习惯没有独立文件夹**。从“习惯”入口打开管理卡片，支持启停、行内编辑、重复星期、标签、排序和每日累计时长目标；不提供截止日期输入。左侧方框表示启用／停用，不是当天打卡。计划文档菜单的“显示习惯”控制当前计划的引用，普通文档不提供该开关。
- 正文直接书写，插入内容统一从正文右键菜单进入。支持标题、粗斜体、列表、普通待办、代码、Markdown 引用、可编辑表格、分栏和嵌入视图；已有文档集合等内容仍可展示。文档不支持子文档结构。
- 事项只需名称，日期、时长、进度、标签、反思均可留空；通过事项右键等入口进入属性和用时分段。实际用时按分段累计，习惯定义修改保留已有实例与历史记录。
- 设置采用分类导航和独立详情滚动；在“设置 → 快捷键”查看当前支持的快捷键，F1 可直接打开该分类。
- 总记录只汇总明确加入的事项。表头可改名、拖列、调宽、排序、隐藏/恢复列，支持自定义属性。搜索与习惯开关只改变个人显示。
- 共享给已注册邮箱，对方查看整张总记录并评论/回复，不能编辑任务或打开私密资料正文。没有假分享或公开链接。
- 导入 `.md`、`.txt`、`.docx` 到可编辑普通文档，不自动生成 Task。`.doc` 需先另存为 `.docx`。Word 保留语义内容，不承诺精确排版；图片、复杂对象等有转换说明。无需安装 Microsoft Word。
- 文档可导出 Markdown，总记录可导出 CSV，设置可导出不含密码/会话的 JSON 备份。

安装包未代码签名。保留系统正常安全检查，不需要关闭安全保护。版本覆盖升级保留 userData；卸载不删除服务端数据。实际检查范围见 [VERIFICATION](docs/VERIFICATION.md)。

## 开发启动

日常开发直接运行：

```powershell
pnpm dev:desktop
```

此命令检查本地 API；需要时启动 PostgreSQL、生成数据库客户端、执行迁移、启动 API，随后打开 Electron。运行期间持续检查服务，数据库中断或 API 退出后自动恢复。关闭窗口时只停止本次启动的服务，数据库通过正常停机退出。

桌面查询遇到短暂断连或 502/503/504 时会限时重试；创建、修改、删除等写入不会自动重发，避免操作结果未确认时造成重复内容。服务端错误显示请求编号，供终端日志定位。
首次打开自动进入“本地空间”，无需输入邮箱或密码。设备身份通过系统加密存储保留，重启继续使用同一空间。
原有注册、登录和认证 API 保留；通过账户菜单退出后，可选择邮箱登录或直接进入本地空间。
本地空间与邮箱账户分别保存数据，目前不自动合并。不要删除 userData 中的本地身份文件。
如果 API 无法访问，界面显示连接错误和重试按钮，不再把网络错误当成未登录。
此启动编排适用于源码开发模式；此前生成的安装包尚未包含本次更改。
下面的分步命令用于首次准备依赖或分别调试各服务。

Node.js **24 LTS**、pnpm **10.33.0**。生产数据库为 PostgreSQL 17。终端用户无需这些开发工具。

PowerShell：

```powershell
corepack enable
Copy-Item .env.example .env
# 编辑 .env，替换 BETTER_AUTH_SECRET；部署时也替换 DB_PASSWORD
pnpm install --frozen-lockfile
pnpm exec install-electron
docker compose up -d db
pnpm db:generate
pnpm db:migrate
pnpm dev:api
```

bash：

```bash
corepack enable
cp .env.example .env
pnpm install --frozen-lockfile
pnpm exec install-electron
docker compose up -d db
pnpm db:generate
pnpm db:migrate
pnpm dev:api
```

另一个终端执行 `pnpm dev:desktop`，直接启动 Electron 窗口。首次注册即可使用，不预置用户密码或完成数据。

没有 Docker 的开发机，可另开终端运行 `pnpm dev:db`。这是可选的本机 PostgreSQL 17 开发启动工具，数据写到 `.local/postgres`，仅绑定回环地址；不是桌面应用的运行要求。默认开发账号和数据库与 `.env.example` 一致。脚本同时准备独立 `daylight_test` 数据库；生产不要使用示例口令。

服务默认限流为每地址每分钟 300 次，可用 `API_RATE_LIMIT_MAX` 显式配置；超限返回 429。桌面端到端测试使用独立服务和测试数据库，测试服务单独提高额度，避免连续压力验收误触正常限额。

## 检查与发行

```bash
pnpm typecheck
pnpm lint
pnpm test
# 独立 *_test PostgreSQL 数据库先执行迁移，详见 docs/VERIFICATION.md
pnpm test:integration
pnpm build:api
pnpm build:desktop
pnpm test:desktop-e2e
# Windows x64 构建机
pnpm dist:win
```

桌面 E2E 启动两套真实 Electron 窗口，使用隔离 userData 和独立数据库；系统文件选择器在测试中返回受控样本文件，实际转换 Worker、API 和数据库仍运行真实代码。

输出目录：API `dist/api`，桌面 `apps/desktop/out`，安装包、源码压缩包和校验值 `release`。`pnpm dist:win` 生成完整 NSIS 包，包含运行时、界面和导入 Worker，以及不含凭据/依赖/运行数据的 `A-1.0.0-source.zip`。开发服务器关闭后仍能打开客户端；登录数据操作需要 API 服务。

服务端部署、HTTPS、数据库备份与恢复见 [OPERATIONS](docs/OPERATIONS.md)；架构与差异见 [ADR-001](docs/ADR-001.md)、[ADR-002](docs/ADR-002.md)，依赖与许可见 [DEPENDENCIES](docs/DEPENDENCIES.md)。

## 范围

首版没有实时多人编辑、完整离线数据库、多端冲突自动合并、外部日历同步、Word 精确版式还原、附件存储、AI 自动规划或自动更新服务器。断网时保留已加载界面和本机文档草稿，失败明确显示，允许重试。不会把失败标为“已保存”。

项目使用 MIT 许可；本次原始 PRD 与 HTML 参考文件保留。
