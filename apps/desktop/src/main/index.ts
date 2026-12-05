import { app, BrowserWindow, ipcMain, shell, dialog, session as electronSession } from 'electron';
import { join } from 'node:path';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { z } from 'zod';
import { operations, type Operation, type EditorNode, type TaskDTO } from '../../../../packages/contracts/index.js';
import * as transport from './transport.js';
import { expandExportViews } from './export-views.js';
import { documentMarkdown } from './export-markdown.js';
import * as imports from './imports/manager.js';
app.setName('A');
app.setAppUserModelId('app.a.desktop');
if(process.env.A_USER_DATA)app.setPath('userData',process.env.A_USER_DATA);
let window:BrowserWindow|null=null;let quitting=false;
const uuid=z.string().uuid();
function draftPath(id:string){const user=transport.currentUser();if(!user)throw new Error('请先登录');return join(app.getPath('userData'),'drafts',transport.serverKey(),user.id,`${uuid.parse(id)}.json`);}
async function exportFile(format:'json'|'md'|'csv',documentId?:string){
  let value:string;
  if(format==='json')value=JSON.stringify((await transport.request('export')as{data:unknown}).data,null,2);
  else if(format==='md'){const doc=(await transport.request('document',{id:uuid.parse(documentId)})as{data:{content:EditorNode;tasks:TaskDTO[]}}).data;value=documentMarkdown(await expandExportViews(doc.content),new Map(doc.tasks.map(t=>[t.id,t])));}
  else {const rows:TaskDTO[]=[];let cursor:string|undefined;do{const result=await transport.request('records',{limit:200,cursor})as{data:TaskDTO[];meta:{nextCursor:string|null}};rows.push(...result.data);cursor=result.meta.nextCursor??undefined;}while(cursor);const cell=(v:unknown)=>`"${String(v??'').replace(/"/g,'""')}"`;const safe=(v:string)=>/^[=+@\-\t\r]/.test(v)?`'${v}`:v;value='\ufeff'+[['日期','事项','计划分钟','实际分钟','完成','进度','标签','反思'],...rows.map(t=>[t.recordDate,safe(t.title),t.estimatedMinutes,t.hasRecordedTime?t.actualSeconds/60:'',t.completed?'是':'否',t.progressPercent,safe(t.tags.map(t=>t.name).join(', ')),safe(t.reflection??'')])].map(row=>row.map(cell).join(',')).join('\r\n');}
  const result=await dialog.showSaveDialog(window!,{defaultPath:`A.${format}`,filters:[{name:format.toUpperCase(),extensions:[format]}]});if(result.canceled||!result.filePath)return false;await writeFile(result.filePath,value,'utf8');return true;
}
function registerIPC(){
  ipcMain.handle('a-desktop',async(event,operation:unknown,input:unknown)=>{
    if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('非法调用来源');
    if(typeof operation!=='string'||Buffer.byteLength(JSON.stringify(input??null))>13*1024*1024)throw new Error('请求不合法');
    switch(operation){
      case'config':return transport.config();
      case'configure':if(imports.hasPendingImports())throw new Error('请先完成或取消导入');return transport.configure(z.string().url().parse(input));
      case'session':return transport.session();
      case'login':return transport.login(z.object({email:z.email(),password:z.string().min(8).max(200),name:z.string().max(100).optional(),timezone:z.string().max(100),register:z.boolean()}).strict().parse(input));
      case'logout':if(imports.hasPendingImports())throw new Error('请先完成或取消导入');return transport.logout();
      case'request':{const value=z.object({operation:z.enum(Object.keys(operations)as[Operation,...Operation[]]),input:z.record(z.string(),z.unknown()).default({})}).strict().parse(input);return transport.request(value.operation,value.input);}
      case'draft.read':{const path=draftPath(uuid.parse(input));try{return JSON.parse(await readFile(path,'utf8'));}catch{return null;}}
      case'draft.write':{const value=z.object({id:uuid,value:z.object({content:z.unknown(),version:z.number().int()})}).parse(input);const path=draftPath(value.id);await mkdir(join(path,'..'),{recursive:true});await writeFile(path,JSON.stringify(value.value));return;}
      case'draft.clear':return rm(draftPath(uuid.parse(input)),{force:true});
      case'imports.selectFiles':return imports.selectFiles();
      case'imports.start':return imports.start(z.object({fileRefs:z.array(uuid).max(20),targetFolderId:uuid.nullable(),encoding:z.enum(['utf-8','utf-16le','utf-16be','gb18030']).optional()}).strict().parse(input));
      case'imports.status':return imports.status();
      case'imports.retry':{const value=z.object({id:uuid,encoding:z.enum(['utf-8','utf-16le','utf-16be','gb18030']).optional()}).parse(input);return imports.retry(value.id,value.encoding);}
      case'imports.cancel':return imports.cancel();
      case'exportFile':{const value=z.object({format:z.enum(['json','md','csv']),documentId:uuid.optional()}).parse(input);return exportFile(value.format,value.documentId);}
      case'editClipboard':{const action=z.enum(['copy','cut','paste','pastePlain']).parse(input);window.webContents[action==='pastePlain'?'pasteAndMatchStyle':action]();return;}
      case'find':{
        const value=z.object({text:z.string().max(200),forward:z.boolean().default(true),findNext:z.boolean().default(false)}).parse(input);
        const wc=window!.webContents;
        if(!value.text){wc.stopFindInPage('clearSelection');return{matches:0,active:0};}
        return await new Promise<{matches:number;active:number}>(resolve=>{
          const onFound=(_event:unknown,result:Electron.FoundInPageResult)=>{
            wc.removeListener('found-in-page',onFound as never);
            resolve({matches:result.matches,active:result.activeMatchOrdinal});
          };
          wc.on('found-in-page',onFound as never);
          wc.findInPage(value.text,{forward:value.forward,findNext:value.findNext});
        });
      }
      case'findStop':window?.webContents.stopFindInPage('clearSelection');return;
      default:throw new Error('不允许的调用');
    }
  });
}
async function createWindow(){
  const stateFile=join(app.getPath('userData'),'window.json');let state:{width:number;height:number;x?:number;y?:number;maximized?:boolean}={width:1440,height:920};try{state={...state,...JSON.parse(await readFile(stateFile,'utf8'))};}catch{/* default window */}
  const {screen}=await import('electron');if(!screen.getAllDisplays().some(d=>state.x!==undefined&&state.y!==undefined&&state.x+100>d.workArea.x&&state.x<d.workArea.x+d.workArea.width&&state.y+100>d.workArea.y&&state.y<d.workArea.y+d.workArea.height)){delete state.x;delete state.y;}
  window=new BrowserWindow({width:Math.max(900,state.width),height:Math.max(640,state.height),x:state.x,y:state.y,minWidth:850,minHeight:600,title:'A',icon:app.isPackaged?undefined:join(import.meta.dirname,'../../resources/icon.png'),backgroundColor:'#ffffff',autoHideMenuBar:true,webPreferences:{preload:join(import.meta.dirname,'../preload/index.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
  if(state.maximized)window.maximize();
  window.webContents.setWindowOpenHandler(({url})=>{if(/^https?:\/\//i.test(url))void shell.openExternal(url);return{action:'deny'};});
  window.webContents.on('will-navigate',(event,url)=>{event.preventDefault();if(/^https?:\/\//i.test(url))void shell.openExternal(url);});
  window.on('close',event=>{
    if(!quitting&&imports.hasPendingImports()){event.preventDefault();void dialog.showMessageBox(window!,{type:'question',message:'仍有未保存的导入结果',buttons:['继续等待','取消关闭','放弃未保存结果并退出'],defaultId:1,cancelId:1}).then(async result=>{if(result.response===2){await imports.cancel();quitting=true;window?.close();}});return;}
    const bounds=window!.getNormalBounds();void writeFile(stateFile,JSON.stringify({...bounds,maximized:window!.isMaximized()}));
  });
  if(process.env.ELECTRON_RENDERER_URL&&!app.isPackaged)await window.loadURL(process.env.ELECTRON_RENDERER_URL);else await window.loadFile(join(import.meta.dirname,'../renderer/index.html'));
}
void app.whenReady().then(async()=>{
  await transport.initializeTransport();
  electronSession.defaultSession.setPermissionRequestHandler((_webContents,_permission,callback)=>callback(false));
  registerIPC();await createWindow();
});
app.on('window-all-closed',()=>app.quit());
