import {resolveRecordSorting,mergeRecordRowOrder} from '../../packages/records/sorting.js';
import { expect,it } from 'vitest';
import { compareRecordValues,recordProperty,sortDirections,type PropertyKind } from '../../packages/records/sorting.js';
it('排序说明与属性类型一致，日期和数值不显示字母排序',()=>{
 expect(recordProperty('recordDate',[])?.kind).toBe('date');expect(sortDirections('date')).toEqual(['从旧到新','从新到旧']);expect(sortDirections('duration')[0]).toBe('从短到长');
});
it.each([false,true])('空值始终在最后，0 与 false 是有效值（降序 %s）',desc=>{
 for(const [kind,value] of [['number',0],['checkbox',false],['text','内容']] as const){expect(compareRecordValues({value},{value:null},{kind,label:''},desc)).toBeLessThan(0);expect(compareRecordValues({value:null},{value},{kind,label:''},desc)).toBeGreaterThan(0);}
});
it('文本使用中文自然顺序，选项顺序独立于名称，多选与录入先后无关',()=>{
 const compare=(x:string|string[],y:string|string[],kind:PropertyKind,options?:string[])=>compareRecordValues({value:x},{value:y},{kind,label:'',options},false);
 expect(compare('文件2','文件10','text')).toBeLessThan(0);expect(compare('阿','中','text')).toBeLessThan(0);
 expect(compare('紧急','普通','select',['紧急','普通'])).toBeLessThan(0);
 expect(compare(['普通','紧急'],['紧急','普通'],'multi',['紧急','普通'])).toBe(0);
 expect(compare(['紧急'],['普通'],'multi',['紧急','普通'])).toBeLessThan(0);
 expect(compare(['标签10','标签2'],['标签2','标签10'],'tags')).toBe(0);
});
it.each([false,true])('未解析时长在数值之后、空值之前（降序 %s）',desc=>{
 const property={kind:'duration' as const,label:''};expect(compareRecordValues({value:0},{value:'待定',unparsed:true},property,desc)).toBeLessThan(0);expect(compareRecordValues({value:'待定',unparsed:true},{value:null},property,desc)).toBeLessThan(0);
});

it('旧空排序恢复时间升序，真实行顺序和显式属性排序得到保留',()=>{
 expect(resolveRecordSorting([])).toEqual([{id:'recordDate',desc:false}]);expect(resolveRecordSorting(undefined,[])).toEqual([{id:'recordDate',desc:false}]);expect(resolveRecordSorting([],['b','a'])).toEqual([]);expect(resolveRecordSorting([{id:'title',desc:true}],['b','a'])).toEqual([{id:'title',desc:true}]);
 expect(mergeRecordRowOrder(['a','hidden','b','tail'],['a','b'],['b','a'])).toEqual(['b','hidden','a','tail']);
});
