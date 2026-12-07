import type { FieldDTO } from '../contracts/index.js';

export const chronologicalSorting=()=>[{id:'recordDate',desc:false}];
export function resolveRecordSorting(sorting:{id:string;desc:boolean}[]|undefined,rowOrder:readonly string[]=[]){
 return sorting?.length?sorting:rowOrder.length?[]:chronologicalSorting();
}
/** Reordering a filtered subset must preserve the positions of rows outside it. */
export function mergeRecordRowOrder(existing:readonly string[],before:readonly string[],after:readonly string[]){
 const visible=new Set(before),base=[...new Set([...existing,...before])];let index=0;
 return base.map(id=>visible.has(id)?after[index++]:id);
}

export type PropertyKind='text'|'number'|'date'|'duration'|'percent'|'checkbox'|'select'|'multi'|'tags'|'url'|'relation';
export interface RecordProperty {kind:PropertyKind;label:string;options?:string[]}
const builtins:Record<string,RecordProperty>={
 title:{kind:'text',label:'标题'},recordDate:{kind:'date',label:'日期'},estimatedMinutes:{kind:'duration',label:'时长（分钟）'},actualSeconds:{kind:'duration',label:'时长（分钟）'},completed:{kind:'checkbox',label:'复选框'},progressPercent:{kind:'percent',label:'百分比'},tags:{kind:'tags',label:'标签'},reflection:{kind:'text',label:'文本'},linkedDocumentLabel:{kind:'relation',label:'文档引用'}
};
const labels:Record<PropertyKind,string>={text:'文本',number:'数字',date:'日期',duration:'时长',percent:'百分比',checkbox:'复选框',select:'单选',multi:'多选',tags:'标签',url:'网址',relation:'文档引用'};
export function recordProperty(id:string,fields:FieldDTO[]):RecordProperty|undefined{
 if(builtins[id])return builtins[id];const field=fields.find(field=>field.id===id);if(!field||!Object.hasOwn(labels,field.type))return;
 const kind=field.type as PropertyKind;return {kind,label:labels[kind],options:field.options};
}
export function sortDirections(kind:PropertyKind):readonly [string,string]{
 switch(kind){
  case 'date':return ['从旧到新','从新到旧'];
  case 'number':return ['从小到大','从大到小'];
  case 'duration':return ['从短到长','从长到短'];
  case 'percent':return ['从低到高','从高到低'];
  case 'checkbox':return ['未勾选在前','已勾选在前'];
  case 'select':case 'multi':return ['按选项顺序','按选项逆序'];
  case 'tags':case 'relation':return ['按名称升序','按名称降序'];
  default:return ['按“A → Z”排序','按“Z → A”排序'];
 }
}
export type SortValue={value:string|number|boolean|string[]|null|undefined;unparsed?:boolean};
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const empty=(value:SortValue['value'])=>value===null||value===undefined||typeof value==='string'&&!value.trim()||Array.isArray(value)&&!value.length;
/** Empty values and unparsed durations keep their bucket in both directions. */
export function compareRecordValues(a:SortValue,b:SortValue,property:RecordProperty,desc:boolean):number{
 const bucket=(item:SortValue)=>empty(item.value)?2:item.unparsed?1:0;const group=bucket(a)-bucket(b);if(group)return group;if(empty(a.value)&&empty(b.value))return 0;
 const option=(x:string,y:string)=>{const options=property.options??[];const i=options.indexOf(x),j=options.indexOf(y);return (i<0?options.length:i)-(j<0?options.length:j)||collator.compare(x,y);};
 const text=(x:string,y:string)=>property.kind==='select'||property.kind==='multi'?option(x,y):collator.compare(x,y);
 let result:number;
 if(Array.isArray(a.value)||Array.isArray(b.value)){
  const normalize=(value:SortValue['value'])=>[...new Set(Array.isArray(value)?value:[String(value??'')])].sort(text);
  const x=normalize(a.value),y=normalize(b.value);result=0;for(let i=0;i<Math.min(x.length,y.length);i++){result=text(x[i],y[i]);if(result)break;}result||=x.length-y.length;
 }else if(typeof a.value==='number'&&typeof b.value==='number')result=a.value-b.value;
 else if(typeof a.value==='boolean'&&typeof b.value==='boolean')result=Number(a.value)-Number(b.value);
 else result=text(String(a.value??''),String(b.value??''));
 return desc?-result:result;
}
