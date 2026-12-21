import { app, BrowserWindow, ipcMain, shell, dialog, session as electronSession } from 'electron';
import { join } from 'node:path';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import { z } from 'zod';
import { operations, type Operation, type EditorNode, type TaskDTO, type UpdateState } from '../../../../packages/contracts/index.js';
import * as transport from './transport.js';
import { expandExportViews } from './export-views.js';
import { documentMarkdown } from './export-markdown.js';
import * as imports from './imports/manager.js';
import {local,closeLocal} from './local/client.js';
import {DesktopUpdater} from './updater.js';
app.setName('A');
app.setAppUserModelId('app.a.desktop');
if(process.env.A_USER_DATA)app.setPath('userData',process.env.A_USER_DATA);
let window:BrowserWindow|null=null;let quitting=false;
let storageClosing=false;let manualUpdateInstall=false;let skipUpdateInstallOnQuit=false;
let closePrepared=false;let closeRequestPending=false;
let updateController:DesktopUpdater|null=null;
const rendererFlushRequests=new Map<string,{resolve:()=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
function unavailableUpdateState(reason='自动更新初始化失败。'):UpdateState{
  return {phase:'disabled',currentVersion:app.getVersion(),availableVersion:null,progressPercent:null,error:null,lastCheckedAt:null,disabledReason:reason};
}
function flushRendererBeforeClose(){
  if(!window||window.isDestroyed()||window.webContents.isDestroyed()||window.webContents.isLoading())return Promise.resolve();
  return new Promise<void>((resolve,reject)=>{
    const requestId=randomUUID();
    const timer=setTimeout(()=>{rendererFlushRequests.delete(requestId);reject(new Error('等待界面保存超时。'));},4000);
    rendererFlushRequests.set(requestId,{resolve,reject,timer});
    window!.webContents.send('a-desktop:flush-before-close',requestId);
  });
}
const primary=app.requestSingleInstanceLock();if(!primary)app.quit();
app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.focus();}});
const uuid=z.string().uuid();
async function exportFile(format:'json'|'md'|'csv',documentId?:string){
  let value:string;
  if(format==='json')value=JSON.stringify((await transport.request('export')as{data:unknown}).data,null,2);
  else if(format==='md'){const doc=(await transport.request('document',{id:uuid.parse(documentId)})as{data:{content:EditorNode;tasks:TaskDTO[]}}).data;value=documentMarkdown(await expandExportViews(doc.content),new Map(doc.tasks.map(t=>[t.id,t])));}
  else {const rows:TaskDTO[]=[];let cursor:string|undefined;do{const result=await transport.request('records',{limit:200,cursor,fullReflection:true})as{data:TaskDTO[];meta:{nextCursor:string|null}};rows.push(...result.data);cursor=result.meta.nextCursor??undefined;}while(cursor);const cell=(v:unknown)=>`"${String(v??'').replace(/"/g,'""')}"`;const safe=(v:string)=>/^[=+@\-\t\r]/.test(v)?`'${v}`:v;value='\ufeff'+[['日期','事项','计划分钟','实际分钟','完成','标签','反思'],...rows.map(t=>[t.recordDate,safe(t.title),t.estimatedMinutes,t.hasRecordedTime?t.actualSeconds/60:'',t.completed?'是':'否',safe(t.tags.map(t=>t.name).join(', ')),safe(t.reflection??'')])].map(row=>row.map(cell).join(',')).join('\r\n');}
  const result=await dialog.showSaveDialog(window!,{defaultPath:`A.${format}`,filters:[{name:format.toUpperCase(),extensions:[format]}]});if(result.canceled||!result.filePath)return false;await writeFile(result.filePath,value,'utf8');return true;
}
function registerIPC(){
  ipcMain.handle('a-desktop',async(event,operation:unknown,input:unknown)=>{
    if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('非法调用来源');
    if(typeof operation!=='string'||Buffer.byteLength(JSON.stringify(input??null))>13*1024*1024)throw new Error('请求不合法');
    switch(operation){
      case'app.info':return {version:app.getVersion(),platform:process.platform,packaged:app.isPackaged};
      case'updates.status':return updateController?.status()??unavailableUpdateState();
      case'updates.check':return updateController?.check()??unavailableUpdateState();
      case'updates.install':{
        if(!updateController?.controller.isReady())throw new Error('更新尚未准备完成');
        if(imports.hasPendingImports())throw new Error('请先完成或取消导入');
        if(quitting||storageClosing)throw new Error('应用正在退出');
        manualUpdateInstall=true;quitting=true;app.quit();return;
      }
      case'session':return transport.session();
      case'login':return transport.login(z.object({email:z.email(),password:z.string().min(8).max(200),name:z.string().max(100).optional(),timezone:z.string().max(100),register:z.boolean()}).strict().parse(input));
      case'logout':if(imports.hasPendingImports())throw new Error('请先完成或取消导入');return transport.logout();
      case'request':{const value=z.object({operation:z.enum(Object.keys(operations)as[Operation,...Operation[]]),input:z.record(z.string(),z.unknown()).default({})}).strict().parse(input);return transport.request(value.operation,value.input);}
      case'draft.read':return local('draft.read',{id:uuid.parse(input)});
      case'draft.write':{const value=z.object({id:uuid,value:z.object({content:z.unknown(),version:z.number().int()})}).parse(input);return local('draft.write',value);}
      case'draft.clear':return local('draft.clear',{id:uuid.parse(input)});
      case'cloud.status':return transport.cloudStatus();
      case'cloud.sendCode':return transport.sendCode(z.email().parse(input));
      case'cloud.verifyCode':{const value=z.object({email:z.email(),otp:z.string().regex(/^\d{6}$/)}).strict().parse(input);return transport.verifyCode(value.email,value.otp);}
      case'cloud.start':{const value=z.object({takeover:z.boolean(),replaceCloud:z.boolean()}).strict().parse(input);return transport.startSharing(value.takeover,value.replaceCloud);}
      case'cloud.sync':return transport.synchronize();
      case'cloud.spaces':return transport.spaces();
      case'cloud.activate':return transport.activateSpace(uuid.parse(input));
      case'cloud.unbind':return transport.unbindSpace(uuid.parse(input));
      case'workspace.status':return local('status');
      case'workspace.backup':return local('backup');
      case'workspace.exportBackup':{const result=await dialog.showSaveDialog(window!,{defaultPath:'A-完整空间.sqlite',filters:[{name:'A 完整空间备份',extensions:['sqlite']}]});if(result.canceled||!result.filePath)return false;await local('export.backup',{path:result.filePath});return true;}
      case'workspace.backupDirectory':{const result=await dialog.showOpenDialog(window!,{properties:['openDirectory','createDirectory']});return result.canceled?local('status'):local('backup.directory',{path:result.filePaths[0]});}
      case'workspace.restore':{
        if(imports.hasPendingImports())throw new Error('请先完成或取消导入');
        const replace=z.boolean().default(false).parse(input);const selected=await dialog.showOpenDialog(window!,{properties:['openFile'],filters:[{name:'A 空间备份或完整导出',extensions:['sqlite','json']}]});if(selected.canceled)return false;
        const confirm=await dialog.showMessageBox(window!,{type:'question',message:replace?'替换当前空间？':'恢复为新空间？',detail:replace?'会先备份当前空间，恢复后暂停共享。':'当前空间会保留。恢复后暂停共享，需要重新核对账号和发布设备。',buttons:['取消','恢复'],defaultId:0,cancelId:0});if(confirm.response!==1)return false;
        await local('restore',{path:selected.filePaths[0],replace});await transport.session();window!.webContents.reload();return true;
      }
      case'imports.selectFiles':return imports.selectFiles();
      case'imports.start':return imports.start(z.object({fileRefs:z.array(uuid).max(20),targetFolderId:uuid.nullable(),encoding:z.enum(['utf-8','utf-16le','utf-16be','gb18030']).optional()}).strict().parse(input));
      case'imports.status':return imports.status();
      case'imports.retry':{const value=z.object({id:uuid,encoding:z.enum(['utf-8','utf-16le','utf-16be','gb18030']).optional()}).parse(input);return imports.retry(value.id,value.encoding);}
      case'imports.cancel':return imports.cancel();
      case'exportFile':{const value=z.object({format:z.enum(['json','md','csv']),documentId:uuid.optional()}).parse(input);return exportFile(value.format,value.documentId);}
      case'editClipboard':{const action=z.enum(['copy','cut','paste','pastePlain']).parse(input);window.webContents[action==='pastePlain'?'pasteAndMatchStyle':action]();return;}
      default:throw new Error('不允许的调用');
    }
  });
  ipcMain.on('a-desktop:flush-before-close-result',(event,requestId,error)=>{
    if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||typeof requestId!=='string')return;
    const pending=rendererFlushRequests.get(requestId);if(!pending)return;
    rendererFlushRequests.delete(requestId);clearTimeout(pending.timer);
    if(typeof error==='string'&&error)pending.reject(new Error(error));else pending.resolve();
  });
}
async function createWindow(){
  const stateFile=join(app.getPath('userData'),'window.json');let state:{width:number;height:number;x?:number;y?:number;maximized?:boolean}={width:1440,height:920};try{state={...state,...JSON.parse(await readFile(stateFile,'utf8'))};}catch{/* default window */}
  const {screen}=await import('electron');if(!screen.getAllDisplays().some(d=>state.x!==undefined&&state.y!==undefined&&state.x+100>d.workArea.x&&state.x<d.workArea.x+d.workArea.width&&state.y+100>d.workArea.y&&state.y<d.workArea.y+d.workArea.height)){delete state.x;delete state.y;}
  window=new BrowserWindow({width:Math.max(900,state.width),height:Math.max(640,state.height),x:state.x,y:state.y,minWidth:850,minHeight:600,title:'A',icon:app.isPackaged?join(process.resourcesPath,'icon.png'):join(app.getAppPath(),'resources/icon.png'),backgroundColor:'#ffffff',autoHideMenuBar:true,webPreferences:{preload:join(import.meta.dirname,'../preload/index.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
  if(state.maximized)window.maximize();
  window.webContents.setWindowOpenHandler(({url})=>{if(/^https?:\/\//i.test(url))void shell.openExternal(url);return{action:'deny'};});
  window.webContents.on('will-navigate',(event,url)=>{event.preventDefault();if(/^https?:\/\//i.test(url))void shell.openExternal(url);});
  const saveWindowState=()=>{if(!window)return;const bounds=window.getNormalBounds();void writeFile(stateFile,JSON.stringify({...bounds,maximized:window.isMaximized()}));};
  window.on('close',event=>{
    if(quitting||storageClosing){saveWindowState();return;}
    if(imports.hasPendingImports()){
      event.preventDefault();
      if(closeRequestPending)return;
      closeRequestPending=true;
      void dialog.showMessageBox(window!,{type:'question',message:'仍有未保存的导入结果',buttons:['继续等待','取消关闭','放弃未保存结果并退出'],defaultId:1,cancelId:1}).then(async result=>{
        if(result.response!==2){closeRequestPending=false;return;}
        try{await imports.cancel();}catch(error){console.error('取消导入失败',error);closeRequestPending=false;return;}
        skipUpdateInstallOnQuit=true;quitting=true;closePrepared=true;saveWindowState();window?.close();
      }).catch(error=>{console.error('关闭确认失败',error);closeRequestPending=false;});
      return;
    }
    if(closePrepared){saveWindowState();return;}
    event.preventDefault();
    if(closeRequestPending)return;
    closeRequestPending=true;
    void (async()=>{
      try{await flushRendererBeforeClose();}
      catch(error){
        const choice=await dialog.showMessageBox(window!,{type:'warning',message:'还有内容尚未保存',detail:(error as Error).message,buttons:['取消关闭','仍然关闭'],defaultId:0,cancelId:0});
        if(choice.response!==1){closeRequestPending=false;return;}
        skipUpdateInstallOnQuit=true;
      }
      saveWindowState();closePrepared=true;window?.close();
    })();
  });
  if(process.env.ELECTRON_RENDERER_URL&&!app.isPackaged)await window.loadURL(process.env.ELECTRON_RENDERER_URL);else await window.loadFile(join(import.meta.dirname,'../renderer/index.html'));
}
void app.whenReady().then(async()=>{
  if(!primary)return;
  try{await transport.initializeTransport();}catch(error){
    const choice=await dialog.showMessageBox({type:'error',message:'本地空间无法打开',detail:`${(error as Error).message}\n原空间不会删除。可以选择备份，恢复到新的空间。`,buttons:['退出','选择备份恢复'],defaultId:0,cancelId:0});if(choice.response!==1){app.quit();return;}
    const selected=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'A 空间备份或完整导出',extensions:['sqlite','json']}]});if(selected.canceled){app.quit();return;}
    const root=join(app.getPath('userData'),'local');await mkdir(root,{recursive:true});const pointer=join(root,'active-space.json');let previous:string|null=null;try{previous=await readFile(pointer,'utf8');}catch{/* default space */}
    await writeFile(pointer+'.tmp',JSON.stringify({directory:join(root,'spaces',randomUUID())}));await rename(pointer+'.tmp',pointer);
    try{await transport.initializeTransport();await local('restore',{path:selected.filePaths[0],replace:true});await transport.session();}catch(restoreError){await closeLocal();if(previous)await writeFile(pointer,previous);else{const {rm}=await import('node:fs/promises');await rm(pointer,{force:true});}dialog.showErrorBox('恢复未完成，原空间已保留',(restoreError as Error).message);app.quit();return;}
  }
  electronSession.defaultSession.setPermissionRequestHandler((_webContents,_permission,callback)=>callback(false));
  try{updateController=new DesktopUpdater();}catch(error){console.error('自动更新初始化失败',error);}
  registerIPC();await createWindow();updateController?.start();
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',event=>{
  if(storageClosing)return;
  event.preventDefault();storageClosing=true;
  void (async()=>{
    try{
      if(skipUpdateInstallOnQuit&&!manualUpdateInstall)updateController?.preventInstallOnQuit();
      await closeLocal();
      if(manualUpdateInstall&&updateController?.installNow(true))return;
    }catch(error){console.error('关闭本地空间失败',error);}
    app.quit();
  })();
});
