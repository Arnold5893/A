import { _electron as electron, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

const profile = resolve('.local/calendar-date-labels-' + randomUUID());
await mkdir(profile, { recursive: true });
await writeFile(resolve(profile, 'config.json'), JSON.stringify({ serverUrl: process.env.A_TEST_SERVER || 'http://localhost:3111' }));
const app = await electron.launch({ args: [resolve('apps/desktop')], env: { ...process.env, A_USER_DATA: profile } });
try {
  const page = await app.firstWindow();
  await expect(page.getByLabel('文档标题', { exact: true })).toBeVisible({ timeout: 30000 });
  const request = (operation, input) => page.evaluate(async ({ operation, input }) =>
    (await window.aDesktop.request(operation, input)).data, { operation, input });
  const date = await page.locator('.today-date-control .date-trigger').innerText();
  const { documentId } = await request('resolveToday', { date });
  const doc = await request('document', { id: documentId });
  await request('saveDocument', { id: documentId, content: { type: 'doc', content: [
    { type: 'calendarView', attrs: { nodeId: randomUUID(), viewKey: randomUUID() } },
    { type: 'paragraph' },
  ] }, schemaVersion: 1, expectedVersion: doc.version, clientMutationId: randomUUID() });

  await page.clock.install({ time: new Date('2026-12-01T04:00:00Z') });
  await page.getByRole('button', { name: '日历', exact: true }).first().click();
  const calendar = page.locator('.calendar-view');
  async function checkDate(view, iso, month, isToday = false) {
    const cell = view.locator(`[data-date="${iso}"]`).first();
    await expect(cell.locator('.calendar-month-label')).toHaveText(month);
    await expect(cell.locator('.calendar-date-value')).toHaveText('1');
    const geometry = await cell.evaluate((element) => {
      const label = element.querySelector('.calendar-month-label');
      const day = element.querySelector('.calendar-date-value');
      const box = element.getBoundingClientRect(), m = label.getBoundingClientRect(), d = day.getBoundingClientRect();
      return { box: box.toJSON(), month: m.toJSON(), day: d.toJSON(), background: getComputedStyle(day).backgroundColor,
        parentBackground: getComputedStyle(day.parentElement).backgroundColor,
        clipped: [label, day].some(e => e.scrollWidth > e.clientWidth + 1) };
    });
    if (geometry.clipped || geometry.month.x < geometry.box.x - 1 || geometry.day.right > geometry.box.right + 1)
      throw Error('Date label overflow: ' + JSON.stringify(geometry));
    if (geometry.month.right > geometry.day.x + 1 && geometry.month.bottom > geometry.day.y + 1)
      throw Error('Month overlaps day: ' + JSON.stringify(geometry));
    if (isToday && (geometry.background !== 'rgb(223, 97, 91)' || Math.abs(geometry.day.width - geometry.day.height) > 1))
      throw Error('Today number is not a red circle: ' + JSON.stringify(geometry));
    console.log('PASS', iso, month, isToday ? 'today circle' : 'month transition', JSON.stringify(geometry));
  }
  await checkDate(calendar, '2026-12-01', '12月', true);
  await calendar.getByRole('button', { name: '上一时段', exact: true }).click();
  await checkDate(calendar, '2026-11-01', '11月');
  await calendar.getByRole('button', { name: '下一时段', exact: true }).click();
  await calendar.getByRole('button', { name: '下一时段', exact: true }).click();
  await checkDate(calendar, '2027-01-01', '1月');
  await expect(calendar.locator('.calendar-toolbar h2')).toContainText('2027');
  await calendar.getByRole('button', { name: '上一时段', exact: true }).click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700));
  await checkDate(calendar, '2026-12-01', '12月', true);
  await checkDate(calendar, '2027-01-01', '1月');
  await page.screenshot({ path: resolve('.local/calendar-date-labels-narrow.png') });

  // Reload the real Today document containing the same shared calendar component.
  await page.reload();
  const embedded = page.locator('.calendar-view.embedded');
  await expect(embedded).toBeVisible({ timeout: 30000 });
  await checkDate(embedded, '2026-12-01', '12月', true);
  await embedded.getByRole('button', { name: '下一时段', exact: true }).click();
  await checkDate(embedded, '2027-01-01', '1月');
  await page.screenshot({ path: resolve('.local/calendar-date-labels-embedded.png') });
  await page.clock.setSystemTime(new Date('2027-01-01T04:00:00Z'));
  await page.getByRole('button', { name: '日历', exact: true }).first().click();
  await checkDate(calendar, '2027-01-01', '1月', true);
  console.log('PASS: Electron month start, year boundary, narrow window, embedded calendar');
} finally { await app.close(); }
