import { useQuery } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { FileText, Folder as FolderIcon } from 'lucide-react';
import type { TreeNode } from '../../../../../../packages/contracts/index.js';
import { api, useApp } from '../../lib/api';
export function FolderPreview({node}:{node:TreeNode}){
 const {bootstrap}=useApp();
 const query=useQuery({queryKey:['preview',node.id],queryFn:()=>api<{text:string;planDate:string|null;createdAt:string}>('documentPreview',{id:node.id}),enabled:node.kind==='document',staleTime:30000});
 const date=node.planDate??query.data?.planDate??(query.data?.createdAt?formatInTimeZone(query.data.createdAt,bootstrap.user.timezone,'yyyy-MM-dd'):null);
 return <><div className="gallery-preview">{node.kind==='folder'?<span className="preview-empty"><FolderIcon size={28} strokeWidth={1}/></span>:query.data?.text||<span className="preview-empty"><FileText size={28} strokeWidth={1}/></span>}</div><div className="gallery-info"><strong data-tooltip-overflow="" title={node.title||'未命名'}>{node.kind==='folder'?<FolderIcon size={16}/>:<FileText size={16}/>}<span className="gallery-title">{node.title||'未命名'}</span></strong><small>{date??''}</small></div></>;
}
