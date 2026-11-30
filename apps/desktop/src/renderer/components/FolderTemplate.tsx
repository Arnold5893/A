import { useState } from 'react';
import type { TreeNode } from '../../../../../packages/contracts/index.js';
import { api, useApp } from '../lib/api';
type Folder=NonNullable<TreeNode['folder']>;
export function FolderTemplate({node,onChange}:{node:TreeNode;onChange:(folder:Folder)=>void}){
 const {bootstrap,refresh,notify}=useApp();const [pending,setPending]=useState(false);
 const save=async(patch:Record<string,unknown>)=>{if(pending)return;setPending(true);try{const folder=await api<Folder>('folderSettings',{id:node.id,...patch});onChange(folder);await refresh();}catch(error){notify((error as Error).message);}finally{setPending(false);}};
 return<><label className="switch-row"><input type="checkbox" disabled={pending} checked={node.folder?.templateEnabled??false} onChange={e=>void save({templateEnabled:e.target.checked})}/><span>启用默认模板</span></label><div className="separator"/>{[{id:'',name:'无模板'},...bootstrap.templates].map(template=><button key={template.id} type="button" disabled={pending} className={`menu-item ${(node.folder?.defaultTemplateId??'')===template.id?'selected':''}`} aria-pressed={(node.folder?.defaultTemplateId??'')===template.id} title={template.name} onClick={()=>void save({defaultTemplateId:template.id||null,templateEnabled:!!template.id})}>{template.name}</button>)}</>;
}
