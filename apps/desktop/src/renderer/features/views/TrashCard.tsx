import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {RotateCcw,Trash2} from 'lucide-react';
import type {TreeNode} from '../../../../../../packages/contracts/index.js';
import {api,useAction,useApp,queryClient} from '../../lib/api';
import {Field,IconButton,Modal} from '../../components/ui';
const confirmationKey='trash-permanent-delete';
export function TrashCard({open,onOpenChange}:{open:boolean;onOpenChange:(value:boolean)=>void}){
 const {bootstrap,nodes,refresh}=useApp();const {run,pending}=useAction();
 const [search,setSearch]=useState(''),[type,setType]=useState('all'),[confirm,setConfirm]=useState<TreeNode|null>(null),[dontAsk,setDontAsk]=useState(false);
 const preference=useQuery({queryKey:['preference',confirmationKey],enabled:open,queryFn:()=>api<{settings:{skipConfirmation?:boolean}}|null>('preference',{contextKey:confirmationKey})});
 const skip=preference.data?.settings.skipConfirmation===true;
 const remember=async(value:boolean)=>{await api('savePreference',{contextKey:confirmationKey,skipConfirmation:value});queryClient.setQueryData(['preference',confirmationKey],{settings:{skipConfirmation:value}});};
 const remove=async(node:TreeNode,rememberChoice=false)=>{if(rememberChoice)await remember(true);await api('permanentlyDeleteNode',{id:node.id,confirm:true});setConfirm(null);setDontAsk(false);await refresh();};
 const active=new Set(nodes.map(n=>n.id));const byId=new Map(bootstrap.nodes.map(n=>[n.id,n]));
 const path=(item:TreeNode)=>{const names:string[]=[];let p=item.parentId;const visited=new Set<string>();while(p&&!visited.has(p)){visited.add(p);const n=byId.get(p);if(!n)break;names.unshift(n.title);p=n.parentId;}return names.join(' / ')||'个人空间';};
 const items=bootstrap.nodes.filter(n=>!active.has(n.id)).filter(n=>n.title.toLowerCase().includes(search.toLowerCase())&&(type==='all'||n.kind===type));
 return <><Modal wide open={open} onOpenChange={onOpenChange} title="回收站"><div className="trash-filters"><input aria-label="搜索回收站" placeholder="搜索" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="回收站类型" value={type} onChange={e=>setType(e.target.value)}><option value="all">所有类型</option><option value="document">文档</option><option value="folder">文件夹</option></select>{skip&&<button className="button subtle" disabled={pending} onClick={()=>void run(()=>remember(false))}>恢复删除确认</button>}</div><div className="trash-results">{items.map(n=><div className="trash-card-row" key={n.id}><div><strong>{n.title||'未命名'}</strong><small>{path(n)}</small></div><span className="spacer"/><IconButton disabled={pending} label={`恢复 ${n.title}`} onClick={()=>void run(async()=>{await api('restoreNode',{id:n.id});await refresh();})}><RotateCcw size={17}/></IconButton><IconButton disabled={pending} className="danger" label={`永久删除 ${n.title}`} onClick={()=>{if(skip)void run(()=>remove(n));else{setDontAsk(false);setConfirm(n);}}}><Trash2 size={17}/></IconButton></div>)}{!items.length&&<div className="empty-state">没有符合条件的内容</div>}</div></Modal>
 <Modal open={!!confirm} onOpenChange={value=>{if(!value&&!pending)setConfirm(null);}} title="永久删除" size="compact"><Field label="此操作无法恢复"><p>永久删除“{confirm?.title}”{confirm?.kind==='folder'?'及其中的全部文件夹和文档':''}？其他来源使用的事项将保留。</p></Field><footer className="modal-footer permanent-delete-footer"><label className="delete-confirm-choice" title="以后永久删除文档或文件夹时不再弹出确认"><input type="checkbox" checked={dontAsk} disabled={pending} onChange={e=>setDontAsk(e.target.checked)}/>不再提示</label><button className="button" disabled={pending} onClick={()=>setConfirm(null)}>取消</button><button className="button danger" disabled={pending} onClick={()=>{if(confirm)void run(()=>remove(confirm,dontAsk));}}>永久删除</button></footer></Modal></>;
}
