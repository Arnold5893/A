import { setTimeout as delay } from 'node:timers/promises';

export async function fetchService(url:string,init:RequestInit,timeoutMs?:number):Promise<Response>{
 const readable=(init.method??'GET')==='GET';const deadline=Date.now()+(timeoutMs??(readable?12000:20000));
 for(let attempt=0;;attempt++){
  try{
   const response=await fetch(url,{...init,signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))});
   if(!readable||![502,503,504].includes(response.status)||attempt>=7||Date.now()>=deadline)return response;
   await response.body?.cancel();
  }catch(error){
   if(!readable||attempt>=7||Date.now()>=deadline){
    const network=error instanceof TypeError||(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name));
    if(!network)throw error;
    throw new Error(readable?'无法连接服务，请确认本地开发进程仍在运行，然后重试。':'连接中断，本次操作结果尚未确认，请恢复连接后检查内容再重试。',{cause:error});
   }
   if(!(error instanceof TypeError)&&!(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name)))throw error;
  }
  await delay(Math.min(250*(attempt+1),1250,Math.max(0,deadline-Date.now())));
 }
}
