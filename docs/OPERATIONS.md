# API 部署与备份

## 配置

复制 `.env.example` 到 `.env`。设置独立强 `DB_PASSWORD` 和至少 32 位随机 `BETTER_AUTH_SECRET`。`BETTER_AUTH_URL`、`API_PUBLIC_URL` 均为外部 HTTPS API 根地址；不要附 `/api`。`DATABASE_URL` 仅供主机执行迁移/开发，Compose API 使用内部 `db` 地址。口令有保留字符时按 PostgreSQL URL 规则编码；不要提交 `.env`。

```bash
docker compose up -d db
docker compose build api
# 服务端生产迁移独立执行，不放入客户端、请求或容器 CMD
docker compose run --rm api node node_modules/prisma/build/index.js migrate deploy --config apps/api/prisma.config.ts
docker compose up -d api
```

API 绑定容器 3001，主机只暴露 `127.0.0.1:3001`；数据库只暴露主机回环地址。使用 Caddy/Nginx 等在公网域名终止 TLS，并转发到 127.0.0.1:3001。示例 Caddy：

```caddyfile
api.example.com {
  reverse_proxy 127.0.0.1:3001
}
```

桌面填 `https://api.example.com`。不把开发的任意 Origin 放行策略带到生产。`/api/health` 检查进程；`/api/ready` 只返回数据库就绪状态，不暴露配置。

Dockerfile 多阶段构建并以 node 用户运行。服务没有页面服务器或桌面 GUI。数据库使用持久卷 `pgdata`。不要在备份前使用 `docker compose down -v`。

## 备份与恢复

在服务端执行逻辑备份，结果含私人资料和认证哈希，按敏感备份保护。示例使用文件路径避免 Windows PowerShell 对二进制重定向的编码问题：

```bash
docker compose exec db pg_dump -U daylight -d daylight -Fc -f /tmp/a-backup.dump
docker compose cp db:/tmp/a-backup.dump ./a-backup.dump
```

恢复到新部署的空数据库，先停止 API 写入，然后：

```bash
docker compose cp ./a-backup.dump db:/tmp/a-backup.dump
docker compose exec db pg_restore -U daylight -d daylight --no-owner /tmp/a-backup.dump
docker compose up -d api
```

完整恢复到空库时先恢复再执行待升级迁移，避免在已有表重复恢复。应定期在隔离实例演练恢复和双账号权限；单纯生成 dump 不代表恢复验收。

桌面 JSON 导出是可读数据副本，没有密码和 session，不是 PostgreSQL 完整恢复包，首版没有从 JSON 一键还原账号功能。

## 客户端配置与升级

Windows 默认 `%APPDATA%/A` 存放配置、加密会话、按服务地址和用户隔离的文档草稿以及窗口位置。系统加密不可用只保留内存会话。备份本机草稿时关闭客户端后复制 userData；会话密文与系统账号有关，不承诺可跨机器解密。

关闭窗口即退出，不默认托盘驻留、开机启动或后台定时任务。手动下载新版本覆盖安装；不更改 userData 或服务端数据。更换服务器先退出当前账号，草稿分区不会串到新服务器。

未签名包保留系统安全提示，不指导关闭系统保护。卸载只删除应用文件，默认保留 userData；服务端数据库由部署者管理。
