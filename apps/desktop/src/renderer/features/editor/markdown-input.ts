import {Extension, InputRule, markInputRule, type InputRule as InputRuleType} from '@tiptap/core';
import type {Node as PMNode} from '@tiptap/pm/model';
import {Plugin, type Transaction} from '@tiptap/pm/state';

/**
 * 行内 Markdown 按 Obsidian 的 Live Preview 规则实现：只有写全成对符号才转换。
 * 这样 `1 == 1`、`a = b`、单独一个 `=` / `==` 都不会被吃掉——未闭合的符号就是普通文字。
 *
 * 之前「符号即格式」的做法（打 `==` 立即删掉符号并把格式挂到光标之后）会把正文里的
 * `==` 当成高亮开符号，导致 `1 == 1` 变成 `1  1`、`==` 整段消失，已废弃。
 */
export const PAIRS: readonly {mark: string; find: RegExp}[] = [
  {mark: 'bold', find: /(?<!\\)(\*\*([^*\n]+?)\*\*)$/},
  {mark: 'strike', find: /(?<!\\)(~~([^~\n]+?)~~)$/},
  {mark: 'highlight', find: /(?<!\\)(==([^=\n]+?)==)$/},
  {mark: 'italic', find: /(?<!\\)(?<!\*)(\*([^*\n]+?)\*)$/},
  {mark: 'code', find: /(?<!\\)(?<!`)(`([^`\n]+?)`)$/},
];

/** 光标所在的文本块起点；不是文本块时返回 -1。 */
const blockStart = (doc: PMNode, pos: number) => {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  for (let depth = $pos.depth; depth > 0; depth--) if ($pos.node(depth).isTextblock) return $pos.before(depth);
  return -1;
};

/** 纯删除（没有插入内容）的一步。 */
const isDeletion = (tr: Transaction) => tr.steps.some(step => {
  const slice = (step as unknown as {slice?: {size: number}; from?: number; to?: number}).slice;
  return slice && slice.size === 0 && (step as unknown as {from?: number}).from !== (step as unknown as {to?: number}).to;
});

export const InlineMarkdownInput = Extension.create({
  name: 'inlineMarkdownInput',
  addProseMirrorPlugins() {
    return [new Plugin({
      /**
       * ProseMirror 的 storedMarks 会跟着光标粘住：把带格式的文字删光后继续输入，
       * 那段格式会自己回来。删到光标处已无该格式文字时（或换了文本块），把它清掉。
       */
      appendTransaction: (transactions, before, after) => {
        if (!after.storedMarks?.length) return null;
        if (!transactions.some(tr => tr.docChanged || tr.selectionSet)) return null;
        const here = after.doc.resolve(after.selection.from).marks();
        const lingering = after.storedMarks.filter(mark => !here.some(carried => carried.type === mark.type));
        if (!lingering.length) return null;
        const moved = blockStart(before.doc, before.selection.from) !== blockStart(after.doc, after.selection.from);
        if (!moved && !transactions.some(isDeletion)) return null;
        return after.tr.setStoredMarks(after.storedMarks.filter(mark => !lingering.some(gone => gone.type === mark.type))).setMeta('addToHistory', false);
      },
    })];
  },
  addInputRules() {
    const rules: InputRuleType[] = [];
    for (const {mark, find} of PAIRS) {
      const type = this.editor.schema.marks[mark];
      // 不登记成可回退输入规则：否则紧跟其后的退格会把 `**`、`==` 还原回正文。
      if (type) rules.push(markInputRule({find, type, undoable: false}));
    }
    // `[文字](地址)` 不在 Obsidian 自动补全的范围内，但要能键入转换。
    const link = this.editor.schema.marks.link;
    if (link) rules.push(new InputRule({
      find: /(?<!\\)(\[([^\]\n]+)\]\(([^)\s]+)\))$/,
      undoable: false,
      handler: ({state, range, match}) => {
        if (!/^(https?:|mailto:)/i.test(match[3])) return null;
        state.tr.replaceWith(range.from, range.to, state.schema.text(match[2], [link.create({href: match[3]})]));
      },
    }));
    return rules;
  },
});
