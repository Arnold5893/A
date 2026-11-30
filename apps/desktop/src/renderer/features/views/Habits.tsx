import { useState } from 'react';
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { api, invalidate, useAction, useApp } from '../../lib/api';
import { Modal, Menu, Field } from '../../components/ui';
import { LiveInput } from '../../components/LiveInput';
import { ContextCard, type CardPoint } from '../../components/ContextCard';
import { today } from '../../../../../../packages/date/index.js';
import { Plus, Clock, Check, MoreHorizontal, Trash2, GripVertical } from 'lucide-react';

type HabitRow = { id: string; title: string; kind: string; targetMinutes: number | null; enabled: boolean; tags: string[] };

/** 删除确认：习惯本身会被移除，历史打卡记录可选择是否一并清理。 */
function DeleteHabitDialog({habit, onClose, onConfirm}:{habit:HabitRow|null; onClose:()=>void; onConfirm:(purge:boolean)=>Promise<void>}){
 const [purge,setPurge]=useState(false);const [busy,setBusy]=useState(false);
 const close=()=>{setPurge(false);onClose();};
 return <Modal open={!!habit} onOpenChange={v=>{if(!v)close();}} title="删除习惯">
  <p className="habit-delete-lead">确定删除习惯「<strong>{habit?.title||''}</strong>」吗？</p>
  <p className="muted habit-delete-note">删除后该习惯不再出现在每日计划中。</p>
  <label className="habit-delete-option"><input type="checkbox" checked={purge} onChange={e=>setPurge(e.target.checked)}/><span>同时删除总记录中该习惯的历史打卡记录</span></label>
  {purge&&<p className="muted habit-delete-warn">勾选后，该习惯已产生的全部打卡记录会从总记录与日历中移除，不可恢复。</p>}
  <footer className="modal-footer">
   <button className="button" onClick={close} disabled={busy}>取消</button>
   <button className="button danger-button" disabled={busy} onClick={async()=>{setBusy(true);try{await onConfirm(purge);}finally{setBusy(false);close();}}}>{busy?'删除中…':'删除'}</button>
  </footer>
 </Modal>;
}

/** 单行习惯：可拖拽排序（grip 手柄），保留启用开关、改名、类型/标签/删除。 */
function HabitRowDisplay({h, update, onDeleteRequest, sortable}:{
  h: HabitRow;
  update:(id:string, patch:Record<string,unknown>)=>Promise<void>;
  onDeleteRequest:(h:HabitRow)=>void;
  sortable:boolean;
}){
 const {notify}=useApp();const {run}=useAction();
 const {attributes,listeners,setNodeRef,transform,transition,isDragging}=useSortable({id:h.id,disabled:!sortable});
 return <div ref={setNodeRef} style={{transform:CSS.Transform.toString(transform),transition}} className={`habit-definition ${h.enabled?'':'is-disabled'} ${isDragging?'is-dragging':''}`}>
  <button className="habit-grip" aria-label={`拖动排序 ${h.title}`} {...attributes} {...listeners} title="拖动排序"><GripVertical size={14}/></button>
  <input type="checkbox" checked={h.enabled} aria-label={`启用 ${h.title}`} onChange={e=>void run(()=>update(h.id,{enabled:e.target.checked}))}/>
  <LiveInput className="habit-name" aria-label="习惯名称" value={h.title} onSave={title=>update(h.id,{title})} onError={e=>notify(e.message)}/>
  <span className={`habit-type ${h.kind==='duration'?'is-duration':''}`}>{h.kind==='duration'?<><Clock size={13}/>{h.targetMinutes??30} 分钟</>:<><Check size={13}/>打卡</>}</span>
  {h.tags.length>0&&<span className="habit-tags">{h.tags.map(t=><span className="tag" key={t}>{t}</span>)}</span>}
  <Menu className="habit-menu-pop" trigger={<button className="button subtle habit-menu" aria-label={`更多操作 ${h.title}`}><MoreHorizontal size={16}/></button>}>
   <div className="habit-menu-head"><strong>{h.title||'未命名习惯'}</strong><small>修改后立即保存</small></div>
   <div className="separator"/>
   <div className="habit-field"><span>完成方式</span><div className="habit-segmented">{(['check','duration'] as const).map(k=><button key={k} className={h.kind===k?'selected':''} onClick={()=>void run(()=>update(h.id,{kind:k,...(k==='duration'&&!h.targetMinutes?{targetMinutes:30}:{})}))}>{k==='check'?'完成打卡':'累计时长'}</button>)}</div></div>
   {h.kind==='duration'&&<div className="habit-field"><span>目标分钟</span><input type="number" min="1" aria-label="目标分钟" defaultValue={h.targetMinutes??30} onBlur={e=>{const n=Number(e.target.value);if(Number.isFinite(n)&&n>=1)void run(()=>update(h.id,{targetMinutes:n}));}}/></div>}
   <div className="habit-field"><span>标签</span><input aria-label="标签" defaultValue={h.tags.join(', ')} placeholder="逗号分隔，如：健康, 学习" onBlur={e=>void run(()=>update(h.id,{tags:e.target.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean)}))}/></div>
   <div className="separator"/>
   <button className="menu-item danger" onClick={()=>onDeleteRequest(h)}><Trash2 size={15}/>删除习惯</button>
  </Menu>
 </div>;
}

