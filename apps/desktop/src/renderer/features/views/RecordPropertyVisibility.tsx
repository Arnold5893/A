import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Eye, EyeOff, MoreHorizontal, X } from 'lucide-react';
import { IconButton } from '../../components/ui';

export function RecordPropertyVisibility({columns,onChange}:{columns:{id:string;name:string;visible:boolean}[];onChange:(patch:Record<string,boolean>)=>void}){
 const [search,setSearch]=useState('');
 const matching=columns.filter(column=>column.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 return <Popover.Root onOpenChange={open=>{if(open)setSearch('');}}><Popover.Trigger asChild><IconButton label="属性可见性"><MoreHorizontal size={18}/></IconButton></Popover.Trigger><Popover.Portal><Popover.Content className="popover record-property-visibility" align="end" sideOffset={6} aria-label="属性可见性">
  <header><strong>属性可见性</strong><Popover.Close asChild><IconButton label="关闭属性可见性"><X size={16}/></IconButton></Popover.Close></header>
  <input aria-label="搜索属性" placeholder="搜索属性…" value={search} onChange={event=>setSearch(event.target.value)}/>
  <div className="property-visibility-options">{[true,false].map(visible=><section key={String(visible)}><div className="property-visibility-heading"><span>{visible?'在表格中显示':'在表格中隐藏'}</span><button type="button" onClick={()=>onChange(Object.fromEntries(columns.map(column=>[column.id,column.id==='title'||!visible])))}>{visible?'全部隐藏':'全部显示'}</button></div>{matching.filter(column=>column.visible===visible).map(column=><button type="button" className="property-visibility-row" key={column.id} aria-label={`${visible?'隐藏':'显示'}属性：${column.name}`} disabled={column.id==='title'} onClick={()=>onChange({[column.id]:!visible})}><span>{column.name}</span>{visible?<Eye size={17}/>:<EyeOff size={17}/>}</button>)}</section>)}
  {!matching.length&&<p className="muted">未找到属性</p>}</div>
 </Popover.Content></Popover.Portal></Popover.Root>;
}
