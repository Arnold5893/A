import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Modal } from '../../components/ui';

export interface VisibilityColumn { id: string; name: string; visible: boolean; fixed?: boolean }

/**
 * 表格的显隐面板。
 *
 * 「隐藏」只作用于表格列，详情页照旧显示；要连详情页一起去掉请用列菜单里的「删除」。
 * 因此这里只改 `visibility`，不碰 `deletedColumns`，两者的状态互不影响。
 */
export function PropertyVisibilityDialog({open,onOpenChange,columns,onChange}:{open:boolean;onOpenChange:(open:boolean)=>void;columns:VisibilityColumn[];onChange:(patch:Record<string,boolean>)=>void}){
 const [search,setSearch]=useState('');
 const matching=columns.filter(column=>column.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 const setAll=(visible:boolean)=>onChange(Object.fromEntries(columns.map(column=>[column.id,column.fixed?true:visible])));
 return <Modal open={open} onOpenChange={onOpenChange} title="属性是否可见" size="compact" className="property-visibility">
  <p className="detail-help">隐藏只影响表格，详情页仍会显示；要彻底去掉请用「删除」。</p>
  <input aria-label="搜索属性" placeholder="搜索属性…" value={search} onChange={event=>setSearch(event.target.value)}/>
  <div className="property-visibility-options">
   {[true,false].map(visible=>{const rows=matching.filter(column=>column.visible===visible);return rows.length?<section key={String(visible)}>
    <div className="property-visibility-heading"><span>{visible?'在表格中显示':'在表格中隐藏'}</span><button type="button" onClick={()=>setAll(!visible)}>{visible?'全部隐藏':'全部显示'}</button></div>
    {rows.map(column=><button type="button" className="property-visibility-row" key={column.id} aria-label={`${visible?'隐藏':'显示'}属性：${column.name}`} disabled={column.fixed} onClick={()=>onChange({[column.id]:!visible})}><span>{column.name}</span>{visible?<Eye size={17}/>:<EyeOff size={17}/>}</button>)}
   </section>:null;})}
   {!matching.length&&<p className="muted">未找到属性</p>}
  </div>
 </Modal>;
}
