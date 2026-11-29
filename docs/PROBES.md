# 集成探针记录

日期：2026-11-28；机器、系统与性能采样见 PERFORMANCE.json。

| 探针 | 实际结果与证据 |
| --- | --- |
| Tiptap、中文文本、Task NodeView、JSON | editor.spec.ts 输入中文及 `/`，workspace.spec.ts 新建和勾选真实 Task。API 测试确认 JSON 只有 taskId，无标题/状态副本。Windows 原生输入法候选组合仍需人工验证；自动化输入不等于手工 IME 验收。 |
| 分栏、拖动、保存重载 | editor.spec.ts 插入二栏，填写左右栏，执行块排列拖动，保存并重载，文字和二栏结构保留；截图 editor-columns.png。 |
| FullCalendar 7 | workspace.spec.ts 从计划切到月/日历，事项可见；容器使用 ResizeObserver 驱动高度。截图 calendar.png。拖动回滚、半栏及多时区边界的全部手工组合尚未覆盖。 |
| 主进程 + Bearer + Fastify + Prisma | 两套真实 Electron userData 注册、读取、分享、评论和撤销；API 测试有 10 并发 ensure、事务、版本冲突、ACL、导入回执。安装后的 A.exe 重启恢复持久登录。 |
| 三种导入与 Worker | 实际安装版选取 MD/TXT/DOCX 样本，Worker 本机转换，服务端保存，重开为可编辑文档；不是网页 mock。文件选择器在测试中提供受控路径，不改变转换/持久化代码。 |
| 本地资源与隔离 | app.asar 中只有打包资源，无 node_modules/Prisma；含独立导入 Worker。测试 renderer 没有 require，认证令牌不在 localStorage。 |
| 安装与资源 | Windows x64 NSIS 安装成功，安装后 app.asar SHA-256 与发行目录一致，真实安装版执行 E2E。安装包未签名。 |

自动测试代码位于 tests/unit、tests/integration、tests/desktop-e2e。没有把浏览器页面测试替代真实 Electron 测试。
