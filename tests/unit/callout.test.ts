import { describe, expect, it } from 'vitest';
import {
  calloutDefaultTitle,
  calloutDefinition,
  calloutDisplayTitle,
  calloutIconSvg,
  formatCalloutHeader,
  normalizeCalloutAttrs,
  normalizeCalloutType,
  parseCalloutHeader
} from '../../packages/editor/callout.js';

describe('Obsidian 风格标注语法', () => {
  it('解析类型、标题与折叠标记', () => {
    expect(parseCalloutHeader('[!note]')).toEqual({ type: 'note', title: null, fold: null });
    expect(parseCalloutHeader('[!warning] 自定义标题')).toEqual({ type: 'warning', title: '自定义标题', fold: null });
    expect(parseCalloutHeader('[!faq]- 可以折叠吗')).toEqual({ type: 'faq', title: '可以折叠吗', fold: '-' });
    expect(parseCalloutHeader('[!tip]+')).toEqual({ type: 'tip', title: null, fold: '+' });
    expect(parseCalloutHeader('这不是标注')).toBeNull();
    expect(parseCalloutHeader('[!note]title')).toBeNull();
  });

  it('按 Obsidian 规则把别名、大小写和自定义类型映射到外观', () => {
    expect(calloutDefinition('faq').type).toBe('question');
    expect(calloutDefinition('important').type).toBe('tip');
    expect(calloutDefinition('NOTE').type).toBe('note');
    expect(calloutDefinition('my-custom').type).toBe('note');
    expect(calloutDefaultTitle('faq')).toBe('Faq');
    expect(calloutDefaultTitle('my-custom')).toBe('My Custom');
    expect(calloutDisplayTitle({ type: 'warning' })).toBe('Warning');
    expect(calloutDisplayTitle({ type: 'warning', title: ' 自定义 ' })).toBe('自定义');
  });

  it('兼容旧版 emoji 图标与 TaskNotes 的 [!callout] 写法', () => {
    expect(parseCalloutHeader('[!💡]')).toEqual({ type: 'tip', title: null, fold: null });
    expect(parseCalloutHeader('[!⚠️] 注意')).toEqual({ type: 'warning', title: '注意', fold: null });
    expect(parseCalloutHeader('[!callout] 💡')).toEqual({ type: 'tip', title: null, fold: null });
    expect(parseCalloutHeader('[!callout] 💡 旧标题')).toEqual({ type: 'tip', title: '旧标题', fold: null });
    expect(normalizeCalloutAttrs({ icon: '📌' })).toEqual({ type: 'note' });
    expect(normalizeCalloutAttrs({ icon: '✅', title: '旧标题' })).toEqual({ type: 'success', title: '旧标题' });
  });

  it('规范化属性并写回标准头部', () => {
    expect(normalizeCalloutType('  my type ')).toBe('my-type');
    expect(normalizeCalloutType('')).toBe('note');
    expect(normalizeCalloutAttrs({})).toEqual({ type: 'note' });
    expect(normalizeCalloutAttrs({ type: 'warning', title: '  标题\n换行 ', fold: '-' })).toEqual({ type: 'warning', title: '标题 换行', fold: '-' });
    expect(normalizeCalloutAttrs({ type: 'warning', title: '  ', fold: '*' as '+' })).toEqual({ type: 'warning' });
    expect(formatCalloutHeader({ type: 'warning', title: '标题', fold: '-' })).toBe('[!warning]- 标题');
    expect(formatCalloutHeader({ icon: '💡' })).toBe('[!tip]');
  });

  it('图标输出为静态 SVG 并给未知类型使用 note 兜底', () => {
    expect(calloutDefinition('unknown').icon).toBe('pencil');
    expect(calloutIconSvg('tip')).toContain('<svg');
    expect(calloutIconSvg('tip')).toContain('M12 3');
    expect(calloutIconSvg('unknown')).toBe(calloutIconSvg('note'));
  });
});
