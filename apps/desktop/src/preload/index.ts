import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../../../../packages/contracts/index.js';
import {userFacingError} from '../../../../packages/contracts/user-error.js';
const invoke=async(operation:string,input?:unknown)=>{try{const result=await ipcRenderer.invoke('a-desktop',operation,input);if(operation==='cloud.status'&&result?.error)result.error=userFacingError(result.error);return result;}catch(error){throw new Error(userFacingError(error));}};
let closeFlushHandler:(()=>Promise<void>)|null=null;
ipcRenderer.on('a-desktop:flush-before-close',(_event,requestId:unknown)=>{
 if(typeof requestId!=='string')return;
 void (async()=>{try{await closeFlushHandler?.();ipcRenderer.send('a-desktop:flush-before-close-result',requestId,null);}catch(error){ipcRenderer.send('a-desktop:flush-before-close-result',requestId,error instanceof Error?error.message:String(error));}})();
});
const bridge={session:()=>invoke('session'),login:input=>invoke('login',input),logout:()=>invoke('logout'),request:(operation,input)=>invoke('request',{operation,input:input??{}}),draft:{read:id=>invoke('draft.read',id),write:(id,value)=>invoke('draft.write',{id,value}),clear:id=>invoke('draft.clear',id)},imports:{selectFiles:()=>invoke('imports.selectFiles'),start:input=>invoke('imports.start',input),status:()=>invoke('imports.status'),retry:(id,encoding)=>invoke('imports.retry',{id,encoding}),cancel:()=>invoke('imports.cancel')},exportFile:(format,documentId)=>invoke('exportFile',{format,documentId}),editClipboard:action=>invoke('editClipboard',action)} as Bridge;
bridge.cloud={status:()=>invoke('cloud.status'),sendCode:email=>invoke('cloud.sendCode',email),verifyCode:(email,otp)=>invoke('cloud.verifyCode',{email,otp}),start:(takeover=false,replaceCloud=false)=>invoke('cloud.start',{takeover,replaceCloud}),sync:()=>invoke('cloud.sync'),spaces:()=>invoke('cloud.spaces'),activate:workspaceId=>invoke('cloud.activate',workspaceId),unbind:workspaceId=>invoke('cloud.unbind',workspaceId)};
bridge.workspace={status:()=>invoke('workspace.status'),backup:()=>invoke('workspace.backup'),exportBackup:()=>invoke('workspace.exportBackup'),chooseBackupDirectory:()=>invoke('workspace.backupDirectory'),restore:replace=>invoke('workspace.restore',replace??false)};
bridge.app={info:()=>invoke('app.info')};
bridge.updates={status:()=>invoke('updates.status'),check:()=>invoke('updates.check'),install:()=>invoke('updates.install')};
bridge.lifecycle={setCloseFlushHandler:handler=>{closeFlushHandler=handler;}};
contextBridge.exposeInMainWorld('aDesktop',bridge);
