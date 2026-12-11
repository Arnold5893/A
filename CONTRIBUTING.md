# 贡献指南

开发环境及命令见 README。保持 TypeScript strict，业务写入在 API 服务，renderer 通过 preload 白名单请求；不能把 Prisma、数据库口令或认证令牌传入 renderer。

目录：`apps/desktop/src/main` 系统边界、传输和转换 Worker；`preload` 类型化接口；`renderer` React、Tiptap 和视图。`apps/api/src/routes` 解析与鉴权，`services` 事务规则，`db` Prisma 与事务连接。`packages/contracts` DTO/Zod，`packages/date` date-only 与时区。

新增内容块：先定义可序列化 Tiptap schema 与 attrs，再实现 NodeView，更新服务端内容白名单、模板复制、导入与导出。不能把 Task 标题、完成等另存到编辑器 JSON。业务事项必须通过事务服务插入引用并更新索引。

新增自定义字段：扩展契约与 API 类型验证，再添加单元格渲染和共享 DTO 转换。核心字段只允许展示层改名/隐藏/排序，不可转换含义或删除。

修改 schema 后运行 `pnpm db:generate`，生成并提交新的 Prisma migration；不要修改已部署迁移。CHECK 与索引也写入迁移。生产迁移独立执行。运行集成测试时必须连接独立 `_test` 数据库，不能清空真实数据。测试通过唯一用户标识隔离，不运行 truncate/drop。

提交前运行 typecheck、lint、unit、integration 与相关桌面 E2E。界面变化检查 1366×768 与 1920×1080；输入法、安装包升级和卸载记录真实执行证据。不要以截图替代行为测试。

依赖补丁锁进 pnpm-lock.yaml；更新说明同步到 .local/notes/project-archive/DEPENDENCIES.md。禁止引入未获授权的商业扩展或原产品闭源代码。Windows 图标可运行 `powershell -NoProfile -File scripts/create-icon.ps1` 从项目内图形重新生成。
