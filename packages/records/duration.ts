/**
 * 用时的唯一解析与格式化入口。
 *
 * 背景：分段用时曾经允许「纯文字」保存，界面因此出现 `0 分钟 · 有未解析用时` 这种
 * 自相矛盾的状态。现在时长只接受可计算的口径，无法识别就当场提示，不再入库。
 * 表格单元格、详情面板、服务端校验都调用这里，避免三处各写一套正则。
 */
export interface ParsedDuration { seconds: number | null; error: string | null }

const NUM = String.raw`\d+(?:\.\d+)?`;
const HOUR = String.raw`(?:h|hr|hrs|hour|hours|小时|时)`;
const MINUTE = String.raw`(?:m|min|mins|minute|minutes|分钟|分)`;
const hoursMinutes = new RegExp(`^(${NUM})\\s*${HOUR}(?:\\s*(${NUM})\\s*${MINUTE}?)?$`, 'i');
const minutesOnly = new RegExp(`^(${NUM})\\s*${MINUTE}?$`, 'i');
const clock = new RegExp(`^(\\d+)\\s*:\\s*(\\d{1,2})$`);

/** 接受 `15`、`15 分钟`、`15min`、`1.5h`、`1h30`、`1 小时 30 分`、`1:30`；其余一律视为无法识别。 */
export function parseDurationInput(raw: string): ParsedDuration {
  const text = String(raw ?? '').normalize('NFKC').trim();
  if (!text) return { seconds: null, error: null };
  if (/^-/.test(text)) return { seconds: null, error: '用时不能为负数' };

  const asClock = clock.exec(text);
  if (asClock) {
    const minutes = Number(asClock[2]);
    if (minutes > 59) return { seconds: null, error: '冒号后的分钟应在 0–59 之间' };
    return { seconds: (Number(asClock[1]) * 60 + minutes) * 60, error: null };
  }

  const asHours = hoursMinutes.exec(text);
  if (asHours) {
    const hours = Number(asHours[1]);
    const minutes = asHours[2] === undefined ? 0 : Number(asHours[2]);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return { seconds: null, error: '请填写有效的用时' };
    return { seconds: roundSeconds((hours * 60 + minutes) * 60), error: null };
  }

  const asMinutes = minutesOnly.exec(text);
  if (asMinutes) {
    const minutes = Number(asMinutes[1]);
    if (!Number.isFinite(minutes)) return { seconds: null, error: '请填写有效的用时' };
    return { seconds: roundSeconds(minutes * 60), error: null };
  }

  return { seconds: null, error: '无法识别的用时，请填写如 15、15 分钟、1 小时 30 分' };
}

const roundSeconds = (seconds: number) => Math.round(seconds * 10) / 10;

/** 人读口径：`45 分钟`、`2 小时 15 分`、`30 秒`。 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, Math.round(seconds));
  if (total === 0) return '0 分钟';
  if (total < 60) return `${total} 秒`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

/** 编辑框里的分钟数值：整分钟不带小数，其余最多两位。 */
export function minutesText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
  const minutes = Math.round((seconds / 60) * 100) / 100;
  return String(minutes);
}
