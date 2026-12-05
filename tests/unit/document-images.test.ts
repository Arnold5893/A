import { describe, expect, it } from 'vitest';
import { IMAGE_MAX_BYTES, isImageSource } from '../../packages/contracts/images.js';
import { validateContent } from '../../apps/api/src/services/common.js';
import { documentMarkdown } from '../../apps/desktop/src/main/export-markdown.js';
import { convertMarkdown } from '../../apps/desktop/src/main/imports/adapters.js';

const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
describe('文档图片的持久化与边界', () => {
  it('正文和分栏中的图片可保存，导入时丢弃额外 HTML 属性', () => {
    const image = { type: 'image', attrs: { src, alt: '图片', onerror: 'alert(1)' } };
    const result = validateContent({ type: 'doc', content: [image, {type:'columns',content:[{type:'column',attrs:{width:12},content:[image]}]}] }, true);
    expect(result.content?.[0]).toEqual({type:'image',attrs:{src,alt:'图片',title:null}});
    expect(JSON.stringify(result)).not.toContain('onerror');
  });
  it.each(['javascript:alert(1)', 'file:///secret.png', 'https://example.com/image.png', 'data:image/svg+xml;base64,PHN2Zy8+', 'data:text/html;base64,YQ==', 'data:image/png;base64,abc'])('拒绝不受支持的图片源 %s', value => {
    expect(isImageSource(value)).toBe(false);
    expect(() => validateContent({type:'doc',content:[{type:'image',attrs:{src:value}}]})).toThrow('图片格式或大小不合法');
  });
  it('单图大小包含边界值', () => {
    expect(isImageSource('data:image/png;base64,' + Buffer.alloc(IMAGE_MAX_BYTES).toString('base64'))).toBe(true);
    expect(isImageSource('data:image/png;base64,' + Buffer.alloc(IMAGE_MAX_BYTES + 1).toString('base64'))).toBe(false);
  });
  it('导出再导入保留图片和相邻文字', () => {
    const markdown = documentMarkdown({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'前文'}]},{type:'image',attrs:{src,alt:'图 [1]'}},{type:'paragraph',content:[{type:'text',text:'后文'}]}]}, new Map());
    const imported = convertMarkdown(markdown);
    expect(imported.warnings).toEqual([]);
    expect(validateContent(imported.content, true).content).toEqual([
      {type:'paragraph',content:[{type:'text',text:'前文'}]},
      {type:'image',attrs:{src,alt:'图 [1]',title:null}},
      {type:'paragraph',content:[{type:'text',text:'后文'}]},
    ]);
  });
  it('缩放宽度保存并随 Markdown 导出再导入，只保存宽度以保持比例', () => {
    const content=validateContent({type:'doc',content:[{type:'image',attrs:{src,alt:'图 "<1>"',width:240,height:1}}]});
    expect(content.content?.[0].attrs).toEqual({src,alt:'图 "<1>"',title:null,width:240});
    const exported=documentMarkdown(content,new Map());
    const imported=convertMarkdown(exported);
    expect(imported.warnings).toEqual([]);
    expect(validateContent(imported.content,true)).toEqual(content);
  });
  it.each([0,-1,23,4097,Infinity,NaN,80.5,'240'])('拒绝非法缩放宽度 %s', width => {
    expect(()=>validateContent({type:'doc',content:[{type:'image',attrs:{src,width}}]})).toThrow('图片宽度不合法');
  });
});
