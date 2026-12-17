import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

// `- [ ] ` 在列表里只会剩下 `[ ] `；已经处在复选框项里时，`- [x] ` 会整段留在正文里。
const TASK_INPUT = /^(?:-\s)?\[([ xX])\]\s$/;

/** `- [ ] ` / `- [x] ` 在 Tiptap 里会先变成无序列表，再匹配不到复选框规则；这里把纯 `[ ] ` 的列表项原地换成复选框项。 */
/**
 * Obsidian 行为：删除范围的一端落在空待办的开头时（例如在空待办里 Shift+↑ 后 Delete），
 * 连同整个待办节点一起删掉，而不是只删掉选中的文字、留下空复选框。
 */
export function deleteAcrossEmptyTask(view: EditorView): boolean {
  const state = view.state;
  const selection = state.selection;
  if (selection.empty) return false;
  for (const $pos of [selection.$from, selection.$to]) {
    if ($pos.parentOffset !== 0 || $pos.parent.content.size !== 0) continue;
    let depth = -1;
    for (let d = $pos.depth; d >= 0; d--) {
      if ($pos.node(d).type.name === 'taskItem') { depth = d; break; }
    }
    if (depth < 0) continue;
    const listDepth = depth - 1;
    const list = $pos.node(listDepth);
    if (list.type.name !== 'taskList') continue;
    const itemStart = $pos.before(depth);
    const itemEnd = itemStart + $pos.node(depth).nodeSize;
    const deleteTo = list.childCount === 1 ? $pos.before(listDepth) + list.nodeSize : itemEnd;
    const from = Math.min(selection.from, itemStart);
    const to = Math.max(selection.to, deleteTo);
    view.dispatch(state.tr.delete(from, to));
    return true;
  }
  return false;
}

export function markdownTaskTransaction(state: EditorState): Transaction | null {  if (!state.selection.empty) return null;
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

/**
 * Obsidian 行为：在空的待办条目开头按退格（等于删掉形成复选框的那个空格），
 * 把它退回成普通列表项，正文是 `[ ]`（或已勾选时的 `[x]`）。
 */
export function backspaceTaskToMarkdown(view: EditorView): boolean {
  const state = view.state;
  if (!state.selection.empty) return false;
  const $from = state.selection.$from;
  if ($from.parentOffset !== 0) return false;

  let itemDepth = -1;
  for (let depth = $from.depth; depth >= 0; depth--) {
    if ($from.node(depth).type.name === 'taskItem') { itemDepth = depth; break; }
  }
  if (itemDepth < 0) return false;
  const listDepth = itemDepth - 1;
  const list = $from.node(listDepth);
  if (list.type.name !== 'taskList') return false;

  const item = $from.node(itemDepth);
  const empty = $from.parent.content.size === 0 && item.childCount === 1;
  if (!empty) return false;

  const bulletList = state.schema.nodes.bulletList;
  const listItem = state.schema.nodes.listItem;
  const paragraph = state.schema.nodes.paragraph;
  if (!bulletList || !listItem || !paragraph) return false;

  const text = item.attrs.checked ? '[x]' : '[ ]';
  const replacementItem = listItem.create(null, paragraph.create(null, state.schema.text(text)));

  const index = $from.index(listDepth);
  const before: PMNode[] = [];
  const after: PMNode[] = [];
  list.forEach((child, _offset, childIndex) => {
    if (childIndex < index) before.push(child);
    else if (childIndex > index) after.push(child);
  });

  const listPos = $from.before(listDepth);
  const replacement: PMNode[] = [];
  if (before.length) replacement.push(list.type.create(list.attrs, before, list.marks));
  replacement.push(bulletList.create(null, replacementItem));
  if (after.length) replacement.push(list.type.create(list.attrs, after, list.marks));

  const tr = state.tr.replaceWith(listPos, listPos + list.nodeSize, replacement);
  const offset = before.length ? before.reduce((size, child) => size + child.nodeSize, 2) : 0;
  tr.setSelection(TextSelection.create(tr.doc, listPos + offset + 3 + text.length));
  view.dispatch(tr);
  return true;
}
