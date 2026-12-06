# 首版发布：官方资料核对

核对日期：2026-12-06。用途：支持首版发布准备评估，不代表已部署或完成验收。仅查阅官方主源，未读取 `.env`。

本地依据：根 `package.json` 使用 Electron 45.5.0、electron-builder ^26.0.12、Better Auth 1.7.28、Fastify ^5.6.2；`compose.yaml` 使用 PostgreSQL 17。以下 PostgreSQL、Fastify 链接分别固定到 17、5.6.x；Electron 与 Better Auth 为滚动文档，Better Auth 页面当前显示 1.7.29，具体实现仍需对照项目锁定版本验证。

## 桌面分发、签名与后续更新

- 官方将打包、签名、发布、更新区分为独立环节；生成安装包本身不等于已建立可信分发和更新渠道。[Electron 分发概览](https://www.electronjs.org/docs/latest/tutorial/distribution-overview)
- 面向普通用户分发应安排代码签名；未签名包可能需要额外的系统放行操作。macOS 直接分发还应安排签名与公证。[Electron 代码签名](https://www.electronjs.org/docs/latest/tutorial/code-signing)
- 更新方案与平台、安装格式有关：Electron 内置更新器支持 macOS、Windows；macOS 自动更新要求签名，Linux 没有内置更新支持。Windows 官方说明涉及 Squirrel.Windows/MSIX，不能据此假定 NSIS 安装包已经具有更新能力。[Electron autoUpdater](https://www.electronjs.org/docs/latest/api/auto-updater)
- 本项目 `apps/desktop/electron-builder.yml` 的 Windows 目标为 NSIS，且 `publish: null`。评估建议：首版先明确手工升级或自动升级的承诺。手工升级也应演练覆盖安装、用户数据保留、旧客户端与新 API 共存；若承诺自动更新，则另行验证适配打包工具的客户端、元数据、产物和失败恢复。上述为本项目的验收建议，非官方要求首版必须自动更新。

## PostgreSQL 备份与恢复

- 官方区分 SQL dump、文件系统备份、连续归档三种方式；数据卷持久化不能替代可恢复的备份策略。[PostgreSQL 17 备份恢复](https://www.postgresql.org/docs/17/backup.html)
- `pg_dump` 可在并发访问时生成一致备份，但仅覆盖单个数据库；角色等全局对象需考虑 `pg_dumpall`。自定义归档格式可配合 `pg_restore` 恢复，普通 SQL 则使用 `psql`。[pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)、[SQL dump 与恢复](https://www.postgresql.org/docs/17/backup-dump.html)
- 如业务要求恢复到备份后某一时间点，应评估基础备份加 WAL 连续归档的 PITR；它增加管理复杂度，不能只保留一次 dump 就承诺该能力。[连续归档与 PITR](https://www.postgresql.org/docs/17/continuous-archiving.html)
- 评估建议：首版写清可接受的数据损失时间与恢复时长、保留周期、隔离副本和负责人；在独立空库实际恢复，并检查账号登录、业务记录和迁移版本。备份任务成功、文件存在均不足以证明恢复可用。迁移回退应区分应用回退与数据恢复，避免恢复旧备份覆盖发布后的新写入。

## Better Auth 邮箱验证与找回密码

- 邮件投递需应用接入实际发送实现；验证邮件需要 `sendVerificationEmail`，自动注册发信需配置 `sendOnSignUp`。要求邮箱验证后登录还需配置 `emailAndPassword.requireEmailVerification`，并实现未验证提示和重发路径。[Better Auth Email](https://better-auth.com/docs/concepts/email)
- 找回密码需要 `sendResetPassword`、客户端 `requestPasswordReset`、可访问的重置页面和 `resetPassword` 完成闭环；无效或过期令牌需要错误页面。重置密码默认不撤销其他活跃会话，需按产品安全策略决定是否启用 `revokeSessionsOnPasswordReset`。[Email & Password](https://better-auth.com/docs/authentication/email-password)
- 评估建议：通过真实邮箱和公网 HTTPS 地址验收注册、验证、重发、找回和过期链接；尤其检查邮件在外部浏览器打开后如何回到桌面应用。启用验证前先验证投递可靠性，否则可能把用户挡在登录之外。不要把仅有接口或开发环境日志视为邮件功能完成。

## Fastify 生产反向代理

- Fastify 官方建议用反向代理处理 TLS 终止、HTTP 到 HTTPS 跳转、多域名等职责，避免将这些职责全部塞入应用。[Fastify 5.6 Recommendations](https://fastify.dev/docs/v5.6.x/Guides/Recommendations/)
- `trustProxy` 默认关闭；开启后会影响对 `X-Forwarded-*` 的信任以及请求 IP、host、protocol。应匹配实际可信代理 IP/CIDR 或校验函数，避免在可被直连的 API 上无条件信任客户端转发头。[Fastify 5.6 trustProxy](https://fastify.dev/docs/v5.6.x/Reference/Server/#trustproxy)
- 评估建议：限制 API 后端的直连入口，验收 HTTPS、证书续期、可信代理边界、真实客户端 IP、登录限流、Cookie 与回调链接。代理错误可能同时影响安全限流、认证回调和排障日志，应将这些链路一起验收。
