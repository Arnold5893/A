import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { expect, it } from 'vitest';

it('旧数据迁移保留全部文档、事项和删除标记，并将每日定位改为用户加日期', async () => {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://daylight:daylight_local@localhost:5432/daylight_test';
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('迁移验证只允许 *_test 数据库');
  const client = new Client({ connectionString: url });
  const schema = `remove_templates_test_${randomUUID().replaceAll('-', '')}`;
  const directory = resolve('apps/api/prisma/migrations');
  const migration = '202612010002_remove_templates';
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    for (const name of (await readdir(directory)).filter(name => name < migration).sort()) {
      if (name === 'migration_lock.toml') continue;
      await client.query(await readFile(resolve(directory, name, 'migration.sql'), 'utf8'));
    }
    await client.query(`
      INSERT INTO "Template" (id, "ownerId", name, blueprint)
      VALUES ('first', 'owner', '旧定义一', '{}'), ('selected', 'owner', '旧定义二', '{}');
      INSERT INTO "ViewPreference" ("ownerId", "contextKey", settings) VALUES
        ('owner', 'daily-default-template', '{"templateId":"selected"}'),
        ('owner', 'daily-deleted:selected:2088-01-03', '{"deleted":true}');
      INSERT INTO "Node" (id, "ownerId", kind, title, "updatedAt", "deletedAt") VALUES
        ('a', 'owner', 'document', '保留甲', NOW(), NULL),
        ('b', 'owner', 'document', '保留乙', NOW(), NULL),
        ('c', 'owner', 'document', '保留丙', NOW(), NULL),
        ('d', 'owner', 'document', '已删除计划', NOW(), NOW());
      INSERT INTO "Document" ("nodeId", content, "templateOriginId")
        SELECT id, jsonb_build_object('type', 'doc', 'text', title), 'selected' FROM "Node";
      INSERT INTO "Task" (id, "ownerId", title, "updatedAt") VALUES ('task', 'owner', '保留事项', NOW());
      INSERT INTO "TimeEntry" (id, "ownerId", "taskId", "durationSeconds", "updatedAt")
        VALUES ('entry', 'owner', 'task', 120, NOW());
      INSERT INTO "DailyPlanIndex" ("ownerId", "folderId", "templateId", "recordDate", "documentId") VALUES
        ('owner', 'folder', 'first', '2088-01-01', 'a'),
        ('owner', 'folder', 'selected', '2088-01-01', 'b'),
        ('owner', 'folder', 'first', '2088-01-02', 'c'),
        ('owner', 'folder', 'selected', '2088-01-02', 'd');
    `);
    const before = (await client.query('SELECT "nodeId", content FROM "Document" ORDER BY "nodeId"')).rows;
    await client.query(await readFile(resolve(directory, migration, 'migration.sql'), 'utf8'));
    expect((await client.query('SELECT "nodeId", content FROM "Document" ORDER BY "nodeId"')).rows).toEqual(before);
    expect((await client.query('SELECT "documentId" FROM "DailyPlanIndex" ORDER BY "recordDate"')).rows).toEqual([{ documentId: 'b' }, { documentId: 'd' }]);
    expect((await client.query('SELECT "contextKey" FROM "ViewPreference"')).rows).toEqual([{ contextKey: 'daily-deleted:2088-01-03' }]);
    expect((await client.query('SELECT title FROM "Task"')).rows).toEqual([{ title: '保留事项' }]);
    expect((await client.query('SELECT "durationSeconds" FROM "TimeEntry"')).rows).toEqual([{ durationSeconds: 120 }]);
    expect((await client.query('SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_name=$2', [schema, 'Template'])).rows).toEqual([]);
    expect((await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND column_name ILIKE '%template%'", [schema])).rows).toEqual([]);
    await expect(client.query('INSERT INTO "DailyPlanIndex" ("ownerId", "folderId", "recordDate", "documentId") VALUES ($1,$2,$3,$4)', ['owner', 'folder', '2088-01-01', 'a'])).rejects.toMatchObject({ code: '23505' });
  } finally {
    await client.query('ROLLBACK');
    await client.query('SET search_path TO public');
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
}, 30000);
