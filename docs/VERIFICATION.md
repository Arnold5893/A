# A 首版验证记录

## 2026-11-29：每日计划空组首行间距

- `node scripts/check-plan-first-line.mjs` 在真实 Electron 中先复现：普通文档正文距离标题 20px，每日模板 79px。空参与记录组最小高度 45px 和下边距造成 59px 额外留白。
- 空待办组不再占据正文高度，表格模式及含事项的组继续正常展示。数据、连接设置与模板结构保留；紧邻空组的空正文右键仍能新建事项、删除待办组。
- 修复后两者均为 20px；已验证右键新建后真实待办展开、标题回车进入正文、输入和保存。类型检查、ESLint 与桌面构建通过。

## 2026-11-29：文件名前缀、原位重命名与新建切换

- 已直接更新原 PRD：文件夹默认前缀提供无、日期、自定义、日期＋自定义；仅每日计划初始为日期，其他文件夹为无。旧日期后文本设置与字段已移除，既有文档名称保留。
- `node scripts/check-folder-prefix.mjs`：真实 Electron 菜单操作、自定义文字保存、默认模式、移除旧复选框/按钮/新建加号、文件和文件夹原位重命名、Enter/失焦保存、Esc 取消、重启持久保存均通过。截图 `screenshots/folder-prefix-menu.png`。
- `node scripts/check-create-transition.mjs`：修复前在正文请求延迟 450ms 时记录到 folder → loading → document，修复后 folder → document；没有中间加载/空白页。
- `node scripts/check-tree-trash.mjs`：跨文件夹拖动、原位重命名、面包屑、删除与恢复通过。
- 类型检查、ESLint、单元测试 8 项、真实 PostgreSQL API 集成 13 项、API/桌面构建通过。开发库与独立测试库均已应用前缀迁移。
- `pnpm exec playwright test editor.spec.ts workspace.spec.ts`：2 项真实桌面回归通过，覆盖新建文档、中文文本输入、分栏保存重载、日历/总记录以及双账号评论和撤销权限。
- 本轮未重新打包安装程序；中文文本自动输入不等同于 Windows 原生输入法候选窗口手工验收。下列首版记录是历史结果，不代表本轮重跑全部旧验收。

2026-11-28，Windows 11 x64。应用名称已统一为 A；原始 PRD/HTML 不修改。

## 已执行

| 检查 | 结果 |
| --- | --- |
| 干净依赖目录 frozen install | `.local/clean-install` 通过；846 个依赖从本机已缓存 npm 内容安装，无既有 node_modules。该项使用 ignore-scripts，Electron 安装单独执行并成功。 |
| TypeScript strict | `pnpm typecheck` 通过 |
| ESLint | `pnpm lint` 通过 |
| 单元测试 | 8 项通过：日期/空值/进度、MD/TXT/DOCX 转换、危险内容与引用注入边界 |
| PostgreSQL/Bearer 集成 | 10 项通过：10 并发 ensure、唯一习惯、引用事务、版本冲突、OR/去重、分段聚合、共享 DTO/ACL、评论幂等/回复/撤销、suppression、复制去身份、导入并发回执、普通列表转换、祖先回收恢复 |
| API 构建 | `pnpm build:api` 通过 |
| 编译后 API 实际启动 | Node 24 直接运行 dist/api/apps/api/src/server.js，health/ready 均返回 200；Prisma generator 显式使用 js 导入扩展名 |
| 桌面构建 | `pnpm build:desktop` 通过；main/preload/renderer/独立 Worker 均输出 |
| NSIS 安装包 | Windows x64 完整包构建成功；未代码签名；校验值在 release/SHA256SUMS.txt |
| 真实安装版 E2E | 3 项通过，分别覆盖空白文档/中文文本/分栏/拖动保存重载，大样本分页，注册→今天→日历→总记录→双账号评论→撤销共享→三格式 Worker 导入→重启持久登录与文档重载 |
| 安装资源核对 | 安装后 app.asar SHA-256 与发行资源一致；asar 约 5.6 MiB，14 个路径，无 node_modules 和 Prisma，含独立 Worker。Electron 运行时另计。 |
| 生产迁移 | PostgreSQL 17 上执行 3 个 migration；开发库与独立 `_test` 数据库均通过 |
| 1366×768 / 1920×1080 | 实际 Electron 窗口截图见 screenshots/records-1366.png、editor-columns.png；不是浏览器 renderer 替代测试 |

