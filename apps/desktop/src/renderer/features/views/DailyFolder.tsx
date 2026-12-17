import {ToolbarSearch} from '../../components/ToolbarSearch';
import {recordDateRange,type RecordDateFilter} from '../../../../../../packages/records/date-filter.js';
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileText, Folder as FolderIcon, LayoutGrid, List, Layers } from 'lucide-react';
import { today } from '../../../../../../packages/date/index.js';
import type { TreeNode } from '../../../../../../packages/contracts/index.js';
import { api, useAction, useApp } from '../../lib/api';
import { Menu, LoadState, Modal, Field, DatePicker } from '../../components/ui';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { FolderPreview } from './FolderPreview';
import { groupDocuments, type DatedDocument, type MonthGroup } from './folder-time';
import { useFolderBrowse } from './useFolderBrowse';
import { FolderDateFilter } from './FolderDateFilter';
import { relativeDateRange } from './folder-date-filter';

export function DailyFolderView({node}:{node:TreeNode}){
 const {nodes,bootstrap,navigate,refresh}=useApp();const {run,pending}=useAction();const browse=useFolderBrowse(node.id);const {state,patch}=browse;
 const [groupPoint,setGroupPoint]=useState<CardPoint|null>(null);
 // 每日计划里的文档必须对应一个日期：只提供「按日期新建」，建出来的文档同时连到日历与总记录。
 const [planDraft,setPlanDraft]=useState<string|null>(null);
 const zone=bootstrap.user.timezone;
 const [currentDate,setCurrentDate]=useState(()=>today(zone));
 useEffect(()=>{const update=()=>setCurrentDate(today(zone));update();const timer=setInterval(update,30000);window.addEventListener('focus',update);return()=>{clearInterval(timer);window.removeEventListener('focus',update);};},[zone]);
 const currentYear=currentDate.slice(0,4),currentMonth=currentDate.slice(0,7);
 const grouping=state.groupingByView[state.view];
 const dateFilter:RecordDateFilter=state.dateFilter??{mode:state.start||state.end?'custom':'all',start:state.start??undefined,end:state.end??undefined,unit:'week',count:1};
 const relativeRange=state.relativeDate&&!state.dateFilter?relativeDateRange(currentDate,state.relativeDate):recordDateRange(dateFilter,currentDate);
 const range={start:relativeRange.start??null,end:relativeRange.end??null};
 // Freeze legacy rolling filters once, so removing the option leaves no hidden moving condition.
 useEffect(()=>{if(browse.ready&&state.relativeDate&&!state.dateFilter)patch({start:range.start,end:range.end,relativeDate:null});},[browse.ready,state.relativeDate,range.start,range.end]);
 const children=useMemo(()=>nodes.filter(child=>child.parentId===node.id&&!child.deletedAt),[nodes,node.id]);
 const result=useMemo(()=>groupDocuments(children,zone,state.search,range.start,range.end),[children,zone,state.search,range.start,range.end]);
 const folders=children.filter(child=>child.kind==='folder'&&(!state.search||child.title.toLocaleLowerCase().includes(state.search.toLocaleLowerCase())));
 const open=(child:TreeNode)=>{void run(async()=>{await browse.beforeOpen();navigate({kind:'node',id:child.id});});};
 const createPlan=async()=>{if(!planDraft)return;const plan=await api<{documentId:string}>('ensureDaily',{date:planDraft});setPlanDraft(null);await browse.beforeOpen();await refresh();navigate({kind:'node',id:plan.documentId});};
 const setView=(view:'list'|'gallery')=>{patch({view});void run(()=>api('folderSettings',{id:node.id,view}));};
 const expanded=(key:string,defaultValue=false)=>state.expanded[key]??defaultValue;
 const toggle=(key:string,defaultValue=false)=>patch({expanded:{...state.expanded,[key]:!expanded(key,defaultValue)}});
 const visibleDocuments=grouping==='none'?result.documents:[...result.years.flatMap(year=>year.key===currentYear||expanded(`year:${year.key}`)?year.months.filter(group=>expanded(`month:${group.key}`,group.key===currentMonth)).flatMap(group=>group.documents):[]),...result.undated];
 const lastGalleryDocumentId=visibleDocuments.at(-1)?.node.id;
 const newDocumentCard=<button key="new-document" className="gallery-new" disabled={pending} onClick={()=>setPlanDraft(today(zone))}>按日期新建</button>;
 const cards=(documents:DatedDocument[])=> <div className={state.view==='gallery'?'gallery':'folder-list compact-plan-list'}>{documents.map(({node:child,date})=><button key={child.id} data-document-id={child.id} className={state.view==='gallery'?'gallery-card':'folder-list-item'} onClick={()=>open(child)}>{state.view==='gallery'?<FolderPreview node={child}/>:<><FileText size={16}/><span data-tooltip-overflow="" title={child.title}>{child.title||'未命名'}</span><time dateTime={date??undefined}>{date?`${Number(date.slice(5,7))}月${Number(date.slice(8))}日`:''}</time></>}</button>)}{state.view==='gallery'&&((lastGalleryDocumentId&&documents.at(-1)?.node.id===lastGalleryDocumentId)||(!lastGalleryDocumentId&&grouping==='none'))&&newDocumentCard}</div>;
 const month=(group:MonthGroup)=>{const key=`month:${group.key}`,isOpen=expanded(key,group.key===currentMonth);return <section className="plan-month" data-month={group.key} key={group.key}><button className="plan-group-heading" aria-expanded={isOpen} onClick={()=>toggle(key,group.key===currentMonth)}><ChevronRight size={15} className={isOpen?'expanded':''}/><span>{group.key.slice(0,4)}年{Number(group.key.slice(5))}月 · {group.documents.length}篇</span></button>{isOpen&&cards(group.documents)}</section>;};
 if(!browse.ready)return <div className="folder-page"><LoadState error={browse.error} retry={()=>void browse.retry()}/></div>;
 return <div className="folder-page daily-folder"><div className="page-heading"><h1>{node.title}</h1></div>
  <div className="folder-toolbar"><div className="view-tabs"><button className={state.view==='gallery'?'selected':''} onClick={()=>setView('gallery')}><LayoutGrid size={16}/>画廊</button><button className={state.view==='list'?'selected':''} onClick={()=>setView('list')}><List size={16}/>列表</button></div><span className="spacer"/>
   <ToolbarSearch value={state.search} onChange={search=>patch({search})} label="搜索文档" inputLabel="搜索每日计划文档" closeLabel="关闭文档搜索" placeholder="搜索文档"/>
   <button className={`button subtle ${grouping==='time'?'active':''}`} onClick={event=>{const bounds=event.currentTarget.getBoundingClientRect();setGroupPoint({x:bounds.left,y:bounds.bottom+5});}}><Layers size={16}/>分组</button>
   <FolderDateFilter value={dateFilter} onChange={dateFilter=>patch({dateFilter,start:null,end:null,relativeDate:null})} currentDate={currentDate}/>

   <Menu trigger={<button className="button primary" disabled={pending}>新建</button>}><button className="menu-item" onClick={()=>setPlanDraft(today(zone))}><FileText size={16}/>按日期新建</button></Menu>
  </div>
  {folders.length>0&&<section className="plan-subfolders" aria-label="子文件夹">{folders.map(folder=><button className="folder-list-item" key={folder.id} onClick={()=>open(folder)}><FolderIcon size={16}/><span>{folder.title}</span></button>)}</section>}
  {grouping==='none'?cards(result.documents):<div className="plan-time-groups">{result.years.map(year=>year.key===currentYear?<div key={year.key}>{year.months.map(month)}</div>:<section className="plan-year" data-year={year.key} key={year.key}><button className="plan-group-heading year-heading" aria-expanded={expanded(`year:${year.key}`)} onClick={()=>toggle(`year:${year.key}`)}><ChevronRight size={15} className={expanded(`year:${year.key}`)?'expanded':''}/><span>{year.key}年 · {year.count}篇</span></button>{expanded(`year:${year.key}`)&&<div className="plan-year-months">{year.months.map(month)}</div>}</section>)}{result.undated.length>0&&<section><h3>日期不可用 · {result.undated.length}篇</h3>{cards(result.undated)}</section>}</div>}
  {result.documents.length===0&&<div className="empty-state">{state.search||range.start||range.end?'没有匹配的文档':'暂无文档'}</div>}
  {state.view==='gallery'&&!lastGalleryDocumentId&&grouping==='time'&&<div className="gallery">{newDocumentCard}</div>}
  <Modal open={!!planDraft} onOpenChange={value=>!value&&setPlanDraft(null)} title="按日期新建计划" size="compact"><p className="settings-description">同一天只会有一份计划，已有计划会直接打开；新计划会同时出现在日历与总记录里。</p><Field label="日期"><DatePicker value={planDraft} zone={zone} clearable={false} label="计划日期" onChange={value=>setPlanDraft(value)}/></Field><footer className="modal-footer"><button className="button" onClick={()=>setPlanDraft(null)}>取消</button><button className="button primary" disabled={pending||!planDraft} onClick={()=>void run(createPlan)}>创建</button></footer></Modal>
  <ContextCard point={groupPoint} onClose={()=>setGroupPoint(null)}>{([['time','按时间分组'],['none','不分组']]as const).map(([choice,label])=><button key={choice} className={`menu-item ${grouping===choice?'selected':''}`} aria-pressed={grouping===choice} onClick={()=>{patch({groupingByView:{...state.groupingByView,[state.view]:choice}});setGroupPoint(null);}}>{label}</button>)}</ContextCard>
 </div>;
}