/** 习惯列表（页面与弹窗共用）。传入 onReorder 时启用拖拽排序。 */
function HabitList({className, habits, update, onDeleteRequest, onReorder, onRequestCreate}:{
  className:string;
  habits:HabitRow[];
  update:(id:string, patch:Record<string,unknown>)=>Promise<void>;
  onDeleteRequest:(h:HabitRow)=>void;
  onReorder?:(ids:string[])=>Promise<void>;
  onRequestCreate?:()=>void;
}){
 const [point,setPoint]=useState<CardPoint|null>(null);
 const [selected,setSelected]=useState<string|null>(null);
 const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:5}}));
 const drag = async (event:DragEndEvent)=>{
   if(!onReorder||!event.over||event.active.id===event.over.id)return;
   const ids=habits.map(h=>h.id);
   await onReorder(arrayMove(ids, ids.indexOf(String(event.active.id)), ids.indexOf(String(event.over.id))));
 };
 const body = habits.length===0
  ? <div className="empty-state">还没有习惯。{onRequestCreate?'点击右上角“新建习惯”开始。':'在空白处右键新建。'}</div>
  : <SortableContext items={habits.map(h=>h.id)} strategy={verticalListSortingStrategy}>
     {habits.map(h=><HabitRowDisplay key={h.id} h={h} update={update} onDeleteRequest={onDeleteRequest} sortable={!!onReorder}/>)}
    </SortableContext>;
 const selectedHabit=selected?habits.find(h=>h.id===selected):undefined;
 return <div className={className} onContextMenu={e=>{e.preventDefault();setSelected(null);setPoint({x:e.clientX,y:e.clientY});}}>
  {onReorder ? <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={e=>void drag(e)}>{body}</DndContext> : body}
  <ContextCard point={point} onClose={()=>setPoint(null)}>
   <button className="menu-item" onClick={()=>{setPoint(null);onRequestCreate?.();}}><Plus size={15}/>新建习惯</button>
   {selectedHabit&&<button className="menu-item danger" onClick={()=>{setPoint(null);onDeleteRequest(selectedHabit);}}><Trash2 size={15}/>删除习惯</button>}
  </ContextCard>
 </div>;
}

/** 设置 → 工作区 → 习惯维护：保留原弹窗入口。 */
export function HabitCard({open,onOpenChange}:{open:boolean;onOpenChange:(value:boolean)=>void}){
 const {bootstrap,refresh,notify}=useApp();const {run}=useAction();
 const [creating,setCreating]=useState(false);const [name,setName]=useState('');
 const [pending,setPending]=useState<HabitRow|null>(null);
 const update=async(id:string,patch:Record<string,unknown>)=>{await api('updateHabit',{id,...patch});await refresh();invalidate();};
 const remove=async(id:string,purge:boolean)=>{await api('updateHabit',{id,deleted:true,purge});await refresh();invalidate();notify(purge?'习惯及其打卡记录已删除':'习惯已删除，历史记录保留');};
 const create=()=>{if(!name.trim())return;void run(async()=>{await api('createHabit',{title:name.trim(),kind:'check',enabled:true,targetMinutes:null,activeFrom:today(bootstrap.user.timezone)});await refresh();invalidate();setName('');setCreating(false);});};
 return <><Modal wide open={open} onOpenChange={onOpenChange} title="习惯维护">
  <HabitList className="habit-card-content" habits={bootstrap.habits} update={update} onDeleteRequest={setPending} onRequestCreate={()=>{setName('');setCreating(true);}}/>
  <footer className="modal-footer"><button className="button" onClick={()=>{setName('');setCreating(true);}}><Plus size={15}/>新建习惯</button></footer>
 </Modal>
 <Modal open={creating} onOpenChange={setCreating} title="新建习惯">
  <form onSubmit={e=>{e.preventDefault();create();}}>
   <Field label="名称"><input autoFocus required aria-label="习惯名称" value={name} onChange={e=>setName(e.target.value)}/></Field>
   <footer className="modal-footer"><button className="button primary">创建</button></footer>
  </form>
 </Modal>
 <DeleteHabitDialog habit={pending} onClose={()=>setPending(null)} onConfirm={purge=>remove(pending!.id,purge)}/></>;
}

