import { useEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, ChevronUp, Clock, GripVertical, MoreHorizontal, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import type { HabitDTO } from '../../../../../../packages/contracts/index.js';
import { today } from '../../../../../../packages/date/index.js';
import { api, invalidate, useAction, useApp } from '../../lib/api';
import { IconButton } from '../../components/ui';
import { LiveInput } from '../../components/LiveInput';
import '../../habits-card.css';

const weekdays = [{day:1,label:'一'},{day:2,label:'二'},{day:3,label:'三'},{day:4,label:'四'},{day:5,label:'五'},{day:6,label:'六'},{day:0,label:'日'}];
function repeatSummary(habit:HabitDTO) {
 const days=habit.daysOfWeek??[0,1,2,3,4,5,6];
 if(days.length===7)return '每天';
 if(days.length===5&&[1,2,3,4,5].every(day=>days.includes(day)))return '工作日';
 if(days.length===2&&days.includes(0)&&days.includes(6))return '周末';
 return '每周'+weekdays.filter(item=>days.includes(item.day)).map(item=>item.label).join('、');
}

function TargetMinutes({habit,save}:{habit:HabitDTO;save:(minutes:number)=>Promise<void>}) {
 const [text,setText]=useState(String(habit.targetMinutes??30)),[error,setError]=useState('');
 const {run,pending}=useAction();
 useEffect(()=>setText(String(habit.targetMinutes??30)),[habit.targetMinutes]);
 const commit=()=>{const value=Number(text);if(!text.trim()||!Number.isFinite(value)||value<1){setError('目标时长至少为 1 分钟');return;}setError('');if(value!==habit.targetMinutes)void run(()=>save(value));};
 return <div className="hcm-duration">
  <label htmlFor={'habit-target-'+habit.id}><Clock size={15}/>每日目标</label>
  <div className="hcm-minute-control"><input id={'habit-target-'+habit.id} aria-label="每日目标分钟" type="number" min="1" step="1" value={text} disabled={pending} onChange={event=>{setText(event.target.value);setError('');}} onBlur={commit} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();event.currentTarget.blur();}}}/><span>分钟／天</span></div>
  {error&&<p className="hcm-error" role="alert">{error}</p>}
  <p>按当天分段用时累计，达到目标自动完成。修改目标影响之后生成的记录，历史用时保持不变。</p>
 </div>;
}

function DeleteConfirmation({habit,confirm,cancel}:{habit:HabitDTO;confirm:(purge:boolean)=>Promise<void>;cancel:()=>void}) {
 const [purge,setPurge]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div className="hcm-delete" role="group" aria-label={'删除习惯确认 '+habit.title}>
  <p>删除「{habit.title}」？默认保留已有打卡和用时记录。</p>
  <label><input type="checkbox" checked={purge} disabled={busy} onChange={event=>setPurge(event.target.checked)}/>同时删除该习惯的历史记录</label>
  {purge&&<p className="hcm-error">该习惯的历史事项和分段用时将从日历、总记录中移除。</p>}
  {error&&<p className="hcm-error" role="alert">{error}</p>}
  <div className="hcm-delete-actions"><button type="button" disabled={busy} onClick={cancel}>取消</button><button type="button" className="danger" disabled={busy} onClick={async()=>{setBusy(true);try{await confirm(purge);}catch(error){setError((error as Error).message);}finally{setBusy(false);}}}>{busy?'删除中…':'删除'}</button></div>
 </div>;
}

