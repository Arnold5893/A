import {useQuery} from '@tanstack/react-query';
import {ArrowDown,ArrowUp,Plus,RotateCcw,Trash2} from 'lucide-react';
import type {FieldDTO} from '../../../../../../packages/contracts/index.js';
import {coreProperty,isFixedProperty} from '../../../../../../packages/records/properties.js';
import {api,invalidate,useAction} from '../../lib/api';
import {IconButton,LoadState,Modal} from '../../components/ui';

/**
 * 属性管理：顺序、改名、删除、恢复、新增都集中在这里。
 *
 * 日期与事项是记录的存在前提，不可删除；其余属性（含内置的完成、计划、用时、标签、
 * 关联资料、反思）与自建属性同等对待，删除只是从布局里移出，数据仍保留，可以随时恢复。
 */
export function PropertyManager({open,onOpenChange,fields,order,names,deletedColumns,onReorder,onRename,onDelete,onRestore,onCreate,sharedOwner}:{
 open:boolean;onOpenChange:(open:boolean)=>void;
 fields:FieldDTO[];order:string[];names:Record<string,string>;deletedColumns:string[];
 onReorder:(ids:string[])=>void;onRename:(id:string,name:string|null)=>void;onDelete:(id:string)=>void;onRestore:(id:string)=>void;onCreate:()=>void;
 sharedOwner?:string;
}){
 const {run}=useAction();
 const archived=useQuery({queryKey:['archivedFields',sharedOwner],enabled:open&&!sharedOwner,queryFn:()=>api<FieldDTO[]>('archivedFields')});
 const label=(id:string)=>names[id]??coreProperty(id)?.label??fields.find(field=>field.id===id)?.name??id;
 const move=(index:number,delta:number)=>{const next=[...order];const target=index+delta;if(target<0||target>=next.length)return;[next[index],next[target]]=[next[target],next[index]];onReorder(next);};
 // 只列仍然存在的内置属性：升级里彻底移除的属性（如进度）不该以「已删除」的名义留在列表里。
 const removedBuiltins=deletedColumns.filter(id=>!!coreProperty(id)&&!isFixedProperty(id)&&!fields.some(field=>field.id===id));
 const removedFields=(archived.data??[]).filter(field=>!fields.some(active=>active.id===field.id));

 return <Modal wide open={open} onOpenChange={onOpenChange} title="属性管理">
  <p className="detail-help">日期与事项固定不可删除，其余属性都能修改名称、删除或恢复。删除不会影响历史记录。</p>
  <div className="property-manager-list">
   {order.map((id,index)=><div className="property-manager-row" key={id}>
    <span className="property-manager-name">{label(id)}</span>
    <input key={label(id)} aria-label={`重命名 ${label(id)}`} placeholder="名称" defaultValue={label(id)} onKeyDown={event=>{if(event.key==='Enter')(event.currentTarget as HTMLInputElement).blur();}} onBlur={event=>{const value=event.target.value.trim();if(value&&value!==label(id))onRename(id,value);else if(!value)event.target.value=label(id);}}/>
    <IconButton label={`上移 ${label(id)}`} disabled={index===0} onClick={()=>move(index,-1)}><ArrowUp size={15}/></IconButton>
    <IconButton label={`下移 ${label(id)}`} disabled={index===order.length-1} onClick={()=>move(index,1)}><ArrowDown size={15}/></IconButton>
    <IconButton label={`删除属性 ${label(id)}`} disabled={isFixedProperty(id)||!!sharedOwner} onClick={()=>onDelete(id)}><Trash2 size={15}/></IconButton>
   </div>)}
   {!order.length&&<p className="detail-help">没有可用属性。</p>}
  </div>
  {!sharedOwner&&<div className="property-manager-add"><button type="button" className="button" onClick={onCreate}><Plus size={15}/>新增属性</button></div>}
  {(removedBuiltins.length>0||removedFields.length>0)&&<section className="property-manager-removed">
   <h3>已删除的属性</h3>
   {removedBuiltins.map(id=><div className="property-manager-row" key={id}><span className="property-manager-name">{label(id)}</span><span className="spacer"/><button type="button" className="button subtle" onClick={()=>onRestore(id)}><RotateCcw size={14}/>恢复</button></div>)}
   {archived.isLoading&&<LoadState/>}
   {removedFields.map(field=><div className="property-manager-row" key={field.id}><span className="property-manager-name">{field.name}</span><span className="spacer"/><button type="button" className="button subtle" onClick={()=>void run(async()=>{await api('updateField',{id:field.id,archived:false});await archived.refetch();invalidate();})}><RotateCcw size={14}/>恢复</button></div>)}
  </section>}
 </Modal>;
}
