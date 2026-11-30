/**
 * 创建 CI / 本地漂移检查所需的 shadow 数据库。
 *
 * shadow 库只用于 `prisma migrate diff --from-migrations`，
 * 每次检查都会被 Prisma 清空重建，不要指向真实数据。
 */
import pg from 'pg';
import 'dotenv/config';

const shadowUrl = process.env.SHADOW_DATABASE_URL
  ?? 'postgresql://daylight:daylight_local@127.0.0.1:5432/daylight_shadow';

const url = new URL(shadowUrl);
const dbName = url.pathname.replace(/^\//, '');
if (!dbName) {
  console.error('[FATAL] SHADOW_DATABASE_URL 必须包含数据库名');
  process.exit(1);
}

// 连到 postgres 维护库来创建目标库
const adminUrl = new URL(shadowUrl);
adminUrl.pathname = '/postgres';

const client = new pg.Client({ connectionString: adminUrl.toString() });
await client.connect();
try {
  const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (existing.rowCount) {
    console.log(`shadow 数据库已存在：${dbName}`);
  } else {
    await client.query(`CREATE DATABASE "${dbName}"`);
    console.log(`shadow 数据库已创建：${dbName}`);
  }
} finally {
  await client.end();
}