function HabitCardRow({habit,expanded,deleting,onExpand,onDelete,onCancelDelete,update,remove}:{habit:HabitDTO;expanded:boolean;deleting:boolean;onExpand:()=>void;onDelete:()=>void;onCancelDelete:()=>void;update:(id:string,patch:Record<string,unknown>)=>Promise<void>;remove:(id:string,purge:boolean)=>Promise<void>}) {
 const {notify}=useApp(),{run,pending}=useAction();
 const [tag,setTag]=useState('');
 const editorRef=useRef<HTMLElement>(null);
 const focusName=useRef(false);
 const {attributes,listeners,setNodeRef,transform,transition,isDragging}=useSortable({id:habit.id});
 const days=habit.daysOfWeek??[0,1,2,3,4,5,6],summary=repeatSummary(habit);
 const edit=()=>{focusName.current=true;if(!expanded)onExpand();};
 const toggle=()=>void run(()=>update(habit.id,{enabled:!habit.enabled}));
 const addTag=()=>{const name=tag.trim();if(!name)return;if(habit.tags.includes(name)){setTag('');return;}void run(async()=>{await update(habit.id,{tags:[...habit.tags,name]});setTag('');});};
 return <article ref={setNodeRef} data-habit-id={habit.id} style={{transform:CSS.Transform.toString(transform),transition}} className={`hcm-habit ${expanded?'is-expanded':''} ${habit.enabled?'':'is-disabled'} ${isDragging?'is-dragging':''}`}>
  <div className="hcm-row">
   <button type="button" className="hcm-grip" aria-label={'拖动排序 '+habit.title} {...attributes} {...listeners}><GripVertical size={13}/></button>
   <button type="button" role="checkbox" aria-checked={habit.enabled} aria-label={'启用 '+habit.title} className={`hcm-check ${habit.enabled?'is-checked':''}`} disabled={pending} onClick={toggle}>{habit.enabled&&<Check size={16}/>}</button>
   <button type="button" className="hcm-name" aria-expanded={expanded} title={habit.title} onClick={onExpand}>{habit.title}</button>
   <span className="hcm-meta" title={habit.enabled?(habit.kind==='duration'?`每日目标 ${habit.targetMinutes??30} 分钟 · ${summary}`:summary):'已停用'}>{habit.enabled?(habit.kind==='duration'?`${habit.targetMinutes??30} 分钟 · ${summary}`:summary):'已停用'}</span>
   <Popover.Root><Popover.Trigger asChild><IconButton className="hcm-more" label={'更多操作 '+habit.title}><MoreHorizontal size={18}/></IconButton></Popover.Trigger><Popover.Portal><Popover.Content className="popover menu hcm-menu" sideOffset={6} align="end" onCloseAutoFocus={event=>{if(focusName.current){event.preventDefault();focusName.current=false;requestAnimationFrame(()=>editorRef.current?.querySelector<HTMLInputElement>('.hcm-title-input')?.focus({preventScroll:true}));}}}>
    <Popover.Close asChild><button type="button" className="menu-item" onClick={edit}><Pencil size={14}/>编辑习惯</button></Popover.Close>
    <Popover.Close asChild><button type="button" className="menu-item" disabled={pending} onClick={toggle}><Power size={14}/>{habit.enabled?'停用习惯':'启用习惯'}</button></Popover.Close>
    <div className="separator"/><Popover.Close asChild><button type="button" className="menu-item danger" onClick={onDelete}><Trash2 size={14}/>删除习惯</button></Popover.Close>
   </Popover.Content></Popover.Portal></Popover.Root>
  </div>
  {deleting?<DeleteConfirmation habit={habit} confirm={purge=>remove(habit.id,purge)} cancel={onCancelDelete}/>:expanded&&<section ref={editorRef} className="hcm-editor" aria-label={'编辑习惯 '+habit.title}>
   <LiveInput className="hcm-title-input" aria-label="习惯名称" maxLength={500} value={habit.title} onSave={title=>{if(!title.trim())return Promise.reject(new Error('习惯名称不能为空'));return update(habit.id,{title:title.trim()});}} onError={error=>notify(error.message)} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();event.currentTarget.blur();}}}/>
   <div className="hcm-field"><div className="hcm-label">完成方式</div><div className="hcm-segment" role="group" aria-label="完成方式">{(['check','duration']as const).map(kind=><button type="button" key={kind} aria-pressed={habit.kind===kind} disabled={pending} className={habit.kind===kind?'selected':''} onClick={()=>void run(()=>update(habit.id,{kind,...(kind==='duration'&&!habit.targetMinutes?{targetMinutes:30}:{})}))}>{kind==='check'?'完成打卡':'累计时长'}</button>)}</div></div>
   {habit.kind==='duration'&&<TargetMinutes habit={habit} save={targetMinutes=>update(habit.id,{targetMinutes})}/>}
   <div className="hcm-field"><div className="hcm-label"><span>重复</span><small>{summary}</small></div><div className="hcm-week">{weekdays.map(({day,label})=><button type="button" key={day} aria-label={'星期'+label} aria-pressed={days.includes(day)} className={days.includes(day)?'selected':''} disabled={pending} onClick={()=>{const next=days.includes(day)?days.filter(value=>value!==day):[...days,day];if(!next.length){notify('至少保留一个重复日');return;}void run(()=>update(habit.id,{daysOfWeek:next.sort((a,b)=>a-b)}));}}>{label}</button>)}</div></div>
   <div className="hcm-tags"><label htmlFor={'habit-tags-'+habit.id}>标签</label><div>{habit.tags.map(name=><span className="hcm-tag" key={name}>{name}<button type="button" disabled={pending} aria-label={'移除标签 '+name} onClick={()=>void run(()=>update(habit.id,{tags:habit.tags.filter(value=>value!==name)}))}><X size={11}/></button></span>)}<input id={'habit-tags-'+habit.id} aria-label={'添加标签 '+habit.title} placeholder="添加标签" value={tag} maxLength={100} disabled={pending} onChange={event=>setTag(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();addTag();}}}/></div></div>
  </section>}
 </article>;
}

