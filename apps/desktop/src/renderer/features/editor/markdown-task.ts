import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

// `- [ ] ` 在列表里只会剩下 `[ ] `；已经处在复选框项里时，`- [x] ` 会整段留在正文里。
const TASK_INPUT = /^(?:-\s)?\[([ xX])\]\s$/;

/** `- [ ] ` / `- [x] ` 在 Tiptap 里会先变成无序列表，再匹配不到复选框规则；这里把纯 `[ ] ` 的列表项原地换成复选框项。 */
export function markdownTaskTransaction(state: EditorState): Transaction | null {
  if (!state.selection.empty) return null;
  const $from = state.selection.$from;
  if ($from.parent.type.name !== 'paragraph') return null;
  const match = TASK_INPUT.exec($from.parent.textContent);
  if (!match) return null;
  const checked = match[1].toLowerCase() === 'x';
  const itemDepth = $from.depth - 1;
  if (itemDepth < 1) return null;
  const item = $from.node(itemDepth);
  // 已经在复选框项里：抹掉符号，只按 `[x]` / `[ ]` 改勾选状态。
  if (item.type.name === 'taskItem') {
    const tr = state.tr.delete($from.start(), $from.end());
    tr.setNodeMarkup($from.before(itemDepth), undefined, { ...item.attrs, checked });
    return tr;
  }
  const listDepth = itemDepth - 1;
  if (listDepth < 0) return null;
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
  replacement.push(taskList.create(null, taskItem.create({ checked }, state.schema.nodes.paragraph.create())));
  if (after.length) replacement.push(list.type.create(list.attrs, after, list.marks));

  const listPos = $from.before(listDepth);
  const tr = state.tr.replaceWith(listPos, listPos + list.nodeSize, replacement);
  const offset = before.length ? before.reduce((size, child) => size + child.nodeSize, 2) : 0;
  tr.setSelection(TextSelection.create(tr.doc, listPos + offset + 3));
  return tr;
}
