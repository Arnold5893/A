import {useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {LogOut,RefreshCw,UserRound} from 'lucide-react';
import {bridge,useApp} from '../lib/api';
import {userFacingError} from '../../../../../packages/contracts/user-error.js';
import {Field,Modal} from './ui';
import {SharingMembers} from './SharingMembers';

export function CloudAccess({publishing=false,children}:{publishing?:boolean;children?:ReactNode}){
 const ctx=useApp();const [server,setServer]=useState('');const [email,setEmail]=useState('');const [otp,setOTP]=useState('');const [sent,setSent]=useState(false);const [pending,setPending]=useState(false);const [error,setError]=useState('');const [exitOpen,setExitOpen]=useState(false);
 const query=useQuery({queryKey:['cloud-status'],queryFn:()=>bridge().cloud.status(),refetchInterval:15000});const state=query.data;
 const localSpaceId=ctx.bootstrap.user.id;
 const spaces=useQuery({queryKey:['cloud-spaces'],queryFn:()=>bridge().cloud.spaces(),enabled:!!state?.user&&publishing,refetchInterval:30000});
 const run=async(fn:()=>Promise<unknown>)=>{setPending(true);setError('');try{await fn();await query.refetch();await spaces.refetch();await ctx.refresh();}catch(e){setError(userFacingError(e));}finally{setPending(false);}};
 const status=state?.paused?'本机共享更新已暂停':state?.error?'已保存本地，等待共享服务恢复':state?.pending?'已保存本地，待更新共享':state?.lastPublished?'上次更新 · '+new Date(state.lastPublished).toLocaleString():state?.enabled?'待更新共享':'尚未开启共享发布';
 const bound=spaces.data?.spaces??[];
 return <div className="cloud-access">{!state?.user?<section className="cloud-login"><p className="muted">本地使用无需账号，登录后可共享或访问他人的记录。</p>
 <Field label="共享服务地址"><input type="url" placeholder="https://share.example.com" value={server||state?.serverUrl||''} onChange={e=>setServer(e.target.value)}/></Field>
 <Field label="共享登录邮箱"><input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></Field>
 <div className="cloud-login-actions"><button className="button" disabled={pending||!email} onClick={()=>void run(async()=>{await bridge().configure(server||state?.serverUrl||'');await bridge().cloud.sendCode(email);setSent(true);})}>{sent?'重新发送验证码':'发送验证码'}</button></div>
 {sent&&<><Field label="邮箱验证码"><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOTP(e.target.value)}/></Field><div className="cloud-login-actions"><button className="button primary" disabled={pending||!/^\d{6}$/.test(otp)} onClick={()=>void run(()=>bridge().cloud.verifyCode(email,otp))}>验证并登录</button></div></>}
 </section>:<>
 <section className="cloud-account" aria-label="共享账号"><span className="cloud-account-avatar" aria-hidden="true"><UserRound size={20}/></span><div className="cloud-account-info"><span className="cloud-account-label">共享账号</span><strong>{state.user.email}</strong>{(publishing||state.enabled)&&<p role="status">{status}</p>}</div>
 {publishing&&(!state.enabled||state.paused)?<button className="button primary" disabled={pending} onClick={()=>void run(()=>bridge().cloud.start())}>开启 / 恢复共享发布</button>:state.enabled&&<button className="button" disabled={pending||state.paused} onClick={()=>void run(()=>bridge().cloud.sync())}><RefreshCw size={15} className={pending?'spinning':''}/>{pending?'正在更新':'更新共享'}</button>}</section>
 {publishing&&(!state.enabled||state.paused)&&<div className="cloud-publish-options"><p className="muted">开启后自动更新整份总记录和必要附件，私人文档正文及本地评论不上传。</p><details><summary>发布设备选项</summary><p className="muted">每个空间仅允许一台电脑发布更新；同账号的其他空间互不影响。</p><button className="button" disabled={pending} onClick={()=>{if(window.confirm('将此电脑设为唯一发布设备？其他电脑将不能继续发布此空间。'))void run(()=>bridge().cloud.start(true));}}>接管发布设备</button></details></div>}
 {publishing&&bound.length>0&&<section className="cloud-spaces" aria-label="共享空间"><div className="sharing-section-head"><h3>共享空间</h3><span className="count-label">{bound.length}</span><span className="spacer"/></div><p className="sharing-note">同一账号可以保留多个空间快照，接收者只看到标记为「当前共享」的那一份；把旧空间设为当前共享即可恢复它的内容。</p>{bound.map(space=><div className="share-person" key={space.workspaceId}><div className="sharing-member-info"><strong>{space.workspaceId===localSpaceId?'本机空间':'历史空间'}</strong><small>{space.active?'当前共享':'未共享'} · 版本 {space.revision} · {new Date(space.updatedAt).toLocaleString()}</small></div>{!space.active&&<button className="button" disabled={pending} onClick={()=>void run(()=>bridge().cloud.activate(space.workspaceId))}>设为共享内容</button>}<button className="button" disabled={pending} onClick={()=>{const local=space.workspaceId===localSpaceId;if(window.confirm(local?'解除本机空间的共享绑定？解除后接收者将看不到共享内容，本机可重新开启；本机记录不受影响。':'解除这个历史空间的绑定？该空间的共享快照会被删除，无法恢复。'))void run(()=>bridge().cloud.unbind(space.workspaceId));}}>解除绑定</button></div>)}</section>}
 {state.enabled&&<SharingMembers canManage={!state.paused}/>}
 {state.pendingRevocations>0&&<p role="status" className="cloud-notice">{state.pendingRevocations} 个撤销请求待联网生效</p>}
 {children}
 <footer className="cloud-session-actions"><button className="button" disabled={pending} onClick={()=>setExitOpen(true)}><LogOut size={15}/>退出共享账号</button></footer>
 <Modal open={exitOpen} onOpenChange={setExitOpen} title="退出共享账号？" size="compact"><p className="cloud-confirm-copy">仅退出本机账号，并停止本机继续上传。已发布内容仍保留在服务器，已有成员仍可访问并评论。若要停止他人访问，请取消退出，先在共享成员列表中撤销权限。本地记录不会删除。</p><footer className="modal-footer"><button className="button" disabled={pending} onClick={()=>setExitOpen(false)}>取消</button><button className="button primary" disabled={pending} onClick={()=>void run(async()=>{await bridge().logout();setExitOpen(false);})}>退出账号</button></footer></Modal>
 </>}
 {error.includes('云端版本更新')&&<button className="button danger" onClick={()=>{if(window.confirm('确认使用当前空间的记录替换云端共享副本？接收者将看到当前空间内容，云端较新的内容将被替换。'))void run(()=>bridge().cloud.start(false,true));}}>用当前空间替换云端共享副本</button>}
 {(error||state?.error||query.error)&&<p role="alert" className="error">{userFacingError(error||state?.error||query.error)}</p>}</div>;
}
