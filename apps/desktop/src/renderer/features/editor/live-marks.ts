import './live-marks.css';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Obsidian 式 Live Preview：
 * - 光标所在的块显示原始 Markdown 标记：标题 #、引用 >、列表 -、待办 - [ ]、代码围栏
 * - 光标在加粗/斜体/删除线/行内代码/高亮/链接里时，显示成对标记
 * - 块级标记用节点 class + CSS ::before 渲染，避免和 Tiptap 的节点视图（复选框）抢布局
 * - 光标移开即隐藏，标记不写进文档
 */
const INLINE: Record<string, string> = { bold: '**', italic: '*', strike: '~~', code: '`', highlight: '==' };

const marker = (text: string) => {
  const span = document.createElement('span');
  span.className = 'md-marker';
  span.contentEditable = 'false';
  span.textContent = text;
  return span;
};

const shortHref = (href: string) => (href.length > 48 ? href.slice(0, 45) + '…' : href);

function blockDecorations(state: EditorState): Decoration[] {
  const { $from } = state.selection;
  const decorations: Decoration[] = [];
  for (let depth = $from.depth; depth >= 0; depth--) {
    const node = $from.node(depth);
    const name = node.type.name;
    const start = $from.before(depth);
    const end = start + node.nodeSize;
    if (name === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
      decorations.push(Decoration.widget($from.start(depth), marker('#'.repeat(level) + ' '), { side: -1 }));
      return decorations;
    }
    if (name === 'blockquote') {
      decorations.push(Decoration.widget($from.start(depth), marker('> '), { side: -1 }));
      return decorations;
    }
    if (name === 'codeBlock') {
      const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
      decorations.push(Decoration.node(start, end, { class: 'md-fence', 'data-md-fence': '```' + language }));
      return decorations;
    }
    if (name === 'taskItem') {
      // 和 Obsidian 一致：只有光标停在条目开头（或条目为空）时才露出 `- [ ]`，
      // 光标在正文里时保持复选框，不显示原始标记。
      const atStart = $from.parentOffset === 0 || $from.parent.content.size === 0;
      if (!atStart) return decorations;
      decorations.push(Decoration.node(start, end, { class: node.attrs.checked ? 'md-active-item md-task md-task-checked' : 'md-active-item md-task' }));
      return decorations;
    }
    if (name === 'listItem') {
      // 列表项同理：光标在开头才显示 `- ` / `1. `，否则保留原生圆点/编号。
      if ($from.parentOffset !== 0) return decorations;
      const parent = depth > 0 ? $from.node(depth - 1) : null;
      const ordered = parent?.type.name === 'orderedList';
      decorations.push(Decoration.node(start, end, { class: ordered ? 'md-active-item md-ordered' : 'md-active-item md-bullet' }));
      return decorations;
    }
  }
  return decorations;
}

function inlineDecorations(state: EditorState): Decoration[] {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return [];
  const start = $from.start();
  const end = $from.end();
  const marks = $from.marks();
  if (!marks.length) return [];

  const hasMark = (pos: number, type: string) =>
    pos > start && pos <= end && state.doc.resolve(pos).marks().some(mark => mark.type.name === type);

  const decorations: Decoration[] = [];
  for (const mark of marks) {
    const type = mark.type.name;
    if (type !== 'link' && !INLINE[type]) continue;
    let left = $from.pos;
    let right = $from.pos;
    while (left > start && hasMark(left - 1, type)) left--;
    while (right < end && hasMark(right + 1, type)) right++;
    if (left === right) continue;
    if (type === 'link') {
      const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
      decorations.push(Decoration.widget(left, marker('['), { side: -1 }));
      decorations.push(Decoration.widget(right, marker(`](${shortHref(href)})`), { side: 1 }));
      continue;
    }
    decorations.push(Decoration.widget(left, marker(INLINE[type]), { side: -1 }));
    decorations.push(Decoration.widget(right, marker(INLINE[type]), { side: 1 }));
  }
  return decorations;
}

export const LiveMarkdownMarks = Extension.create({
  name: 'liveMarkdownMarks',
  onCreate() {
    const refresh = () => this.editor.view.dispatch(this.editor.state.tr.setMeta('liveMarks', Date.now()));
    this.editor.on('focus', refresh);
    this.editor.on('blur', refresh);
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('liveMarkdownMarks'),
        props: {
          decorations(state) {
            // 和 Obsidian 一致：只在编辑区获得焦点时显示原始标记；失焦立即恢复渲染后的样子。
            if (!editor.isFocused) return null;
            try {
              return DecorationSet.create(state.doc, [...blockDecorations(state), ...inlineDecorations(state)]);
            } catch {
              return null;
            }
          }
        }
      })
    ];
  }
});