/** 侧栏“习惯”入口：完整增删改查 + 拖拽排序。 */
export function HabitsView(){
 const {bootstrap,refresh,notify}=useApp();const {run}=useAction();
 const [creating,setCreating]=useState(false);const [name,setName]=useState('');
 const [newKind,setNewKind]=useState<'check'|'duration'>('check');
 const [newTarget,setNewTarget]=useState(30);
 const [pending,setPending]=useState<HabitRow|null>(null);
 // 拖拽期间先用本地顺序，持久化成功后以服务端为准
 const [order,setOrder]=useState<string[]|null>(null);
 const habits=bootstrap.habits;
 const sorted=order
  ? [...habits].sort((a,b)=>{const x=order.indexOf(a.id),y=order.indexOf(b.id);return (x<0?1e9:x)-(y<0?1e9:y);})
  : habits;
 const active=habits.filter(h=>h.enabled).length;
 const update=async(id:string,patch:Record<string,unknown>)=>{await api('updateHabit',{id,...patch});await refresh();invalidate();};
 const remove=async(id:string,purge:boolean)=>{await api('updateHabit',{id,deleted:true,purge});await refresh();invalidate();notify(purge?'习惯及其打卡记录已删除':'习惯已删除，历史记录保留');};
 const reorder=async(ids:string[])=>{setOrder(ids);try{await api('reorderHabits',{order:ids});await refresh();invalidate();}catch(e){setOrder(null);notify((e as Error).message);}};
 const openCreate=()=>{setName('');setNewKind('check');setNewTarget(30);setCreating(true);};
 const create=()=>{
  if(!name.trim())return;
  void run(async()=>{
   await api('createHabit',{title:name.trim(),kind:newKind,enabled:true,targetMinutes:newKind==='duration'?newTarget:null,activeFrom:today(bootstrap.user.timezone)});
   await refresh();invalidate();setCreating(false);notify('习惯已创建');
  });
 };
 return <div className="habits-view">
  <div className="page-heading"><h1>习惯</h1><span className="spacer"/><button className="button primary" onClick={openCreate}><Plus size={15}/>新建习惯</button></div>
  <p className="muted habits-hint">共 {habits.length} 个习惯，{active} 个已启用</p>
  <HabitList className="habits-list" habits={sorted} update={update} onDeleteRequest={setPending} onReorder={reorder} onRequestCreate={openCreate}/>
  <Modal open={creating} onOpenChange={setCreating} title="新建习惯">
   <form onSubmit={e=>{e.preventDefault();create();}}>
    <Field label="名称"><input autoFocus required aria-label="习惯名称" placeholder="例如：阅读 30 分钟" value={name} onChange={e=>setName(e.target.value)}/></Field>
    <Field label="完成方式">
     <div className="habit-segmented habit-segmented-lg" role="radiogroup" aria-label="完成方式">
      {([['check','完成打卡','每天只需勾选完成'],['duration','累计时长','记录投入时长，可设目标']] as const).map(([k,label,hint])=>
       <button type="button" role="radio" aria-checked={newKind===k} key={k} className={newKind===k?'selected':''} onClick={()=>setNewKind(k)}>
        {label}
        <small>{hint}</small>
       </button>)}
     </div>
    </Field>
    {newKind==='duration'&&<Field label="目标分钟"><input type="number" min="1" aria-label="目标分钟" value={newTarget} onChange={e=>setNewTarget(Math.max(1,Number(e.target.value)||1))}/></Field>}
    <footer className="modal-footer"><button type="button" className="button" onClick={()=>setCreating(false)}>取消</button><button className="button primary">创建</button></footer>
   </form>
  </Modal>
  <DeleteHabitDialog habit={pending} onClose={()=>setPending(null)} onConfirm={purge=>remove(pending!.id,purge)}/>
 </div>;
}
