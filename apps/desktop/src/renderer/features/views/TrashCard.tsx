import {useEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {RotateCcw,Trash2} from 'lucide-react';
import type {TaskDTO,TreeNode,TrashedTaskDTO} from '../../../../../../packages/contracts/index.js';
import {api,useAction,useApp,queryClient,invalidate} from '../../lib/api';
import {Field,IconButton,Modal} from '../../components/ui';
const confirmationKey='trash-permanent-delete';

export function TrashCard({open,onOpenChange}:{open:boolean;onOpenChange:(value:boolean)=>void}){
 const {bootstrap,nodes,refresh,notify}=useApp();const {run,pending}=useAction();
 const [tab,setTab]=useState<'files'|'records'>('files');
 const [search,setSearch]=useState(''),[type,setType]=useState('all'),[confirm,setConfirm]=useState<TreeNode|null>(null),[confirmTask,setConfirmTask]=useState<TrashedTaskDTO|null>(null),[dontAsk,setDontAsk]=useState(false);
 const preference=useQuery({queryKey:['preference',confirmationKey],enabled:open,queryFn:()=>api<{settings:{skipConfirmation?:boolean}}|null>('preference',{contextKey:confirmationKey})});
 const records=useQuery({queryKey:['trashTasks'],enabled:open,queryFn:()=>api<TrashedTaskDTO[]>('trashTasks',{limit:200})});
 const skip=preference.data?.settings.skipConfirmation===true;
 const remember=async(value:boolean)=>{await api('savePreference',{contextKey:confirmationKey,skipConfirmation:value});queryClient.setQueryData(['preference',confirmationKey],{settings:{skipConfirmation:value}});};
 const remove=async(node:TreeNode,rememberChoice=false)=>{if(rememberChoice)await remember(true);await api('permanentlyDeleteNode',{id:node.id,confirm:true});setConfirm(null);setDontAsk(false);await refresh();};
 const removeRecord=async(task:TrashedTaskDTO,rememberChoice=false)=>{if(rememberChoice)await remember(true);await api('permanentlyDeleteTask',{id:task.id});setConfirmTask(null);setDontAsk(false);await records.refetch();};
 const restoreRecord=async(task:TrashedTaskDTO)=>{const restored=await api<TaskDTO&{restoredNodeIds?:string[]}>('restoreTask',{id:task.id});await refresh();await records.refetch();queryClient.setQueryData(['task',task.id],restored);invalidate();notify(restored.restoredNodeIds?.length?'已恢复记录，并一并恢复了所属文档':'已恢复记录');};
 const active=new Set(nodes.map(n=>n.id));const byId=new Map(bootstrap.nodes.map(n=>[n.id,n]));
 const path=(item:TreeNode)=>{const names:string[]=[];let p=item.parentId;const visited=new Set<string>();while(p&&!visited.has(p)){visited.add(p);const n=byId.get(p);if(!n)break;names.unshift(n.title);p=n.parentId;}return names.join(' / ')||'个人空间';};
 const items=bootstrap.nodes.filter(n=>!active.has(n.id)).filter(n=>n.title.toLowerCase().includes(search.toLowerCase())&&(type==='all'||n.kind===type));
 const deletedTasks=(records.data??[]).filter(task=>task.title.toLowerCase().includes(search.toLowerCase()));
 const autoTab=useRef(false);
 // 刚删了记录来回收站时，文件页是空的；自动切到记录页，避免以为没有删掉。
 useEffect(()=>{
  if(!open){autoTab.current=false;return;}
  if(autoTab.current||records.isFetching||!records.isSuccess)return;
  autoTab.current=true;
  if(!search&&type==='all')setTab(items.length===0&&deletedTasks.length>0?'records':'files');
 },[open,records.isSuccess,records.isFetching,search,type,items.length,deletedTasks.length]);
 return <><Modal wide open={open} onOpenChange={onOpenChange} title="回收站">
  <div className="trash-tabs" role="tablist" aria-label="回收站类型切换">
   <button role="tab" aria-selected={tab==='files'} className={tab==='files'?'selected':''} onClick={()=>{autoTab.current=true;setTab('files');}}>文件</button>
   <button role="tab" aria-selected={tab==='records'} className={tab==='records'?'selected':''} onClick={()=>{autoTab.current=true;setTab('records');}}>记录{deletedTasks.length?` · ${deletedTasks.length}`:''}</button>
  </div>
  <div className="trash-filters"><input aria-label="搜索回收站" placeholder="搜索" value={search} onChange={e=>setSearch(e.target.value)}/>{tab==='files'&&<select aria-label="回收站类型" value={type} onChange={e=>setType(e.target.value)}><option value="all">所有类型</option><option value="document">文档</option><option value="folder">文件夹</option></select>}{skip&&<button className="button subtle" disabled={pending} onClick={()=>void run(()=>remember(false))}>恢复删除确认</button>}</div>
  {tab==='files'?<div className="trash-results">{items.map(node=><div className="trash-card-row" key={node.id}><div><strong>{node.title||'未命名'}</strong><small>{path(node)}</small></div><span className="spacer"/><IconButton disabled={pending} label={`恢复 ${node.title}`} onClick={()=>void run(async()=>{await api('restoreNode',{id:node.id});await refresh();})}><RotateCcw size={17}/></IconButton><IconButton disabled={pending} className="danger" label={`永久删除 ${node.title}`} onClick={()=>{if(skip)void run(()=>remove(node));else{setDontAsk(false);setConfirm(node);}}}><Trash2 size={17}/></IconButton></div>)}{!items.length&&<div className="empty-state">没有符合条件的内容</div>}</div>
  :<div className="trash-results">{records.isLoading?<div className="empty-state">加载中…</div>:deletedTasks.map(task=><div className="trash-card-row" key={task.id}><div><strong>{task.title}</strong><small>{task.recordDate??'无日期'}{task.documentTitle?` · ${task.documentTitle}`:''}{task.documentInTrash?' · 所属文档也在回收站':''}</small></div><span className="spacer"/><IconButton disabled={pending} label={`恢复 ${task.title}`} onClick={()=>void run(()=>restoreRecord(task))}><RotateCcw size={17}/></IconButton><IconButton disabled={pending} className="danger" label={`永久删除 ${task.title}`} onClick={()=>{if(skip)void run(()=>removeRecord(task));else{setDontAsk(false);setConfirmTask(task);}}}><Trash2 size={17}/></IconButton></div>)}{!deletedTasks.length&&!records.isLoading&&<div className="empty-state">回收站里没有记录</div>}</div>}
 </Modal>
 <Modal open={!!confirm} onOpenChange={value=>{if(!value&&!pending)setConfirm(null);}} title="永久删除" size="compact"><Field label="此操作无法恢复"><p>永久删除“{confirm?.title}”{confirm?.kind==='folder'?'及其中的全部文件夹和文档':''}？其他来源使用的事项将保留。</p></Field><footer className="modal-footer permanent-delete-footer"><label className="delete-confirm-choice" title="以后永久删除文档或文件夹时不再弹出确认"><input type="checkbox" checked={dontAsk} disabled={pending} onChange={e=>setDontAsk(e.target.checked)}/>不再提示</label><button className="button" disabled={pending} onClick={()=>setConfirm(null)}>取消</button><button className="button danger" disabled={pending} onClick={()=>{if(confirm)void run(()=>remove(confirm,dontAsk));}}>永久删除</button></footer></Modal>
 <Modal open={!!confirmTask} onOpenChange={value=>{if(!value&&!pending)setConfirmTask(null);}} title="永久删除记录" size="compact"><p className="detail-help">永久删除“{confirmTask?.title}”及其用时、评论与撤销历史，文档中的引用会一并移除。此操作无法恢复。</p><footer className="modal-footer"><button className="button" disabled={pending} onClick={()=>setConfirmTask(null)}>取消</button><button className="button danger" disabled={pending} onClick={()=>{if(confirmTask)void run(()=>removeRecord(confirmTask));}}>永久删除</button></footer></Modal></>;
}
