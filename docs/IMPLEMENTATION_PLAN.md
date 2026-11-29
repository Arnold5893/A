# A 实施映射

基线：根目录《A_执行PRD_v1_桌面版》，习惯只提供维护入口，不设习惯文件夹。原 HTML 仅参考黑白灰、细边框、画廊及悬停控件。

| 阶段 | 落地文件 | 数据与验证 |
| --- | --- | --- |
| M0 工程与安全 | package.json、apps/desktop/src/main、preload、apps/api/src/auth、prisma | Electron 隔离、本地资源、Better Auth Bearer、PostgreSQL 事务、构建 |
| M1 文档 | renderer/features/editor、services/documents.ts | Node 树、Document Tiptap JSON、Template blueprint、乐观版本、回收恢复 |
| M2 事项 | services/tasks.ts、editor/extensions.tsx、TaskDetail | Task 唯一事实源、DocumentTask 索引、TimeEntry 求和、标签、自定义字段 |
| M3 习惯与连接 | services/daily.ts、scope.ts | DailyPlanIndex、HabitOccurrence 唯一键与 suppression；直接 OR 成员，无传递 |
| M4 视图与导入 | Calendar、Records、main/imports | FullCalendar、TanStack Table、日期浮层、转换 Worker、ImportReceipt 幂等 |
| M5 分享与统计 | services/sharing.ts、analytics.ts、routes | ShareGrant 实时 ACL、纯文本评论与回复、共享 DTO 不含私密正文 |
| M6 发行 | electron-builder.yml、compose.yaml、Dockerfile、tests、docs | NSIS 安装包、SHA256、双账号集成测试、安装/升级/卸载待实机验证 |

执行状态与未验证项以 docs/VERIFICATION.md 为准，不以计划表代表通过。
