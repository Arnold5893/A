import { app, safeStorage } from 'electron';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { operations, type Operation, type UserDTO } from '../../../../packages/contracts/index.js';
import { fetchService } from './fetch-service.js';
let token:string|null=null;let user:UserDTO|null=null;
let serverUrl='http://localhost:3001';
const configPath=()=>join(app.getPath('userData'),'config.json');
const sessionPath=()=>join(app.getPath('userData'),`session-${serverKey()}.bin`);
export const serverKey=()=>createHash('sha256').update(serverUrl).digest('hex').slice(0,20);
export const currentUser=()=>user;
export const config=()=>({serverUrl});
export async function initializeTransport(){try{const config=JSON.parse(await readFile(configPath(),'utf8'));serverUrl=validateServer(config.serverUrl);}catch{/* first launch */}if((await safeStorage.isAsyncEncryptionAvailable()))try{const decrypted=await safeStorage.decryptStringAsync(await readFile(sessionPath()));token=decrypted.result;if(decrypted.shouldReEncrypt)await writeFile(sessionPath(),await safeStorage.encryptStringAsync(token));}catch{/* no remembered session */}}
function validateServer(value:string){const url=new URL(value);if(url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('服务地址只包含协议和主机');if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new Error('远程服务必须使用 HTTPS');return url.origin;}
async function clearSession(){token=null;user=null;await rm(sessionPath(),{force:true});}
export async function configure(value:string){const next=validateServer(value);if(next!==serverUrl){await logout();serverUrl=next;await mkdir(app.getPath('userData'),{recursive:true});await writeFile(configPath(),JSON.stringify({serverUrl}));}}
async function fetchApi(path:string,method:string,body?:unknown){
  const response=await fetchService(`${serverUrl}${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),Origin:serverUrl,...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});
  const payload=await response.json() as {data?:unknown;error?:{message?:string;code?:string};message?:string;requestId?:string};
  if(!response.ok){if(response.status===401)await clearSession();const message=payload.error?.message??payload.message??`请求失败 (${response.status})`;throw new Error(message+(response.status>=500&&payload.requestId?`（请求 ${payload.requestId}）`:''));}
  const next=response.headers.get('set-auth-token');if(next){token=next;if((await safeStorage.isAsyncEncryptionAvailable())){await mkdir(app.getPath('userData'),{recursive:true});await writeFile(sessionPath(),await safeStorage.encryptStringAsync(next));}}
  return payload;
}
export async function session(){
  try {
    const result=await fetchApi('/api/auth/get-session','GET') as unknown as {user:UserDTO}|null;
    user=result?.user??null;
    if(user)return user;
    if(!['localhost','127.0.0.1','[::1]'].includes(new URL(serverUrl).hostname))return null;
    // Device credentials remain in Electron's encrypted storage, never in the renderer.
    if(!await safeStorage.isAsyncEncryptionAvailable())throw new Error('系统加密存储不可用，无法打开本地空间');
    const path=join(app.getPath('userData'),`local-identity-${serverKey()}.bin`);
    let credentials:{email:string;password:string};
    let existing=false;
    try {
      const encrypted=await readFile(path);
      credentials=JSON.parse((await safeStorage.decryptStringAsync(encrypted)).result);
      existing=true;
    }catch(error){
      if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      credentials={email:`device-${randomUUID()}@local.invalid`,password:randomUUID()+randomUUID()};
      await mkdir(app.getPath('userData'),{recursive:true});
      await writeFile(path,await safeStorage.encryptStringAsync(JSON.stringify(credentials)));
    }
    if(existing){
      try{return await login({...credentials,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,register:false});}
      catch(error){if(!String((error as Error).message).match(/Invalid email or password|INVALID_EMAIL_OR_PASSWORD/i))throw error;}
    }
    return await login({...credentials,name:'本地空间',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,register:true});
  }catch(error){
    const cause=(error as Error & {cause?:{code?:string}}).cause;
    if(cause?.code==='ECONNREFUSED'||(error as Error).message==='fetch failed')
      throw new Error('无法连接本地服务。请关闭开发窗口后重新运行 pnpm dev:desktop，它会自动启动数据库和 API。远程服务请检查服务地址。');
    throw error;
  }
}
export async function login(input:{email:string;password:string;name?:string;timezone:string;register:boolean}){const {register,...credentials}=input;const response=await fetchApi(register?'/api/auth/sign-up/email':'/api/auth/sign-in/email','POST',credentials)as unknown as{user:UserDTO};user=response.user;return user;}
export async function logout(){try{if(token)await fetchApi('/api/auth/sign-out','POST',{});}finally{await clearSession();}}
export async function request(operation:Operation,input:Record<string,unknown>={}){
  if(!Object.hasOwn(operations,operation))throw new Error('不允许的操作');
  const [method,pattern]=operations[operation];const rest={...input};const path=pattern.replace(/:([A-Za-z]+)/g,(_match,key:string)=>{const value=rest[key];if(typeof value!=='string'||value.length>200||!value)throw new Error('请求标识不合法');delete rest[key];return encodeURIComponent(value);});
  const suffix=method==='GET'&&Object.keys(rest).length?'?'+new URLSearchParams(Object.entries(rest).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>[k,String(v)])).toString():'';
  const payload=await fetchApi(`/api/v1${path}${suffix}`,method,method==='GET'||method==='DELETE'?undefined:rest);
  return payload;
}
