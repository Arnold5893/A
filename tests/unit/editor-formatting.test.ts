import {describe,it,expect} from 'vitest';
import {validateContent} from '../../apps/api/src/services/common.js';
import {documentMarkdown} from '../../apps/desktop/src/main/export-markdown.js';
import {convertMarkdown} from '../../apps/desktop/src/main/imports/adapters.js';
describe('编辑器标注与文本格式的保存和导出',()=>{
  it('保留5、6级标题，非法级别仍归一化',()=>{
    for(const level of [1,2,3,4,5,6]){
      const content=validateContent({type:'doc',content:[{type:'heading',attrs:{level},content:[{type:'text',text:'标题'}]}]});
      expect(convertMarkdown(documentMarkdown(content,new Map())).content).toEqual(content);
    }
    expect(validateContent({type:'doc',content:[{type:'heading',attrs:{level:7}}]}).content?.[0].attrs?.level).toBe(2);
  });
  it('高亮与粗体组合导出再导入后保留内容和两种格式',()=>{
    const content=validateContent({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'重点',marks:[{type:'bold'},{type:'highlight',attrs:{style:'任意样式不会保存'}}]}]}]});
    const result=convertMarkdown(documentMarkdown(content,new Map()));
    expect(result.warnings).toEqual([]);expect(validateContent(result.content)).toEqual(content);
  });
  it('标注保留类型、标题、折叠与富文本正文，并过滤无关属性',()=>{
    const content=validateContent({type:'doc',content:[{type:'callout',attrs:{type:'warning',title:'注意',fold:'-',onerror:'不允许'},content:[{type:'paragraph',content:[{type:'text',text:'请记住',marks:[{type:'highlight'}]}]},{type:'heading',attrs:{level:6},content:[{type:'text',text:'小标题'}]}]}]});
    expect(content.content?.[0].attrs).toEqual({type:'warning',title:'注意',fold:'-'});
    const result=convertMarkdown(documentMarkdown(content,new Map()));expect(result.warnings).toEqual([]);expect(validateContent(result.content,true)).toEqual(content);
    expect(validateContent({type:'doc',content:[{type:'callout',attrs:{icon:'📌'}}]}).content?.[0].attrs).toEqual({type:'note'});
  });
  it('空标注导出重读后仍有可编辑段落',()=>{
    const content=validateContent({type:'doc',content:[{type:'callout',content:[{type:'paragraph'}]}]});
    expect(validateContent(convertMarkdown(documentMarkdown(content,new Map())).content)).toEqual(content);
  });
});
