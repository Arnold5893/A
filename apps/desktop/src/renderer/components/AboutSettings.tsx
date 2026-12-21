import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {RefreshCw} from 'lucide-react';
import {userFacingError} from '../../../../../packages/contracts/user-error.js';
import {bridge,flushAllChanges} from '../lib/api';

function updateMessage(phase:string,version:string|null,progress:number|null,error:string|null,lastCheckedAt:string|null,disabledReason:string|null){
  if(phase==='disabled')return disabledReason??'当前版本不支持自动更新。';
  if(phase==='checking')return '正在检查更新…';
  if(phase==='downloading')return `正在下载新版本${version?` ${version}`:''}${progress===null?'…':`… ${progress}%`}`;
  if(phase==='ready')return `新版本${version?` ${version}`:''} 已下载，将在下次正常退出时自动安装。`;
  if(phase==='error')return `检查更新失败：${error??'请稍后重试。'}`;
  if(lastCheckedAt)return '当前已是最新版本。';
  return '自动更新已开启，将在启动后检查新版本。';
}

export function AboutSettings(){
  const info=useQuery({queryKey:['app-info'],queryFn:()=>bridge().app.info(),staleTime:Infinity});
  const update=useQuery({queryKey:['update-state'],queryFn:()=>bridge().updates.status(),refetchInterval:1000});
  const [pending,setPending]=useState<'check'|'install'|''>('');
  const [error,setError]=useState('');
  const state=update.data;
  const canCheck=!!state&&['idle','error'].includes(state.phase);
  const updateReady=!!state&&state.phase==='ready';
  const check=async()=>{
    setPending('check');setError('');
    try{await bridge().updates.check();await update.refetch();}
    catch(e){setError(userFacingError(e));}
    finally{setPending('');}
  };
  const install=async()=>{
    setPending('install');setError('');
    try{await flushAllChanges();await bridge().updates.install();}
    catch(e){setError(userFacingError(e));setPending('');}
  };
  return <div className="settings-section about-settings">
    <h3>A · 每日计划与记录</h3>
    <p className="settings-description">桌面版 {info.data?.version??'读取中…'}</p>
    <h3>自动更新</h3>
    <p className="settings-description">{state?updateMessage(state.phase,state.availableVersion,state.progressPercent,state.error,state.lastCheckedAt,state.disabledReason):'正在读取自动更新状态…'}</p>
    {state&&state.phase!=='disabled'&&<p className="muted">支持 Windows x64 安装版。更新包由 GitHub Releases 提供，退出应用时会自动安装已经下载的更新。</p>}
    <div className="row">
      <button className="button" disabled={!canCheck||!!pending} onClick={()=>void check()}><RefreshCw size={15} className={pending==='check'?'spinning':''}/>{pending==='check'?'正在检查':'检查更新'}</button>
      {updateReady&&<button className="button primary" disabled={!!pending} onClick={()=>void install()}>{pending==='install'?'正在重启':'立即重启更新'}</button>}
    </div>
    {(error||update.error||info.error)&&<p role="alert" className="error">{userFacingError(error||update.error||info.error)}</p>}
  </div>;
}
