# 依赖与资料

运行要求：开发和 API 使用 Node.js 24 LTS、pnpm 10.33.0。安装后按 pnpm-lock.yaml 固定版本，CI 使用 frozen-lockfile。

| 组件 | 已锁版本或范围入口 | 许可 |
| --- | --- | --- |
| Electron | 45.5.0 | MIT，附 Chromium 等第三方许可 |
| electron-vite | 6.0.0 | MIT |
| electron-builder | lockfile | MIT |
| React / React DOM | 19，lockfile | MIT |
| Fastify | 5，lockfile | MIT |
| Prisma / PostgreSQL adapter | 7.10.1 | Apache-2.0 |
| PostgreSQL | 17 | PostgreSQL License |
| Better Auth | 1.7.28 | MIT |
| Tiptap 开源扩展 | 3.35.1 | MIT |
| FullCalendar Standard React | 7.1.5 | MIT |
| TanStack Query / Table | 5 / 8，lockfile | MIT |
| dnd-kit | core 6 / sortable 10 | MIT |
| Radix / Tailwind / Lucide | lockfile | MIT / MIT / ISC |
| unified / remark / GFM | lockfile | MIT |
| mammoth | lockfile | BSD-2-Clause |
| iconv-lite | lockfile | MIT |
| fflate / linkedom | lockfile | MIT / ISC |
| date-fns / date-fns-tz / Zod | lockfile | MIT |
| temporal-polyfill | 1.0.8 | ISC |

没有引入 Tiptap Pro、Cloud 或 FullCalendar Premium/Scheduler。原 Notion 产品代码未复用；界面以用户提供的 HTML 及 Notion 风格为设计参考，源码自行实现。项目 MIT 是维护者选定的发行许可，首次公开发布前可调整。

查验入口：[Electron 安全](https://www.electronjs.org/docs/latest/tutorial/security)、[electron-vite](https://electron-vite.org/guide/)、[Prisma 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)、[Better Auth Fastify](https://better-auth.com/docs/integrations/fastify)、[Bearer](https://better-auth.com/docs/plugins/bearer)、[FullCalendar 7 React](https://fullcalendar.io/docs/react)、[Mammoth](https://github.com/mwilliamson/mammoth.js)。

发布时保留 Electron 安装目录中的 LICENSE、LICENSES.chromium.html，以及 release/THIRD_PARTY_LICENSES.txt。全部传递依赖的名称、版本、许可通过 scripts/licenses.mjs 从 pnpm-lockfile 安装树生成。
