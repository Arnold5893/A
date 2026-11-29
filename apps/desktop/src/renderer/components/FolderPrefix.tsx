import { useState } from 'react';
import type { TreeNode } from '../../../../../packages/contracts/index.js';
import { api, useApp } from '../lib/api';
import { LiveInput } from './LiveInput';
type Folder=NonNullable<TreeNode['folder']>;
export function FolderPrefix({node,onChange,onBack}:{node:TreeNode;onChange:(folder:Folder)=>void;onBack:()=>void}){
 const {refresh,notify}=useApp();const [pending,setPending]=useState(false);
 const save=async(patch:Record<string,unknown>)=>{const folder=await api<Folder>('folderSettings',{id:node.id,...patch});onChange(folder);await refresh();};
 return<><button className="menu-item" onClick={onBack}>返回</button><div className="menu-label">文件名默认前缀</div>{([['none','无'],['date','日期'],['custom','自定义'],['date-custom','日期＋自定义']]as const).map(([value,label])=><button type="button" key={value} disabled={pending} className={`menu-item ${(node.folder?.prefixMode??'none')===value?'selected':''}`} aria-pressed={(node.folder?.prefixMode??'none')===value} onClick={()=>{setPending(true);void save({prefixMode:value}).catch(e=>notify(e.message)).finally(()=>setPending(false));}}>{label}</button>)}<div className="prefix-text-field"><label htmlFor={'prefix-'+node.id}>自定义内容</label><LiveInput id={'prefix-'+node.id} aria-label="自定义前缀" value={node.folder?.prefixText??''} placeholder="直接输入" onSave={prefixText=>save({prefixText})} onError={e=>notify(e.message)}/></div></>;
}
