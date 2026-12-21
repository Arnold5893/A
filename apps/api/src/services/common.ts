import type { Tx } from '../db/index.js';
import type { EditorNode, Json } from '../../../../packages/contracts/index.js';
import { isImageSource, isImageWidth } from '../../../../packages/contracts/images.js';
import { normalizeCalloutAttrs } from '../../../../packages/editor/callout.js';
export class AppError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
export function fail(code: string, message: string, status = 400): never { throw new AppError(status, code, message); }
export async function ownedNode(tx: Tx, ownerId: string, id: string, allowDeleted = false) {
  const node = await tx.node.findFirst({ where: { id, ownerId } });
  if (!node) fail('NOT_FOUND', '内容不存在或无权访问', 404);
  if (!allowDeleted && !(await activeNodeIds(tx, ownerId)).has(id)) fail('IN_TRASH', '内容已移入回收站', 404);
  return node;
}
export async function activeNodeIds(tx: Tx, ownerId: string) {
  const nodes = await tx.node.findMany({ where: { ownerId }, select: { id: true, parentId: true, deletedAt: true } });
  const byId = new Map(nodes.map(n => [n.id, n]));
  const active = new Set<string>();
  for (const node of nodes) {
    let current: typeof node | undefined = node; const seen = new Set<string>(); let ok = true;
    while (current) { if (current.deletedAt || seen.has(current.id)) { ok = false; break; } seen.add(current.id); current = current.parentId ? byId.get(current.parentId) : undefined; }
    if (ok) active.add(node.id);
  }
  return active;
}
export const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Exclude<Json, null>;
export const emptyContent = (): EditorNode => ({ type: 'doc', content: [{ type: 'paragraph' }] });
export function walk(node: EditorNode, fn: (n: EditorNode, group?: EditorNode) => void, group?: EditorNode) {
  const g = node.type === 'recordGroup' ? node : group; fn(node, g); node.content?.forEach(n => walk(n, fn, g));
}
const allowed = new Set(['doc','paragraph','text','heading','bulletList','orderedList','listItem','taskList','taskItem','blockquote','codeBlock','horizontalRule','hardBreak','callout','image','table','tableRow','tableCell','tableHeader','recordGroup','taskReference','columns','column','calendarView','recordView','childDocument','documentCollection','habitDefinitionReference']);
export function validateContent(value: unknown, imported = false): EditorNode {
  if (Buffer.byteLength(JSON.stringify(value)) > 12 * 1024 * 1024) fail('TOO_LARGE', '文档内容超过限制', 413);
  let count = 0;
  function check(v: unknown, depth: number): EditorNode {
    if (!v || typeof v !== 'object' || depth > 40 || ++count > 50000) fail('BAD_CONTENT', '文档结构不合法');
    const n = v as EditorNode;
    if (!allowed.has(n.type) || (imported && ['recordGroup','taskReference','calendarView','recordView','childDocument','documentCollection','habitDefinitionReference'].includes(n.type))) fail('BAD_NODE', '不允许的内容节点');
    if (n.text !== undefined && typeof n.text !== 'string') fail('BAD_CONTENT', '文字不合法');
    const attrs = { ...n.attrs };
    if(n.type==='callout'){
      for(const key of Object.keys(attrs))delete attrs[key];
      const normalized=normalizeCalloutAttrs(n.attrs);
      attrs.type=normalized.type;
      if(normalized.title)attrs.title=normalized.title.slice(0,1000);
      if(normalized.fold)attrs.fold=normalized.fold;
    }
    if (n.type === 'image') {
      if (!isImageSource(attrs.src) || n.content?.length || n.text !== undefined) fail('BAD_IMAGE', '图片格式或大小不合法');
      if (attrs.width != null && !isImageWidth(attrs.width)) fail('BAD_IMAGE', '图片宽度不合法');
      return { type: 'image', attrs: { src: attrs.src, alt: typeof attrs.alt === 'string' ? attrs.alt.slice(0, 1000) : '', title: typeof attrs.title === 'string' ? attrs.title.slice(0, 1000) : null, ...(isImageWidth(attrs.width) ? {width:attrs.width} : {}) } };
    }
    if (n.type === 'heading' && ![1,2,3,4,5,6].includes(Number(attrs.level))) attrs.level = 2;
    if (n.type === 'column' && ![4,6,12].includes(Number(attrs.width))) fail('BAD_COLUMNS', '分栏宽度不合法');
    const content = n.content?.map(c => check(c, depth + 1));
    if (n.type === 'columns' && content?.reduce((sum, c) => sum + Number(c.attrs?.width ?? 12), 0) !== 12) fail('BAD_COLUMNS', '分栏宽度之和应为 12');
    const marks = n.marks?.filter(m => ['bold','italic','code','strike','link','underline','highlight'].includes(m.type)).map(m => m.type === 'link' ? { type: 'link', attrs: { href: /^(https?:|mailto:)/i.test(String(m.attrs?.href)) ? String(m.attrs?.href) : '' } } : { type: m.type });
    return { type: n.type, ...(n.text !== undefined ? { text: n.text } : {}), ...(Object.keys(attrs).length ? { attrs } : {}), ...(marks?.length ? { marks } : {}), ...(content ? { content } : {}) };
  }
  const result = check(value, 0); if (result.type !== 'doc') fail('BAD_CONTENT', '根节点必须为文档'); return result;
}
