import { formatInTimeZone } from 'date-fns-tz';
import type { TreeNode } from '../../../../../../packages/contracts/index.js';
export type DatedDocument={node:TreeNode;date:string|null};
export type MonthGroup={key:string;documents:DatedDocument[]};
export type YearGroup={key:string;months:MonthGroup[];count:number};
export function documentDate(node:TreeNode,zone:string):string|null{
 if(node.planDate)return node.planDate;
 if(!node.createdAt)return null;
 try{return formatInTimeZone(node.createdAt,zone,'yyyy-MM-dd');}catch{return null;}
}
export function groupDocuments(nodes:TreeNode[],zone:string,search='',start:string|null=null,end:string|null=null){
 const term=search.trim().toLocaleLowerCase();
 const documents=nodes.filter(node=>node.kind==='document').map(node=>({node,date:documentDate(node,zone)})).filter(item=>(!term||item.node.title.toLocaleLowerCase().includes(term)||item.date?.includes(term))&&(!start||!!item.date&&item.date>=start)&&(!end||!!item.date&&item.date<=end)).sort((a,b)=>(b.date??'').localeCompare(a.date??'')||(b.node.createdAt??'').localeCompare(a.node.createdAt??'')||a.node.id.localeCompare(b.node.id));
 const months=new Map<string,DatedDocument[]>();
 for(const document of documents)if(document.date){const key=document.date.slice(0,7);months.set(key,[...(months.get(key)??[]),document]);}
 const years=new Map<string,YearGroup>();
 for(const [key,items] of months){const year=key.slice(0,4);const value=years.get(year)??{key:year,months:[],count:0};value.months.push({key,documents:items});value.count+=items.length;years.set(year,value);}
 return{documents,years:[...years.values()],undated:documents.filter(item=>!item.date)};
}
