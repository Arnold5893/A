import { describe, expect, it } from 'vitest';
import { addQuotePrefix, clearBlockPrefix, parseLinePrefix, removeQuotePrefix, toggleHeadingPrefix, toggleListPrefix } from '../../apps/desktop/src/renderer/features/editor/line-prefix.js';

describe('块前缀命令保留列表与标题的嵌套关系', () => {
  it('标题命令在列表项内保留列表标记', () => {
    expect(toggleHeadingPrefix('- item', 2)).toBe('- ## item');
    expect(toggleHeadingPrefix('- ## item', 2)).toBe('- item');
    expect(toggleHeadingPrefix('1. item', 1)).toBe('1. # item');
    expect(toggleHeadingPrefix('> - item', 1)).toBe('> - # item');
  });

  it('列表命令在标题外添加列表，在已有同类列表上再执行则去掉列表', () => {
    expect(toggleListPrefix('# heading', 'bullet')).toBe('- # heading');
    expect(toggleListPrefix('- # heading', 'bullet')).toBe('# heading');
    expect(toggleListPrefix('- item', 'task')).toBe('- [ ] item');
    expect(toggleListPrefix('- [ ] item', 'task')).toBe('item');
    expect(toggleListPrefix('  - item', 'ordered', 3)).toBe('  3. item');
    expect(toggleListPrefix('> text', 'ordered', 3)).toBe('> 3. text');
  });

  it('引用可以增删一层，缩进保留', () => {
    expect(addQuotePrefix('  - item')).toBe('>   - item');
    expect(removeQuotePrefix('> > text')).toBe('> text');
    expect(parseLinePrefix('> - # item').contentStart).toBe(6);
  });

  it('清除块格式去掉引用、列表和标题标记，保留正文与缩进', () => {
    expect(clearBlockPrefix('> - # item')).toBe('item');
    expect(clearBlockPrefix('  - item')).toBe('  item');
  });
});
