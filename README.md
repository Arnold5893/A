# A

当前源码已改为本地优先：SQLite 统一保存私人数据及原始附件，普通使用无需账号、网络、API 或 PostgreSQL；开启或访问共享时才使用云端邮箱验证码登录。详见 [存储、导出与恢复](docs/LOCAL_FIRST_STORAGE.md)。

`release` 中旧的 1.0.0 安装包及源码包不代表本轮实现；重新构建后再分发。React 界面与本地存储工作进程一起打包在 Electron 内。

## 使用

安装本轮构建的 A，直接打开本地空间。无需安装 Node、数据库或配置服务地址。设置中可以完整导出、自动备份和恢复；共享账号与本地空间分别管理。

- **Today** 是每日计划快速入口：每天首次打开创建当天计划，跨零点自动切换，不补建历史。顶部日期按钮可浏览其他日期；没有计划时需点击创建。存放目录在设置→工作区选择，每位用户每天定位一份主计划；删除后可恢复或明确重建。日历与总记录消费同一 Task，修改后同步。
- 文件树包含每日计划、文档、随笔；支持子文件夹、画廊/列表、移动、重命名和回收恢复；普通新建文档统一为空白正文。
- **习惯没有独立文件夹**。从“习惯”入口打开管理卡片，支持启停、行内编辑、重复星期、标签、排序和每日累计时长目标；不提供截止日期输入。左侧方框表示启用／停用，不是当天打卡。计划文档菜单的“显示习惯”控制当前计划的引用，普通文档不提供该开关。
- 正文直接书写，插入内容统一从正文右键菜单进入。支持标题、粗斜体、列表、普通待办、代码、Markdown 引用、可编辑表格、分栏和嵌入视图；已有文档集合等内容仍可展示。文档不支持子文档结构。
- 事项只需名称，日期、时长、进度、标签、反思均可留空；通过事项右键等入口进入属性和用时分段。实际用时按分段累计，习惯定义修改保留已有实例与历史记录。
- 设置采用分类导航和独立详情滚动；在“设置 → 快捷键”查看当前支持的快捷键，F1 可直接打开该分类。
- 总记录只汇总明确加入的事项。表头可改名、拖列、调宽、排序、隐藏/恢复列，支持自定义属性。搜索与习惯开关只改变个人显示。
- 共享给已通过邮箱验证码登录的账号，对方查看整张总记录并评论/回复，不能编辑任务或打开私密资料正文。没有假分享或公开链接。
- 导入 `.md`、`.txt`、`.docx` 到可编辑普通文档，不自动生成 Task。`.doc` 需先另存为 `.docx`。Word 保留语义内容，不承诺精确排版；图片、复杂对象等有转换说明。无需安装 Microsoft Word。
- 文档可导出 Markdown，总记录可导出 CSV；设置提供完整 SQLite 备份、包含原始附件的 JSON 导出及对应恢复。自动备份默认启用；首版备份不加应用内密码。

安装包未代码签名。保留系统正常安全检查，不需要关闭安全保护。版本覆盖升级保留 userData；卸载不删除服务端数据。

## 开发启动

Node.js 24 LTS、pnpm 10.33.0 是开发工具，终端用户无需安装。

```powershell
corepack enable
pnpm install --frozen-lockfile
pnpm exec install-electron
pnpm dev:desktop
```

此命令生成数据库客户端并启动桌面本地模式，不启动 API/PG，不需要先配置云端账号或 `.env`。数据库客户端生成不连接 PostgreSQL。

云端共享单独调试时，复制 `.env.example`、设置服务端密钥/SMTP，准备 PostgreSQL 17 后执行：

```powershell
pnpm db:generate:api
pnpm db:migrate
pnpm dev:api
```

没有 Docker 的开发机可用 `pnpm dev:db` 准备开发/测试 PG；仅用于云端及既有领域集成测试，不是桌面启动要求。旧 PG 开发数据不导入本地空间。新云端默认仅开放账号、授权、共享投影和讨论；兼容旧密码/私人 API 的开关只用于显式旧测试，不在发布环境启用。

本地桌面回归不启动 API。`pnpm test:integration` 单独使用 `_test` 数据库；本地和云端验证范围见 [本地优先存储](docs/LOCAL_FIRST_STORAGE.md)。

## 检查与发行

```bash
pnpm typecheck
pnpm lint
pnpm test
# 集成测试使用独立 *_test PostgreSQL 数据库；测试前先对该数据库执行迁移
pnpm test:integration
pnpm build:api
pnpm build:desktop
pnpm test:desktop-e2e
# Windows x64 构建机
pnpm dist:win
```

桌面 E2E 使用真实 Electron、隔离 userData 和本地 SQLite，不启动 API/PG；系统文件选择器返回受控样本文件，转换和存储工作进程运行真实代码。云端权限、验证码及共享故障恢复另有独立集成测试。

输出目录：API `dist/api`，桌面 `apps/desktop/out`，安装包、源码压缩包和校验值 `release`。`pnpm dist:win` 生成完整 NSIS 包，包含运行时、界面和导入 Worker，以及不含凭据/依赖/运行数据的 `A-1.0.0-source.zip`。开发服务器关闭后仍可完整使用本地数据；只有共享和云端讨论需要 API 服务。

当前存储架构与云端共享边界见 [LOCAL_FIRST_STORAGE](docs/LOCAL_FIRST_STORAGE.md)；项目决策见 [ADR-001](docs/ADR-001.md)、[ADR-002](docs/ADR-002.md)，首版实施范围见 [LOCAL_FIRST_IMPLEMENTATION_PLAN](docs/LOCAL_FIRST_IMPLEMENTATION_PLAN.md)。

## 范围

首版已有完整本地 SQLite、原始图片存储、完整导出、自动备份和恢复。首版不包含实时多人编辑、多端冲突自动合并、外部日历同步、Word 精确版式还原或自动更新服务器。他人的共享记录和云端讨论仍需联网；私人记录离线可读写，失败不会标为已保存。

项目使用 MIT 许可；本次原始 PRD 与 HTML 参考文件保留。
