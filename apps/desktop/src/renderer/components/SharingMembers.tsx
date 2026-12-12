import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Plus} from 'lucide-react';
import {api,useAction} from '../lib/api';
import {Field,LoadState,Modal} from './ui';

type Member={id:string;user:{name:string;email:string}};
// 共享成员在总记录弹窗和设置里共用同一份列表与操作。
export function SharingMembers({canManage}:{canManage:boolean}){
 const {run,pending}=useAction();
 const [email,setEmail]=useState('');const [adding,setAdding]=useState(false);const [revoking,setRevoking]=useState<Member|null>(null);
 const query=useQuery({queryKey:['shares'],queryFn:()=>api<Member[]>('shares')});
 return <section className="sharing-members" aria-label="共享成员">
  <div className="sharing-section-head"><h3>共享成员</h3><span className="count-label">{query.data?.length??0}</span><span className="spacer"/><button className="button primary" disabled={!canManage||pending} onClick={()=>setAdding(true)}><Plus size={15}/>添加成员</button></div>
  <p className="sharing-note">可查看整份总记录并评论，关联资料仅显示名称。</p>
  {query.isLoading?<LoadState/>:query.error?<LoadState error={query.error} retry={()=>void query.refetch()}/>:!query.data?.length?<p className="sharing-empty">还没有共享成员</p>:query.data.map(member=><div className="share-person" key={member.id}><span className="avatar">{member.user.name.slice(0,1)}</span><div className="sharing-member-info"><strong>{member.user.email}</strong><small>查看与评论</small></div><button className="button" disabled={pending||!canManage} onClick={()=>setRevoking(member)}>撤销访问</button></div>)}
  <Modal open={adding} onOpenChange={setAdding} title="添加共享成员" size="compact"><form onSubmit={e=>{e.preventDefault();void run(async()=>{await api('share',{email:email.trim()});setEmail('');setAdding(false);await query.refetch();});}}><p className="cloud-confirm-copy">通过对方已验证登录的邮箱添加。</p><Field label="邮箱"><input autoFocus type="email" aria-label="朋友的注册邮箱" placeholder="name@example.com" value={email} onChange={e=>setEmail(e.target.value)} required/></Field><p className="sharing-note">可查看整份总记录并评论，关联资料仅显示名称。</p><footer className="modal-footer"><button type="button" className="button" disabled={pending} onClick={()=>setAdding(false)}>取消</button><button className="button primary" disabled={pending||!canManage}>添加成员</button></footer></form></Modal>
  <Modal open={!!revoking} onOpenChange={value=>{if(!value)setRevoking(null);}} title="撤销访问？" size="compact"><p className="sharing-target">{revoking?.user.email}</p><p className="cloud-confirm-copy">对方将无法继续查看这份总记录或发表评论，需要恢复时可重新添加。</p><footer className="modal-footer"><button className="button" disabled={pending} onClick={()=>setRevoking(null)}>取消</button><button className="button danger" disabled={pending} onClick={()=>void run(async()=>{if(!revoking)return;await api('revokeShare',{id:revoking.id});setRevoking(null);await query.refetch();})}>撤销访问</button></footer></Modal>
 </section>;
}
