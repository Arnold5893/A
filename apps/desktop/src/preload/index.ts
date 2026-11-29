import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../../../../packages/contracts/index.js';
const invoke=(operation:string,input?:unknown)=>ipcRenderer.invoke('a-desktop',operation,input);
const bridge:Bridge={config:()=>invoke('config'),configure:url=>invoke('configure',url),session:()=>invoke('session'),login:input=>invoke('login',input),logout:()=>invoke('logout'),request:(operation,input)=>invoke('request',{operation,input:input??{}}),draft:{read:id=>invoke('draft.read',id),write:(id,value)=>invoke('draft.write',{id,value}),clear:id=>invoke('draft.clear',id)},imports:{selectFiles:()=>invoke('imports.selectFiles'),start:input=>invoke('imports.start',input),status:()=>invoke('imports.status'),retry:(id,encoding)=>invoke('imports.retry',{id,encoding}),cancel:()=>invoke('imports.cancel')},exportFile:(format,documentId)=>invoke('exportFile',{format,documentId})};
contextBridge.exposeInMainWorld('aDesktop',bridge);
