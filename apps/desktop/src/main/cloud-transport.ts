import {app,safeStorage} from 'electron';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {operations,type Operation,type UserDTO,type BootstrapDTO,type CloudStatus,type SharedSpaceBinding} from '../../../../packages/contracts/index.js';
import {fetchService} from './fetch-service.js';
import {local,openLocal} from './local/client.js';
// 共享服务地址随安装包固化，用户端不提供配置入口；开发与测试用 A_SHARE_URL 或 config.json 覆盖。
const DEFAULT_SHARE_SERVER='https://8.160.176.41';
let token:string|null=null;let user:UserDTO|null=null;let cloudUser:UserDTO|null=null;let serverUrl='';let deviceId='';
let sharedWithMe:BootstrapDTO['sharedWithMe']=[];let error:string|null=null;let lastPublished:string|null=null;let lastBootstrapAt=0;
let enabled=false;let busy=false;let failures=0;let retryAt=0;
let identityEpoch=0;let credentialWrites:Promise<void>=Promise.resolve();
type Binding={accountId:string;server:string;workspaceId:string;deviceId:string;instance:string;generation:string;revision:number};
const configPath=()=>join(app.getPath('userData'),'config.json');
const sessionPath=()=>join(app.getPath('userData'),`cloud-session-${serverKey()}.bin`);
export const serverKey=()=>createHash('sha256').update(serverUrl).digest('hex').slice(0,20);
export const currentUser=()=>user;
function validateServer(value:string){if(!value)return '';const url=new URL(value);if(url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('服务地址只包含协议和主机');if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new Error('远程服务必须使用 HTTPS');return url.origin;}
async function resolveServer(){if(app.isPackaged)return validateServer(DEFAULT_SHARE_SERVER);const override=process.env.A_SHARE_URL?.trim();if(override)return validateServer(override);try{return validateServer(JSON.parse(await readFile(configPath(),'utf8')).serverUrl??'')||validateServer(DEFAULT_SHARE_SERVER);}catch{return validateServer(DEFAULT_SHARE_SERVER);}}
async function remember(){const epoch=identityEpoch,credential=token,path=sessionPath(),profile=cloudUser;const job=credentialWrites.catch(()=>{}).then(async()=>{if(!credential||epoch!==identityEpoch||!await safeStorage.isAsyncEncryptionAvailable())return;const encrypted=await safeStorage.encryptStringAsync(JSON.stringify({token:credential,user:profile}));if(epoch===identityEpoch)await writeFile(path,encrypted);});credentialWrites=job;await job;}
async function forgetSession(path:string){const job=credentialWrites.catch(()=>{}).then(()=>rm(path,{force:true}));credentialWrites=job;await job;}
async function loadSession(){token=null;cloudUser=null;try{if(serverUrl&&await safeStorage.isAsyncEncryptionAvailable()){const saved=JSON.parse((await safeStorage.decryptStringAsync(await readFile(sessionPath()))).result);token=saved.token;cloudUser=saved.user;}}catch{/* no cloud login */}}
export async function initializeTransport(){
 await mkdir(app.getPath('userData'),{recursive:true});await openLocal(join(app.getPath('userData'),'local'));
 user=await local<UserDTO>('user');serverUrl=await resolveServer();
 const path=join(app.getPath('userData'),'publisher-device.json');try{deviceId=JSON.parse(await readFile(path,'utf8')).id;}catch{deviceId=randomUUID();await writeFile(path,JSON.stringify({id:deviceId}));}
 await loadSession();enabled=(await local<string|null>('meta.get',{key:'cloudEnabled'}))==='true';
 const timer=setInterval(()=>{if(Date.now()>=retryAt){if(enabled)void synchronize().catch(()=>{});else if(cloudUser)void cloudBootstrap().catch(e=>{error=(e as Error).message;retryAt=Date.now()+30000;});}},15000);timer.unref();
 if(enabled)void synchronize().catch(()=>{});else if(cloudUser)void cloudBootstrap().catch(()=>{});
}
export async function configure(value:string){if(app.isPackaged)throw new Error('共享服务地址随安装包固定，不能修改');const next=validateServer(value);if(next!==serverUrl){await logout();serverUrl=next;await writeFile(configPath(),JSON.stringify({serverUrl}));await loadSession();}}
export async function session(){user=await local<UserDTO>('user');return user;}
async function cloudFetch(path:string,method:string,body?:unknown){
 if(!serverUrl)throw new Error('共享服务地址缺失，请重新安装应用');
 const epoch=identityEpoch;
 const response=await fetchService(`${serverUrl}${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),Origin:serverUrl,...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'},path==='/api/v1/publisher/snapshot'?240000:/^\/api\/v1\/shared\/[^/]+\/tasks\//.test(path)?60000:undefined);
 const payload=await response.json() as {data?:unknown;error?:{message?:string;code?:string};message?:string;token?:string;user?:UserDTO};
 if(epoch!==identityEpoch)throw new Error('共享会话已变更，本次响应已忽略');
 if(!response.ok){if(response.status===401){identityEpoch++;token=null;cloudUser=null;await forgetSession(sessionPath());}const e=new Error(payload.error?.message??payload.message??`共享服务暂时不可用 (${response.status})`);if(response.status===409)await local('meta.set',{key:'sharingPaused',value:'true'});throw e;}
 const next=response.headers.get('set-auth-token')??payload.token;if(next){token=next;if(payload.user)cloudUser=payload.user;await remember();}
 return payload;
}
async function cloudRequest(operation:Operation,input:Record<string,unknown>={}){
 const [method,pattern]=operations[operation];const rest={...input};const path=pattern.replace(/:([A-Za-z]+)/g,(_m,key:string)=>{const value=rest[key];if(typeof value!=='string'||!value||value.length>200)throw new Error('请求标识不合法');delete rest[key];return encodeURIComponent(value);});
 delete rest.scope;const suffix=method==='GET'&&Object.keys(rest).length?'?'+new URLSearchParams(Object.entries(rest).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>[k,String(v)])).toString():'';
 return cloudFetch(`/api/v1${path}${suffix}`,method,method==='GET'||method==='DELETE'?undefined:rest);
}
async function cloudBootstrap(){const before=JSON.stringify([cloudUser,sharedWithMe]);const result=await cloudRequest('cloudBootstrap') as {data:{user:UserDTO;sharedWithMe:BootstrapDTO['sharedWithMe']}};cloudUser=result.data.user;sharedWithMe=result.data.sharedWithMe;if(before!==JSON.stringify([cloudUser,sharedWithMe]))await remember();}
export async function login(input:{email:string;password:string;name?:string;timezone:string;register:boolean}){identityEpoch++;const result=await cloudFetch(input.register?'/api/auth/sign-up/email':'/api/auth/sign-in/email','POST',input) as unknown as {user:UserDTO};cloudUser=result.user;await remember();return result.user;}
export async function sendCode(email:string){await cloudFetch('/api/auth/email-otp/send-verification-otp','POST',{email,type:'sign-in'});}
export async function verifyCode(email:string,otp:string){identityEpoch++;await cloudFetch('/api/auth/sign-in/email-otp','POST',{email,otp,name:email.split('@')[0],timezone:user?.timezone??'Asia/Shanghai'});await cloudBootstrap();error=null;}
export async function logout(){identityEpoch++;const path=sessionPath(),previousToken=token,previousServer=serverUrl;enabled=false;token=null;cloudUser=null;sharedWithMe=[];error=null;const forgotten=forgetSession(path);if(previousToken&&previousServer)void fetchService(`${previousServer}/api/auth/sign-out`,{method:'POST',headers:{Origin:previousServer,Authorization:`Bearer ${previousToken}`},redirect:'error'},2000).catch(()=>{});await local('meta.set',{key:'cloudEnabled',value:'false'});await local('meta.set',{key:'sharingPaused',value:'true'});await forgotten;}
export async function cloudStatus():Promise<CloudStatus>{const paused=(await local('meta.get',{key:'sharingPaused'}))==='true';const raw=await local<string|null>('meta.get',{key:'binding'});const binding=raw?JSON.parse(raw) as Binding:null;const pending=enabled&&!paused&&(!binding||binding.revision<await local<number>('revision'));const revocations=cloudUser?JSON.parse(await local<string|null>('meta.get',{key:`revocations:${serverKey()}:${cloudUser.id}`})??'[]') as string[]:[];return {user:cloudUser,enabled,paused,pending,pendingRevocations:revocations.length,lastPublished,error};}
export async function startSharing(takeover=false,replaceCloud=false){
 if(busy)throw new Error('共享正在更新，请稍后再试');
 if(!cloudUser)throw new Error('请先使用邮箱验证码登录共享服务');
 const space=(await local<UserDTO>('user')).id;
 const current=await cloudRequest('publisherState') as {data:{publisher:{workspaceId:string;revision:number}|null;spaces?:{workspaceId:string;revision:number}[]}};
 const snapshot=await local<{revision:number}>('projection');
 // 多空间后按本机空间定位既有绑定；旧服务端只有 publisher，保持兼容。
 const existing=current.data.spaces?.find(item=>item.workspaceId===space)??(current.data.publisher?.workspaceId===space?current.data.publisher:null);
 if(existing&&existing.revision>snapshot.revision&&!replaceCloud)throw new Error('云端版本更新：请先核对恢复内容，再明确选择替换云端共享副本');
 const result=await cloudRequest('bindPublisher',{workspaceId:space,deviceId,takeover,activate:true}) as {data:{instance:string;generation:string}};
 const binding:Binding={accountId:cloudUser.id,server:serverKey(),workspaceId:space,deviceId,...result.data,revision:-1};
 await local('meta.set',{key:'binding',value:JSON.stringify(binding)});await local('meta.set',{key:'sharingPaused',value:'false'});await local('meta.set',{key:'cloudEnabled',value:'true'});enabled=true;retryAt=0;await synchronize();
}
export async function synchronize(){
 if(busy||!enabled)return;busy=true;
 const epoch=identityEpoch;
 try{
  if((await local('meta.get',{key:'sharingPaused'}))==='true')return;
  if(!token||!cloudUser)throw new Error('共享需要重新登录；本地数据仍可正常使用');
  const raw=await local<string|null>('meta.get',{key:'binding'});if(!raw)throw new Error('请先开启共享');const binding=JSON.parse(raw) as Binding;
  if(binding.accountId!==cloudUser.id||binding.server!==serverKey()||binding.deviceId!==deviceId){await local('meta.set',{key:'sharingPaused',value:'true'});throw new Error('共享账号或发布设备已变化，请重新确认共享');}
  const state=await cloudRequest('publisherState') as {data:{instance:string;publisher:{workspaceId:string;deviceId:string;generation:string;revision:number;active:boolean}|null;spaces?:{workspaceId:string;deviceId:string;generation:string;revision:number;active:boolean}[]}};
  // 只核对本机绑定的那个空间；同账号下其他空间的绑定不应阻断本机发布。
  const own=(state.data.spaces?state.data.spaces.find(item=>item.workspaceId===binding.workspaceId):state.data.publisher?.workspaceId===binding.workspaceId?state.data.publisher:null)??null;
  if(!own){await local('meta.set',{key:'sharingPaused',value:'true'});throw new Error('此空间的共享绑定已解除；请重新开启共享');}
  if(state.data.instance!==binding.instance||own.generation!==binding.generation||own.deviceId!==deviceId){await local('meta.set',{key:'sharingPaused',value:'true'});throw new Error('服务数据或发布绑定已变化，请核对后重新开启共享');}
  if(!own.active){await local('meta.set',{key:'sharingPaused',value:'true'});throw new Error('该账号当前的共享内容已切换到另一个空间；请先在设置中切换回本空间');}
  const revocationKey=`revocations:${binding.server}:${binding.accountId}`;
  const revocations=JSON.parse(await local<string|null>('meta.get',{key:revocationKey})??'[]') as string[];
  while(revocations.length){await cloudRequest('revokeShare',{id:revocations[0]});revocations.shift();await local('meta.set',{key:revocationKey,value:JSON.stringify(revocations)});}
  const revision=await local<number>('revision');
  if(own.revision>revision){await local('meta.set',{key:'sharingPaused',value:'true'});throw new Error('服务器版本比本地新，已暂停覆盖；请核对恢复来源');}
  let published=false;
  if(own.revision!==revision){const snapshot=await local<{revision:number;workspaceId:string;tasks:unknown[];fields:unknown[]}>('projection');await cloudRequest('publishSnapshot',{deviceId,generation:binding.generation,snapshot});binding.revision=snapshot.revision;published=true;}else binding.revision=revision;
  if(epoch!==identityEpoch)return;
  const nextBinding=JSON.stringify(binding);if(nextBinding!==raw)await local('meta.set',{key:'binding',value:nextBinding});
  // 没有新发布时不必每 15 秒重新拉取账号资料/重写加密会话文件；资料变化仍定期刷新。
  if(published||Date.now()-lastBootstrapAt>300000){lastBootstrapAt=Date.now();await cloudBootstrap();}
  if(published)lastPublished=new Date().toISOString();error=null;failures=0;retryAt=0;
 }catch(e){if(epoch===identityEpoch){error=(e as Error).message;retryAt=Date.now()+Math.min(300000,15000*2**Math.min(failures++,5));}throw e;}finally{busy=false;}
}
export async function spaces():Promise<{spaces:SharedSpaceBinding[];activeWorkspaceId:string|null}>{
 if(!cloudUser)return {spaces:[],activeWorkspaceId:null};
 const state=await cloudRequest('publisherState') as {data:{publisher:{workspaceId:string}|null;spaces?:SharedSpaceBinding[];activeWorkspaceId?:string|null}};
 return {spaces:state.data.spaces??[],activeWorkspaceId:state.data.activeWorkspaceId??state.data.publisher?.workspaceId??null};
}
// 切换账号当前共享的空间：本机空间被切回时恢复自动发布，切到其他空间则暂停本机上传。
export async function activateSpace(workspaceId:string){
 if(!cloudUser)throw new Error('请先使用邮箱验证码登录共享服务');
 await cloudRequest('activateSpace',{workspaceId});
 const localSpace=(await local<UserDTO>('user')).id;
 const raw=await local<string|null>('meta.get',{key:'binding'});const binding=raw?JSON.parse(raw) as Binding|null:null;
 if(workspaceId===localSpace&&binding?.workspaceId===workspaceId){
  await local('meta.set',{key:'sharingPaused',value:'false'});await local('meta.set',{key:'cloudEnabled',value:'true'});enabled=true;retryAt=0;error=null;await synchronize();
 }else{
  enabled=false;await local('meta.set',{key:'cloudEnabled',value:'false'});await local('meta.set',{key:'sharingPaused',value:'true'});
 }
 await cloudBootstrap().catch(()=>{});
}
export async function unbindSpace(workspaceId:string){
 if(!cloudUser)throw new Error('请先使用邮箱验证码登录共享服务');
 await cloudRequest('unbindSpace',{workspaceId});
 const raw=await local<string|null>('meta.get',{key:'binding'});const binding=raw?JSON.parse(raw) as Binding|null:null;
 if(binding?.workspaceId===workspaceId){
  enabled=false;error=null;await local('meta.set',{key:'binding',value:'null'});await local('meta.set',{key:'cloudEnabled',value:'false'});await local('meta.set',{key:'sharingPaused',value:'true'});
 }
 await cloudBootstrap().catch(()=>{});
}

const remote=new Set<Operation>(['shares','share','revokeShare','sharedFields','sharedRecords','sharedTask','cloudBootstrap','publisherState','bindPublisher','publishSnapshot','activateSpace','unbindSpace']);
export async function request(operation:Operation,input:Record<string,unknown>={}){
 if(!Object.hasOwn(operations,operation))throw new Error('不允许的操作');
 if(remote.has(operation)||input.scope==='shared'){
  if(!cloudUser)throw new Error('请先登录共享服务；本地空间无需登录');
  if(input.scope==='shared'&&!['comments','comment','editComment','deleteComment'].includes(operation))throw new Error('该操作不属于共享讨论');
  if(operation==='revokeShare'){
   const key=`revocations:${serverKey()}:${cloudUser.id}`;const pending=JSON.parse(await local<string|null>('meta.get',{key})??'[]') as string[];const id=String(input.id);if(!pending.includes(id))pending.push(id);await local('meta.set',{key,value:JSON.stringify(pending)});
   try{const result=await cloudRequest(operation,input);await local('meta.set',{key,value:JSON.stringify(pending.filter(item=>item!==id))});return result;}catch(e){error=`撤销待联网生效：${(e as Error).message}`;return {data:{pending:true}};}
  }
  if(operation==='share'){if(!enabled||(await local('meta.get',{key:'sharingPaused'}))==='true')throw new Error('请先确认并开启共享发布');await synchronize();}
  return cloudRequest(operation,input);
 }
 if(operation==='export')return {data:JSON.parse(await local<string>('export'))};
 const result=await local<{data:unknown}>('request',{operation,input});
 if(operation==='bootstrap'){const boot=result.data as BootstrapDTO;boot.cloudUser=cloudUser;boot.sharedWithMe=sharedWithMe;}
 return result;
}
