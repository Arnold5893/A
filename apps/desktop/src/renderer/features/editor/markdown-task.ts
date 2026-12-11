import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

const TASK_INPUT = /^\[([ xX])\]\s$/;

/** `- [ ] ` / `- [x] ` 在 Tiptap 里会先变成无序列表，再匹配不到复选框规则；这里把纯 `[ ] ` 的列表项原地换成复选框项。 */
export function markdownTaskTransaction(state: EditorState): Transaction | null {
  if (!state.selection.empty) return null;
  const $from = state.selection.$from;
  if ($from.parent.type.name !== 'paragraph') return null;
  const match = TASK_INPUT.exec($from.parent.textContent);
  if (!match) return null;
  const itemDepth = $from.depth - 1;
  const listDepth = itemDepth - 1;
  if (listDepth < 0) return null;
  const item = $from.node(itemDepth);
  const list = $from.node(listDepth);
  if (item.type.name !== 'listItem' || list.type.name !== 'bulletList' || item.childCount !== 1) return null;
  const taskItem = state.schema.nodes.taskItem;
  const taskList = state.schema.nodes.taskList;
  if (!taskItem || !taskList) return null;

  const index = $from.index(listDepth);
  const before: PMNode[] = [];
  const after: PMNode[] = [];
  list.forEach((child, _offset, childIndex) => {
    if (childIndex < index) before.push(child);
    else if (childIndex > index) after.push(child);
  });

  const replacement: PMNode[] = [];
  if (before.length) replacement.push(list.type.create(list.attrs, before, list.marks));
  replacement.push(taskList.create(null, taskItem.create({ checked: match[1].toLowerCase() === 'x' }, state.schema.nodes.paragraph.create())));
  if (after.length) replacement.push(list.type.create(list.attrs, after, list.marks));

  const listPos = $from.before(listDepth);
  const tr = state.tr.replaceWith(listPos, listPos + list.nodeSize, replacement);
  const offset = before.length ? before.reduce((size, child) => size + child.nodeSize, 2) : 0;
  tr.setSelection(TextSelection.create(tr.doc, listPos + offset + 3));
  return tr;
}
