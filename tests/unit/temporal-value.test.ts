import {expect,it} from 'vitest';
import {normalizeTemporalValue} from '../../apps/desktop/src/renderer/components/temporal-value';
import {convertMarkdown} from '../../packages/editor/parse-markdown';
import {documentMarkdown} from '../../packages/editor/export-markdown';
it('时间输入保留全部分钟并校验边界，不按5或15分钟取整',()=>{expect(normalizeTemporalValue('9:3','time')).toBe('09:03');expect(normalizeTemporalValue('23:59','time')).toBe('23:59');expect(normalizeTemporalValue('','time')).toBe('');for(const value of ['24:00','09:60','abc'])expect(()=>normalizeTemporalValue(value,'time')).toThrow();});
it('本地日期时间兼容手输和旧输入值，不改变日期或时区',()=>{expect(normalizeTemporalValue('2026-12-06 20:07','datetime-local')).toBe('2026-12-06T20:07');expect(normalizeTemporalValue('2024-2-29T9:1','datetime-local')).toBe('2024-02-29T09:01');expect(()=>normalizeTemporalValue('2026-02-29 12:00','datetime-local')).toThrow();});
it('说明中的文字、图片及等比例尺寸可通过Markdown往返保存',()=>{const src='data:image/png;base64,iVBORw0KGgo=';const content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'图文说明'}]},{type:'image',attrs:{src,alt:'截图',width:320}}]};const restored=convertMarkdown(documentMarkdown(content,new Map())).content;expect(restored.content?.[0].content?.[0].text).toBe('图文说明');expect(restored.content?.[1]).toMatchObject({type:'image',attrs:{src,alt:'截图',width:320}});});
