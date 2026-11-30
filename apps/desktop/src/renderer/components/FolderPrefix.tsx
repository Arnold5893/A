import { useRef } from 'react';
import type { TreeNode } from '../../../../../packages/contracts/index.js';
import { api, useApp } from '../lib/api';
import { LiveInput } from './LiveInput';
type Folder=NonNullable<TreeNode['folder']>;
export function FolderPrefix({node,onChange}:{node:TreeNode;onChange:(folder:Folder)=>void}){
 const {refresh,notify}=useApp();const writes=useRef<Promise<unknown>>(Promise.resolve());
 const save=(patch:Record<string,unknown>)=>{const operation=writes.current.catch(()=>{}).then(async()=>{const folder=await api<Folder>('folderSettings',{id:node.id,...patch});onChange(folder);await refresh();});writes.current=operation;return operation;};
 const choose=(prefixMode:string)=>{if(node.folder?.prefixMode!==prefixMode)void save({prefixMode}).catch(e=>notify(e.message));};
 return<>{([['none','无'],['date','日期']]as const).map(([mode,label])=><button type="button" key={mode} className={`menu-item ${node.folder?.prefixMode===mode?'selected':''}`} aria-pressed={node.folder?.prefixMode===mode} onClick={()=>choose(mode)}>{label}</button>)}{(['custom','date-custom']as const).map(mode=><div key={mode} role="menuitemradio" aria-label={mode==='custom'?'自定义':'日期加自定义'} aria-checked={node.folder?.prefixMode===mode} className={`prefix-option ${node.folder?.prefixMode===mode?'selected':''}`} onClick={()=>choose(mode)}>{mode==='date-custom'&&<span>日期＋</span>}<LiveInput aria-label={mode==='custom'?'自定义前缀':'日期加自定义前缀'} placeholder="自定义" value={node.folder?.prefixText??''} onFocus={()=>choose(mode)} onSave={prefixText=>save({prefixMode:mode,prefixText})} onError={e=>notify(e.message)}/></div>)}</>;
}
