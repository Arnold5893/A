import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { DOCUMENT_MAX_BYTES, IMAGE_MAX_BYTES, IMAGE_MIME_TYPES, isImageSource, isImageWidth } from '../../../../../../packages/contracts/images.js';
import { imageView } from './DocumentImageView';

export const DocumentImageKeys = Extension.create({
  name: 'documentImageKeys',
  priority: 1200,
  addKeyboardShortcuts() {
    const remove = () => {
      const selection = this.editor.state.selection;
      return selection instanceof NodeSelection && selection.node.type.name === 'image'
        ? this.editor.commands.deleteSelection() : false;
    };
    return { Backspace: remove, Delete: remove };
  },
});

export const DocumentImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addOptions() { return { onError: (_message: string) => {} }; },
  addAttributes() { return { src: { default: null }, alt: { default: '' }, title: { default: null }, width: { default: null, parseHTML: element => { const width = Number(element.getAttribute('width')); return isImageWidth(width) ? width : null; } } }; },
  addNodeView() { return imageView; },
  parseHTML() { return [{ tag: 'img[src]', getAttrs: element => isImageSource(element.getAttribute('src')) ? {} : false }]; },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes, { class: 'document-image', src: isImageSource(HTMLAttributes.src) ? HTMLAttributes.src : '', draggable: 'true' })];
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const insert = async (files: File[], position: number) => {
      try { await insertImageFiles(editor, files, position); }
      catch (error) { this.options.onError((error as Error).message); }
    };
    return [new Plugin({
      filterTransaction: (tr, state) => {
        if (!tr.docChanged) return true;
        let hasImage = false; tr.doc.descendants(node => { if (node.type.name === 'image') hasImage = true; });
        if (!hasImage) return true;
        const size = new TextEncoder().encode(JSON.stringify(tr.doc.toJSON())).length;
        if (size <= DOCUMENT_MAX_BYTES || size <= new TextEncoder().encode(JSON.stringify(state.doc.toJSON())).length) return true;
        this.options.onError('插入后文档超过 10 MiB，请减少图片或缩小图片后重试'); return false;
      },
      props: {
        handleDOMEvents: {
          mousedown: (view, event) => {
            if (event.button !== 0 || !(event.target instanceof HTMLImageElement) || !event.target.classList.contains('document-image')) return false;
            const position = view.posAtDOM(event.target, 0);
            event.preventDefault();
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)));
            view.focus(); return true;
          },
        },
        handlePaste: (view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (!files.length) return false;
          event.preventDefault(); void insert(files, view.state.selection.from); return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (!files.length) return false;
          event.preventDefault();
          void insert(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from); return true;
        },
      },
    })];
  },
});

export async function insertImageFiles(editor: Editor, files: File[], position: number) {
  if (!files.length) return;
  // Keep the insertion point mapped while files are being read or the user types.
  const map = ({ transaction }: { transaction: Transaction }) => { position = transaction.mapping.map(position); };
  editor.on('transaction', map);
  try {
    const content = await readImages(files);
    if (editor.isDestroyed) return;
    const inserted = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true; }).insertContentAt(position, content).command(({ tr }) => {
      if (new TextEncoder().encode(JSON.stringify(tr.doc.toJSON())).length > DOCUMENT_MAX_BYTES) throw new Error('插入后文档超过 10 MiB，请减少图片或缩小图片后重试');
      return true;
    }).run();
    if (!inserted) throw new Error('当前位置无法插入图片，请选择正文位置后重试');
    editor.view.dispatch(closeHistory(editor.state.tr));
  } finally { editor.off('transaction', map); }
}

export async function readImages(files: File[]) {
  // Validate the entire batch before reading, so an invalid file never causes partial insertion.
  let encodedBytes = 0;
  for (const file of files) {
    if (!IMAGE_MIME_TYPES.includes(file.type)) throw new Error('支持 PNG、JPEG、GIF 和 WebP 图片');
    if (!file.size || file.size > IMAGE_MAX_BYTES) throw new Error('单张图片不能超过 4 MiB，且不能为空');
    encodedBytes += Math.ceil(file.size / 3) * 4;
  }
  if (encodedBytes > DOCUMENT_MAX_BYTES) throw new Error('图片总大小超过文档限制，请减少图片或缩小图片后重试');
  return Promise.all(files.map(async file => {
    const src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
      reader.onabort = () => reject(new Error('图片读取已取消'));
      reader.readAsDataURL(file);
    });
    if (!isImageSource(src)) throw new Error('图片格式或大小不合法');
    return { type: 'image', attrs: { src, alt: file.name } };
  }));
}