安装、同版本覆盖与卸载结果另记 INSTALLATION.json；性能原始采样见 PERFORMANCE.json。测试样本属于独立测试账号与 `_test` 数据库，不清空开发者真实数据。

同版本覆盖安装退出码 0，2 个配置/加密会话文件哈希保持不变；卸载退出码 0，应用可执行文件删除、隔离 userData 保留。跨版本升级没有据此宣称通过。最后的缓存删除修复另用最终安装版 workspace.spec.ts 回归通过。

## PRD 验收对应

“实现”表示已有实际代码与入口；“自动覆盖”只表示列出的测试范围。没有逐项宣称所有人工组合已通过。

| ID | 实现及验证边界 |
| --- | --- |
| AC01–AC04 | 自由空白文档、文件夹模板、当天主计划、显式记录组；编辑器 E2E 与转换/ensure API 测试覆盖核心流程 |
| AC05–AC09 | 稳定 taskId、同名独立、共享事实源、直接 OR、无传递、复制去身份；API 集成覆盖 |
| AC10–AC14 | 每日习惯唯一实例、并发、停用/suppression、可选进度与分段；并发和 25+20 聚合等自动覆盖 |
| AC15–AC17 | Standard 月/周/日历、事项/未安排区、ResizeObserver、拖动回滚、date-only；主流程自动覆盖，半栏/拖动失败/命名时区的全部手工组合待补验 |
| AC18–AC19 | 行内新建、拖列、宽度、改名/隐藏/恢复、自定义字段、服务端安全转换与预览；UI 核心流程覆盖，全部字段/排序组合未穷举 |
| AC20–AC24 | 定向整表共享、朋友只读、资料只显示名称、纯文本评论/平铺回复、撤销实时 ACL；双账号 API 与真实安装版 E2E 覆盖 |
| AC25 | 基于统一 scope 的去重统计，日期范围、空日期、多标签及已生成习惯；实现，全部图表边界尚未穷举 |
| AC26–AC27 | 文档/任务版本、保存失败草稿、引用索引同事务、祖先回收恢复；版本/回收集成测试覆盖，所有人工冲突分支待补验 |
| AC28–AC29 | Windows 安装、本地资源、导出及服务端 Compose 配置；安装与本机 PostgreSQL 已测，Docker 全新部署与 pg_dump/pg_restore 实机恢复未测 |
| AC30–AC32 | + 插入、普通 /、分栏、真实窗口隔离、安全会话与重启、覆盖/卸载；自动化文本输入不代表 Windows 原生 IME 候选组合手测 |
| AC33–AC35 | 三格式转换、编码、普通文档与任务隔离；单位/集成/安装版 Worker E2E 覆盖基础样本 |
| AC36–AC40 | 转换说明、同名副本、独立逐文件状态、取消/重试、回执、限制、受控 fileRef；实际安装包三格式可用，所有损坏/加密/超时/取消竞态组合未穷举 |

## 尚未完成的环境/人工验证

- 本机无 Docker：未实际执行 Compose 全新镜像部署、TLS 反向代理与数据库备份恢复。配置、步骤已交付，不能算部署验收通过。
- 未在没有 Node/开发工具的全新 Windows 用户镜像上安装；本机安装包已包含 Electron 且排除开发依赖，并用安装后的可执行文件完成测试。
- 未完成 Windows 中文输入法候选窗口、拖动边缘、多显示器移除、跨版本升级等全部人工组合。代码签名未配置。
- 性能采样是本机一次受控样本，不是跨机器承诺；工作集包含共享内存，编辑时延包含自动化驱动开销。

API 与桌面源码均已交付，但以上边界意味着不能宣称 PRD 的 40 项全量人工验收全部通过。
