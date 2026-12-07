import {it,expect} from 'vitest';
import {Schema} from '@tiptap/pm/model';
import {documentTextMatches,textOccurrences} from '../../apps/desktop/src/renderer/features/editor/document-search';
const schema=new Schema({nodes:{doc:{content:'block+'},paragraph:{group:'block',content:'inline*'},text:{group:'inline'},hardBreak:{inline:true,group:'inline',atom:true},recordGroup:{group:'block',content:'block*'},taskReference:{group:'block',atom:true}},marks:{bold:{}}});
it('按字面查找，保留Unicode偏移，不把查询词当正则表达式',()=>{
 expect(textOccurrences('A.b a.b','a.b')).toEqual([{from:0,to:3},{from:4,to:7}]);expect(textOccurrences('中文😀中文','中文')).toEqual([{from:0,to:2},{from:4,to:6}]);expect(textOccurrences('x','')).toEqual([]);
});
it('正文匹配跨越行内格式，但不跨段落、换行或计划事项边界',()=>{
 const doc=schema.nodeFromJSON({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'al'},{type:'text',text:'pha',marks:[{type:'bold'}]}]},{type:'recordGroup',content:[{type:'paragraph',content:[{type:'text',text:'alpha'}]}]},{type:'paragraph',content:[{type:'text',text:'al'},{type:'hardBreak'},{type:'text',text:'pha'}]},{type:'taskReference'}]});
 const matches=documentTextMatches(doc,'alpha');expect(matches).toEqual([{from:1,to:6}]);expect(doc.textBetween(matches[0].from,matches[0].to)).toBe('alpha');
});
