import { useState } from 'react';
import type { TreeNode, NodeConnections as ConnectionState } from '../../../../../packages/contracts/index.js';
import { api, invalidate, useApp } from '../lib/api';
export function NodeConnections({node,onChange}:{node:TreeNode;onChange:(state:ConnectionState,id:string)=>void}){
 const {refresh,notify}=useApp();const [pending,setPending]=useState(false);const state=node.connections;
 const save=async(patch:Record<string,unknown>)=>{if(pending)return;setPending(true);try{const value=await api<ConnectionState>('nodeConnections',{id:node.id,...patch});onChange(value,node.id);await refresh();invalidate();if(patch.calendar===true)notify('已连接日历；无日期待办可在“未安排日期”查看');}catch(error){notify((error as Error).message);}finally{setPending(false);}};
 return<><div className="separator"/>{([['calendar','连接日历'],['records','连接总记录']]as const).map(([key,label])=><button key={key} type="button" className={`menu-item document-toggle ${state?.[key]?'selected':''}`} aria-pressed={state?.[key]??false} disabled={pending} onClick={()=>void save({[key]:!state?.[key]})}>{label}</button>)}{state&&(state.calendarOverride!==null||state.recordsOverride!==null)&&<button type="button" className="menu-item" disabled={pending} onClick={()=>void save({calendar:null,records:null})}>{node.parentId?'恢复继承':'恢复默认'}</button>}<div className="separator"/></>;
}
