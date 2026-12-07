import { sortDirections, type PropertyKind } from '../../../../../../packages/records/sorting.js';
import { useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { AlignLeft, ArrowDownUp, CalendarDays, CircleDot, List, SquareCheck, Type } from 'lucide-react';
import { IconButton } from '../../components/ui';

export function RecordSortMenu({columns,selected,desc,manual=false,onSelect,onDirection,onClear}:{columns:{id:string;name:string;type:PropertyKind}[];selected?:string;desc:boolean;manual?:boolean;onSelect:(id:string)=>void;onDirection:(desc:boolean)=>void;onClear:()=>void}){
 const [search,setSearch]=useState('');const input=useRef<HTMLInputElement>(null);
 const icons={title:Type,date:CalendarDays,checkbox:SquareCheck,relation:CircleDot,multi:List};
 const active=columns.find(column=>column.id===selected);const directions=active?sortDirections(active.type):null;
 const matching=columns.filter(column=>column.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 return <Popover.Root onOpenChange={open=>{if(open)setSearch('');}}><Popover.Trigger asChild><IconButton label="排序" active={!!selected||manual}><ArrowDownUp size={17}/></IconButton></Popover.Trigger><Popover.Portal><Popover.Content className="popover menu record-sort-menu" align="end" sideOffset={6} aria-label="排序方式" onOpenAutoFocus={event=>{event.preventDefault();input.current?.focus();}}>
  <input ref={input} aria-label="搜索排序属性" placeholder="排序方式…" value={search} onChange={event=>setSearch(event.target.value)}/>
  <div className="record-sort-options">{matching.map(column=>{const Icon=icons[column.type as keyof typeof icons]??AlignLeft;return <button key={column.id} type="button" className={`menu-item ${selected===column.id?'selected':''}`} aria-pressed={selected===column.id} onClick={()=>onSelect(column.id)}><Icon size={17}/><span>{column.name}</span></button>;})}{!matching.length&&<p className="menu-label">未找到属性</p>}</div>
  {directions&&<div className="record-sort-directions" aria-label="排序方向">{directions.map((label,index)=><button type="button" key={label} className={`menu-item ${desc===(index===1)?'selected':''}`} aria-pressed={desc===(index===1)} onClick={()=>onDirection(index===1)}>{label}</button>)}</div>}
  {(selected||manual)&&<><div className="separator"/><Popover.Close asChild><button type="button" className="menu-item" onClick={onClear}>恢复时间顺序</button></Popover.Close></>}
 </Popover.Content></Popover.Portal></Popover.Root>;
}
