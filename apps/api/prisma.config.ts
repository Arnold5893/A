import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://daylight:daylight_local@localhost:5432/daylight',
    // 仅 CI / 本地漂移检查使用；不要指向真实数据。
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
