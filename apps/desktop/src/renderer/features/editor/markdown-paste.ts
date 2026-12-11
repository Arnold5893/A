import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { convertMarkdown } from '../../../../../../packages/editor/parse-markdown.js';

const MARKDOWN_HINT = /(^|\n)[ \t]{0,3}(#{1,6}[ \t]|[-*+][ \t]|\d+\.[ \t]|>[ \t]|```|---[ \t]*$|\|.*\|)|(^|\n)[ \t]{0,3}\[[ xX]\][ \t]/;
const STRUCTURED_HTML = /<(ul|ol|li|h[1-6]|table|blockquote)[\s>]/i;
const CHECKBOX_LINE = /(^|\n)[ \t]{0,3}[-*+][ \t]+\[[ xX]\]/;

const looksLikeMarkdown = (value: string) => MARKDOWN_HINT.test(value) || /\*\*[^*\n]+\*\*/.test(value) || /\[[ xX]\][ \t]/.test(value);

/** 粘贴纯文本 Markdown 时转成富文本；带真实富文本 HTML 的粘贴交给浏览器默认处理。 */
export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      props: {
        handlePaste: (_view, event) => {
          const data = (event as ClipboardEvent).clipboardData;
          if (!data || (data.files && data.files.length)) return false;
          const plain = data.getData('text/plain');
          if (!plain.trim() || !looksLikeMarkdown(plain)) return false;
          const html = data.getData('text/html');
          if (html && STRUCTURED_HTML.test(html) && !CHECKBOX_LINE.test(plain)) return false;
          const { content } = convertMarkdown(plain);
          editor.commands.insertContent(content.content ?? []);
          event.preventDefault();
          return true;
        }
      }
    })];
  }
});
