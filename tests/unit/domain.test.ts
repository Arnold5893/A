import { describe, it, expect } from 'vitest';
import { dateOnly, shiftDay } from '../../packages/date/index.js';
import { taskPatch } from '../../packages/contracts/index.js';
import { convertMarkdown, decodeText, checkDocx } from '../../apps/desktop/src/main/imports/adapters.js';
import { validateContent } from '../../apps/api/src/services/common.js';
import { documentMarkdown } from '../../packages/editor/export-markdown.js';
describe('date-only 与输入边界',()=>{
 it('保留中国日期且支持斜线输入',()=>{expect(dateOnly('2026/11/28')).toBe('2026-11-28');expect(shiftDay('2026-12-31',1)).toBe('2027-01-01');});
 it('拒绝不存在的日期和未知字段',()=>{expect(()=>dateOnly('2026-02-30')).toThrow();expect(taskPatch.safeParse({expectedVersion:1,progressPercent:101}).success).toBe(false);});
 it('允许其他字段留空，完成状态独立',()=>{expect(taskPatch.parse({expectedVersion:1,title:'',recordDate:null,completed:true})).toMatchObject({completed:true});});
});
describe('统一文件转换',()=>{
 it('保留中文、代码、表格、普通勾选，不创建业务引用',()=>{const result=convertMarkdown('# 中文\n\n- [x] 已完成\n- [ ] 草稿\n\n```js\nconst x = 1\n```\n\n| 名称 | 数值 |\n| --- | --- |\n| 甲 | 25 |');const serialized=JSON.stringify(result.content);expect(serialized).toContain('taskItem');expect(serialized).toContain('codeBlock');expect(serialized).toContain('table');expect(serialized).not.toContain('taskReference');expect(()=>validateContent(result.content,true)).not.toThrow();});
 it('危险链接保留文字，不执行 HTML',()=>{const result=convertMarkdown('[危险](javascript:alert)\n\n<img src=x onerror=alert(1)>\n\n![图](local.png)');expect(JSON.stringify(result.content)).not.toContain('"href":"javascript:');expect(result.warnings.length).toBeGreaterThan(0);});
 it('严格解码并支持 BOM',()=>{expect(decodeText(Buffer.from('中文'))).toBe('中文');expect(decodeText(Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('中文','utf16le')]))).toBe('中文');expect(()=>decodeText(Buffer.from([0xff,0xa1,0x80]))).toThrow();});
 it('拒绝坏 docx 以及导入业务引用注入',()=>{expect(()=>checkDocx(Buffer.from('not a zip'))).toThrow();expect(()=>validateContent({type:'doc',content:[{type:'taskReference',attrs:{taskId:crypto.randomUUID()}}]},true)).toThrow();});
 it('==高亮== 按 Obsidian 语法导入，代码里的等号原样保留',()=>{
  const result=convertMarkdown('这里是 ==重点== 内容\n\n`a==b==c`\n\n```\nx==y==z\n```');
  const serialized=JSON.stringify(result.content);
  expect(serialized).toContain('"type":"highlight"');
  expect(serialized).toContain('a==b==c');
  expect(serialized).toContain('x==y==z');
 });
 it('导出高亮用 == 而不是 <mark>',()=>{
  const content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'重点',marks:[{type:'highlight'}]}]}]};
  expect(documentMarkdown(content as Parameters<typeof documentMarkdown>[0],new Map())).toContain('==重点==');
 });
});