export function HabitsView(){
 const {bootstrap,refresh,notify}=useApp(),{run,pending}=useAction();
 const [active,setActive]=useState<string|null>(()=>bootstrap.habits[0]?.id??null),[deleting,setDeleting]=useState<string|null>(null);
 const [adding,setAdding]=useState(false),[name,setName]=useState(''),[saving,setSaving]=useState(0);
 const [order,setOrder]=useState<string[]|null>(null);
 const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:5}}));
 const habits=order?[...bootstrap.habits].sort((a,b)=>{const x=order.indexOf(a.id),y=order.indexOf(b.id);return(x<0?1e9:x)-(y<0?1e9:y);}):bootstrap.habits;
 const update=async(id:string,patch:Record<string,unknown>)=>{setSaving(count=>count+1);try{await api('updateHabit',{id,...patch});await refresh();invalidate();}finally{setSaving(count=>count-1);}};
 const remove=async(id:string,purge:boolean)=>{await update(id,{deleted:true,purge});setDeleting(null);if(active===id)setActive(null);notify(purge?'习惯及其历史记录已删除':'习惯已删除，历史记录保留');};
 const openCreate=()=>{setAdding(true);setName('');setActive(null);setDeleting(null);};
 const create=async()=>{if(!name.trim())return;const habit=await api<HabitDTO>('createHabit',{title:name.trim(),kind:'check',enabled:true,targetMinutes:null,activeFrom:today(bootstrap.user.timezone),daysOfWeek:[0,1,2,3,4,5,6],tags:[]});await refresh();invalidate();setAdding(false);setName('');setActive(habit.id);notify('习惯已创建');};
 const reorder=async(event:DragEndEvent)=>{if(!event.over||event.active.id===event.over.id)return;const ids=habits.map(h=>h.id),next=arrayMove(ids,ids.indexOf(String(event.active.id)),ids.indexOf(String(event.over.id)));setOrder(next);try{await api('reorderHabits',{order:next});await refresh();}catch(error){setOrder(null);notify((error as Error).message);}};
 return <div className="habit-manager">
  <div className="hcm-list" onContextMenu={event=>{if(!(event.target as Element).closest('input,button')){event.preventDefault();openCreate();}}}>
   {!habits.length&&<p className="hcm-empty">还没有习惯，点击下方新建。</p>}
   <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={event=>void reorder(event)}><SortableContext items={habits.map(h=>h.id)} strategy={verticalListSortingStrategy}>
    {habits.map(habit=><HabitCardRow key={habit.id} habit={habit} expanded={active===habit.id} deleting={deleting===habit.id} update={update} remove={remove} onExpand={()=>{setActive(active===habit.id?null:habit.id);setDeleting(null);}} onDelete={()=>{setDeleting(habit.id);setActive(null);}} onCancelDelete={()=>setDeleting(null)}/>)}
   </SortableContext></DndContext>
   {adding?<form className="hcm-add-form" onSubmit={event=>{event.preventDefault();void run(create);}}><input autoFocus aria-label="新习惯名称" placeholder="习惯名称" maxLength={500} required value={name} disabled={pending} onChange={event=>setName(event.target.value)}/><button type="submit" className="hcm-primary" disabled={pending||!name.trim()}>{pending?'创建中…':'创建'}</button><button type="button" className="hcm-cancel" disabled={pending} onClick={()=>setAdding(false)}>取消</button></form>:<button type="button" className="hcm-add" onClick={openCreate}><Plus size={20}/>新建习惯</button>}
  </div>
  <footer className="hcm-footer"><span role="status">{saving?'保存中…':`${habits.filter(h=>h.enabled).length} 个已启用 · 共 ${habits.length} 个习惯`}</span><button type="button" aria-label="收起习惯设置" onClick={()=>{setActive(null);setDeleting(null);setAdding(false);}}><ChevronUp size={16}/></button></footer>
 </div>;
}
