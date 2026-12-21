import { Mark, Node, mergeAttributes } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  CALLOUT_TYPES,
  calloutDefaultTitle,
  calloutDefinition,
  calloutIconSvg,
  normalizeCalloutAttrs
} from '../../../../../../packages/editor/callout.js';

function CalloutView({ node, updateAttributes }: NodeViewProps) {
  const attrs = normalizeCalloutAttrs(node.attrs);
  const definition = calloutDefinition(attrs.type);
  const [picker, setPicker] = useState(false);
  const [title, setTitle] = useState(attrs.title ?? '');
  const iconArea = useRef<HTMLDivElement>(null);

  useEffect(() => setTitle(attrs.title ?? ''), [attrs.title]);
  useEffect(() => {
    if (!picker) return;
    const outside = (event: PointerEvent) => {
      if (!iconArea.current?.contains(event.target as globalThis.Node)) setPicker(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicker(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [picker]);

  const style = { '--callout-color': definition.color } as CSSProperties;
  const commitTitle = () => {
    const next = title.trim() || null;
    if (next !== (attrs.title ?? null)) updateAttributes({ title: next });
  };

  return (
    <NodeViewWrapper className={`document-callout callout${attrs.fold === '-' ? ' is-folded' : ''}`} data-type="callout" data-callout={attrs.type} style={style}>
      <div className="callout-title" contentEditable={false}>
        <div ref={iconArea} className="callout-icon-area">
          <button
            type="button"
            className="callout-icon"
            aria-label="标注类型"
            aria-haspopup="menu"
            aria-expanded={picker}
            onMouseDown={event => event.preventDefault()}
            onClick={() => setPicker(value => !value)}
            dangerouslySetInnerHTML={{ __html: calloutIconSvg(attrs.type) }}
          />
          {picker && (
            <div className="callout-icon-picker" role="menu" aria-label="选择标注类型">
              {CALLOUT_TYPES.map(choice => (
                <button
                  type="button"
                  key={choice.type}
                  role="menuitem"
                  aria-label={`使用类型 ${choice.label}`}
                  style={{ '--callout-color': choice.color } as CSSProperties}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    updateAttributes({ type: choice.type });
                    setPicker(false);
                  }}
                >
                  <span className="callout-type-icon" dangerouslySetInnerHTML={{ __html: calloutIconSvg(choice.type) }} />
                  <span>{choice.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <input
          className="callout-title-input"
          aria-label="标注标题"
          placeholder={calloutDefaultTitle(attrs.type)}
          value={title}
          onChange={event => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={event => {
            event.stopPropagation();
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              setTitle(attrs.title ?? '');
              event.currentTarget.blur();
            }
          }}
        />
        {attrs.fold && (
          <button
            type="button"
            className="callout-fold"
            aria-label={attrs.fold === '-' ? '展开标注' : '折叠标注'}
            onMouseDown={event => event.preventDefault()}
            onClick={() => updateAttributes({ fold: attrs.fold === '-' ? '+' : '-' })}
          >
            {attrs.fold === '-' ? '▸' : '▾'}
          </button>
        )}
      </div>
      <NodeViewContent className="callout-content" data-callout-body="" />
    </NodeViewWrapper>
  );
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      type: {
        default: 'note',
        parseHTML: element => normalizeCalloutAttrs({
          type: element.getAttribute('data-callout') ?? undefined,
          icon: element.getAttribute('data-icon') ?? undefined
        }).type,
        renderHTML: attributes => ({ 'data-callout': attributes.type })
      },
      title: {
        default: null,
        parseHTML: element => element.getAttribute('data-title') || null,
        renderHTML: attributes => attributes.title ? { 'data-title': attributes.title } : {}
      },
      fold: {
        default: null,
        parseHTML: element => {
          const fold = element.getAttribute('data-fold');
          return fold === '+' || fold === '-' ? fold : null;
        },
        renderHTML: attributes => attributes.fold ? { 'data-fold': attributes.fold } : {}
      }
    };
  },
  parseHTML() {
    return [{ tag: 'aside[data-type="callout"]', contentElement: '[data-callout-body]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const attrs = normalizeCalloutAttrs(node.attrs);
    return ['aside', mergeAttributes(HTMLAttributes, {
      'data-type': 'callout',
      'data-callout': attrs.type,
      class: `document-callout callout${attrs.fold === '-' ? ' is-folded' : ''}`,
      style: `--callout-color: ${calloutDefinition(attrs.type).color}`
    }), ['div', { class: 'callout-title', contenteditable: 'false' }, ['span', { class: 'callout-title-inner' }, attrs.title ?? calloutDefaultTitle(attrs.type)]], ['div', { class: 'callout-content', 'data-callout-body': '' }, 0]];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  }
});

export const Highlight = Mark.create({
  name: 'highlight',
  parseHTML() { return [{ tag: 'mark' }]; },
  renderHTML() { return ['mark', { class: 'document-highlight' }, 0]; },
  addKeyboardShortcuts() { return { 'Mod-Shift-h': () => this.editor.commands.toggleMark(this.name) }; }
});
