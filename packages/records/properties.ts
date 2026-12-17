/**
 * 属性注册表。
 *
 * 计划的属性分两类：
 * - 固定属性：`title`（事项）与 `recordDate`（日期）。它们是记录的存在前提，
 *   删掉就没有可排序、可筛选的锚点，因此不可删除、不可隐藏。
 * - 可管理属性：完成、计划、实际用时、标签、关联资料、反思，以及用户自建属性。
 *   它们与自建属性一样可以改名、调顺序、删除与恢复，只是值存放在 Task 的固定列里。
 *
 * 表格列、排序属性、详情页字段都从这里取，避免同一批属性在四处各写一遍。
 */
export type PropertyKind = 'text' | 'number' | 'date' | 'duration' | 'checkbox' | 'select' | 'multi' | 'tags' | 'url' | 'relation';

export interface CoreProperty { id: string; label: string; width: number; kind: PropertyKind; fixed: boolean }

export const coreProperties = [
  { id: 'recordDate', label: '日期', width: 140, kind: 'date', fixed: true },
  { id: 'title', label: '计划 / 事项', width: 270, kind: 'text', fixed: true },
  { id: 'completed', label: '完成', width: 80, kind: 'checkbox', fixed: false },
  { id: 'estimatedMinutes', label: '计划时长', width: 125, kind: 'duration', fixed: false },
  { id: 'actualSeconds', label: '实际用时', width: 125, kind: 'duration', fixed: false },
  { id: 'tags', label: '标签', width: 140, kind: 'tags', fixed: false },
  { id: 'reflection', label: '反思', width: 240, kind: 'text', fixed: false },
  { id: 'linkedDocumentLabel', label: '关联资料', width: 170, kind: 'relation', fixed: false }
] as const satisfies readonly CoreProperty[];

export type PropertyId = (typeof coreProperties)[number]['id'];

export const fixedPropertyIds: readonly string[] = coreProperties.filter(property => property.fixed).map(property => property.id);

export function coreProperty(id: string): CoreProperty | undefined {
  return coreProperties.find(property => property.id === id);
}

export function isFixedProperty(id: string): boolean {
  return fixedPropertyIds.includes(id);
}

/** 默认顺序：表格与详情页共用的初始布局。 */
export const defaultPropertyOrder: readonly string[] = coreProperties.map(property => property.id);

/** 把用户保存的顺序与当前可用属性对齐：缺失的补在后面，被删掉的自然不出现。 */
export function resolvePropertyOrder(order: readonly string[] | undefined, available: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of [...(order ?? []), ...available]) {
    if (!available.includes(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}
