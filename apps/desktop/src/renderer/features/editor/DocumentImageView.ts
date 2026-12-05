import type { NodeViewRenderer } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { IMAGE_MIN_WIDTH, IMAGE_MAX_WIDTH, isImageSource, isImageWidth } from '../../../../../../packages/contracts/images.js';

export const imageView: NodeViewRenderer = ({ node: initial, editor, getPos }) => {
  let node = initial;
  const dom = document.createElement('div'); dom.className = 'document-image-frame'; dom.contentEditable = 'false';
  const image = document.createElement('img'); image.className = 'document-image'; image.draggable = false;
  const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'image-resize-handle';
  handle.setAttribute('aria-label', '等比例缩放图片'); handle.title = '拖动缩放；方向键调整；双击恢复原始大小';
  dom.append(image, handle);
  let drag: { id: number; x: number; width: number; next: number } | null = null;
  const paintWidth = (width: unknown) => {
    dom.style.width = isImageWidth(width) ? `${width}px` : 'fit-content';
    image.style.width = isImageWidth(width) ? '100%' : '';
  };
  const render = () => {
    const src = isImageSource(node.attrs.src) ? node.attrs.src : '';
    if (image.getAttribute('src') !== src) image.src = src;
    image.alt = node.attrs.alt ?? ''; image.title = node.attrs.title ?? '';
    paintWidth(node.attrs.width);
  };
  const commit = (width: number | null) => {
    const position = getPos();
    if (typeof position !== 'number' || editor.isDestroyed) return;
    if (node.attrs.width === width) { paintWidth(width); return; }
    editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(position, undefined, { ...node.attrs, width }));
    editor.view.dispatch(closeHistory(editor.state.tr));
  };
  const clamp = (width: number) => Math.max(IMAGE_MIN_WIDTH, Math.min(IMAGE_MAX_WIDTH, Math.round(dom.parentElement?.clientWidth || IMAGE_MAX_WIDTH), Math.round(width)));
  const cancel = () => { const current = drag; drag = null; if (current && handle.hasPointerCapture(current.id)) handle.releasePointerCapture(current.id); dom.classList.remove('resizing'); paintWidth(node.attrs.width); };
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const position = getPos(); if (typeof position !== 'number') return;
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)));
    const width = image.getBoundingClientRect().width;
    drag = { id: event.pointerId, x: event.clientX, width, next: width };
    handle.setPointerCapture(event.pointerId); dom.classList.add('resizing');
  });
  handle.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.next = clamp(drag.width + event.clientX - drag.x); paintWidth(drag.next);
  });
  handle.addEventListener('pointerup', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const width = drag.next; cancel(); commit(clamp(width)); editor.view.focus();
  });
  handle.addEventListener('pointercancel', cancel);
  handle.addEventListener('lostpointercapture', () => { if (drag) cancel(); });
  handle.addEventListener('dblclick', event => { event.preventDefault(); commit(null); });
  handle.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); cancel(); editor.view.focus(); return; }
    const direction = ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 0;
    if (!direction) return;
    event.preventDefault(); event.stopPropagation(); commit(clamp(image.getBoundingClientRect().width + direction * (event.shiftKey ? 50 : 10)));
  });
  render();
  return {
    dom,
    update(next) { if (next.type !== node.type) return false; node = next; if (!drag) render(); return true; },
    selectNode() { dom.classList.add('selected'); image.classList.add('ProseMirror-selectednode'); },
    deselectNode() { dom.classList.remove('selected'); image.classList.remove('ProseMirror-selectednode'); },
    stopEvent: event => event.target === handle,
    ignoreMutation: () => true,
    destroy: cancel,
  };
};
