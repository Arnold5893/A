import {REPLACE_SHORTCUT} from './lib/shortcut-keys';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import './settings.css';
import { UserRound, Keyboard, Info, Sun, Search, CalendarDays, Table2, ChartNoAxesColumn, Repeat, ChevronDown, ChevronRight, FileText, Folder as FolderIcon, Settings, ChevronsLeft, PanelLeft, Trash2, Link2, X } from 'lucide-react';
import type { BootstrapDTO, TreeNode, TaskDTO, UserDTO, TodayDTO } from '../../../../packages/contracts/index.js';
import { today, shiftDay } from '../../../../packages/date/index.js';
import { patchTask, invalidate, api, bridge, queryClient, openCreatedNode, AppContext, type Route } from './lib/api';
import { Modal, IconButton, LoadState, Field, DatePicker } from './components/ui';
import { InlineRename } from './components/InlineRename';
import { FolderPrefix } from './components/FolderPrefix';
import { HoverSubmenu } from './components/HoverSubmenu';
import { DocumentEditor } from './features/editor/DocumentEditor';
import { CalendarView } from './features/views/CalendarView';
import { Records } from './features/views/Records';
import { Track } from './features/views/Track';
import { TodayReminders } from './features/views/TodayReminders';
import { Imports } from './features/views/Imports';
import { HabitsView } from './features/views/Habits';
import { FolderView } from './features/views/Folder';
import { TaskDetail } from './features/views/TaskDetail';
import { ContextCard, type CardPoint } from './components/ContextCard';
import { useInterfacePreferences, shortcutLabels, type Shortcut } from './lib/interface-preferences';
import { themes, defaultThemeId, applyTheme } from './lib/themes';
import { TrashCard } from './features/views/TrashCard';
import { TooltipLayer } from './components/TooltipLayer';
import { ShortcutLayer, ShortcutsSettings } from './lib/shortcuts';
import { displayCombo, SHORTCUT_GROUPS } from './lib/shortcut-keys';
import { FindBar } from './components/FindBar';

export function App(){
 const [session,setSession]=useState<UserDTO|null|undefined>(undefined);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;setError('');setSession(undefined);
   if(!window.aDesktop){setSession(null);return;}
   void bridge().session().then(value=>{if(active)setSession(value);}).catch(e=>{if(active)setError((e as Error).message);});
   return()=>{active=false;};
 },[attempt]);
 if(error)return <div className="boot-screen"><div><h2>本地空间暂时无法打开</h2><p className="error">{error}</p><button className="button" onClick={()=>setAttempt(v=>v+1)}>重试连接</button><button className="button subtle" onClick={()=>{setError('');setSession(null);}}>邮箱登录 / 服务设置</button></div></div>;
 if(session===undefined)return<div className="boot-screen"><span className="brand-mark">A</span><span>正在打开本地空间…</span></div>;
 return session?<Workspace onLogout={()=>{queryClient.clear();setSession(null);}}/>:<><Login onLogin={setSession}/><button style={{position:'fixed',bottom:50,left:'50%',transform:'translateX(-50%)'}} className="button" onClick={()=>setAttempt(v=>v+1)}>直接进入本地空间</button></>;
}
function Login({onLogin}:{onLogin:(user:UserDTO)=>void}){const [register,setRegister]=useState(false);const [server,setServer]=useState('http://localhost:3001');const [email,setEmail]=useState('');const [name,setName]=useState('');const [password,setPassword]=useState('');const [error,setError]=useState('');const [pending,setPending]=useState(false);useEffect(()=>{if(window.aDesktop)void bridge().config().then(c=>setServer(c.serverUrl));},[]);return<div className="auth-screen"><div className="auth-brand"><span className="brand-mark">A</span><strong>A</strong></div><main className="auth-card"><span className="brand-mark large">A</span><h1>{register?'创建你的空间':'登录 A'}</h1><form onSubmit={e=>{e.preventDefault();setPending(true);setError('');void(async()=>{try{await bridge().configure(server);const user=await bridge().login({email,password,name:register?name:undefined,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,register});onLogin(user);}catch(e){setError((e as Error).message);}finally{setPending(false);}})();}}>{register&&<Field label="名字"><input required autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></Field>}<Field label="邮箱"><input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></Field><Field label="密码"><input required minLength={8} type="password" autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></Field><details className="server-config"><summary>服务地址</summary><input aria-label="服务地址" type="url" value={server} onChange={e=>setServer(e.target.value)}/></details>{error&&<div className="error">{error}</div>}{!window.aDesktop&&<div className="error">请通过 A 桌面应用打开此界面。</div>}<button className="button primary auth-submit" disabled={pending}>{pending?'连接中…':register?'注册':'登录'}</button></form><button className="auth-switch" onClick={()=>{setRegister(!register);setError('');}}>{register?'已有账号？登录':'创建账号'}</button></main><footer>A · 私人空间</footer></div>;}
function Workspace({onLogout}:{onLogout:()=>void}){
 const interfacePref=useInterfacePreferences();
 const [shortcutMenu,setShortcutMenu]=useState<{point:CardPoint;kind:Shortcut}|null>(null);
 const [dragShortcut,setDragShortcut]=useState<Shortcut|null>(null);
 const [nodeContext,setNodeContext]=useState<{node:TreeNode;point:CardPoint}|null>(null);
 const [renaming,setRenaming]=useState<TreeNode|null>(null);

 const [dragNode,setDragNode]=useState<string|null>(null);
 const [trashOpen,setTrashOpen]=useState(false);
 const [replaceOpen,setReplaceOpen]=useState(false);const [findFocusKey,setFindFocusKey]=useState(0);
 const [route,setRoute]=useState<Route>({kind:'today'});const [collapsed,setCollapsed]=useState(false);const [expanded,setExpanded]=useState<Set<string>>(new Set());const [notice,setNotice]=useState('');const [moveNotice,setMoveNotice]=useState<TaskDTO|null>(null);useEffect(()=>{const listen=(e:Event)=>setMoveNotice((e as CustomEvent<TaskDTO>).detail);window.addEventListener('a:task-moved',listen);return()=>window.removeEventListener('a:task-moved',listen);},[]);const [settings,setSettings]=useState(false);const [searchOpen,setSearchOpen]=useState(false);const [search,setSearch]=useState('');const [importsOpen,setImportsOpen]=useState(false);const [detail,setDetail]=useState<{task:TaskDTO;comments:boolean;sharedOwner?:string}|null>(null);const [move,setMove]=useState<TreeNode|null>(null);const [moveParent,setMoveParent]=useState('');const [settingsCategory,setSettingsCategory]=useState('账户');const [findOpen,setFindOpen]=useState(false);const [habitsOpen,setHabitsOpen]=useState(false);

 const query=useQuery({queryKey:['bootstrap'],queryFn:()=>api<BootstrapDTO>('bootstrap')});const data=query.data;
 useEffect(()=>{setNodeContext(context=>{if(!context)return null;const live=data?.nodes.find(node=>node.id===context.node.id);return live?{...context,node:live}:null;});},[data?.nodes]);
 // 启动时应用已保存的主题（避免每次都要打开设置才生效）
 const themeQuery=useQuery({queryKey:['theme'],queryFn:()=>api<{settings:{themeId?:string}}|null>('preference',{contextKey:'interface-theme'})});
 useEffect(()=>{if(themeQuery.isSuccess)applyTheme(themeQuery.data?.settings?.themeId??defaultThemeId);},[themeQuery.data,themeQuery.isSuccess]);const notify=useCallback((value:string)=>setNotice(value),[]);useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),6000);return()=>clearTimeout(t);},[notice]);
 const act=async<T,>(fn:()=>Promise<T>)=>{try{return await fn();}catch(e){notify((e as Error).message);return undefined;}};
 const [selectedPlanDate,setSelectedPlanDate]=useState<string|null>(null);
 const navigate=useCallback((next:Route)=>{setDetail(null);if(next.kind==='today')setSelectedPlanDate(null);setRoute(next);},[]);const refresh=useCallback(()=>query.refetch(),[query.refetch]);
 const [todayDate,setTodayDate]=useState('');const dayRef=useRef('');
 useEffect(()=>{if(!data)return;const update=()=>{const next=today(data.user.timezone);if(dayRef.current&&dayRef.current!==next)setSelectedPlanDate(null);dayRef.current=next;setTodayDate(next);};update();const timer=setInterval(update,1000);window.addEventListener('focus',update);return()=>{clearInterval(timer);window.removeEventListener('focus',update);};},[data?.user.timezone]);
 const planDate=selectedPlanDate??todayDate;
  useEffect(()=>{if(!data)return;const key='a.reports.'+todayDate;if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');void api('ensureReports').then(()=>refresh()).catch(()=>{});},[data,todayDate,refresh]);
 const planKey=['today',data?.user.id,data?.user.timezone,data?.settings.dailyPlanFolderId];
 const currentDay=useQuery({queryKey:[...planKey,todayDate],queryFn:()=>api<TodayDTO>('resolveToday',{date:todayDate}),enabled:!!data&&!!todayDate});
 const chosenDay=useQuery({queryKey:[...planKey,planDate],queryFn:()=>api<TodayDTO>('resolveToday',{date:planDate}),enabled:!!data&&!!planDate&&planDate!==todayDate&&route.kind==='today'});
 const daily=planDate===todayDate?currentDay:chosenDay;
 useEffect(()=>{if(currentDay.data?.documentId)void refresh();},[currentDay.dataUpdatedAt]);
 useEffect(()=>{if(chosenDay.data?.documentId)void refresh();},[chosenDay.dataUpdatedAt]);useEffect(()=>{if(route.kind!=='node')return;const target=data?.nodes.find(n=>n.id===route.id);if(!target?.reportPending)return;void api('markReportRead',{id:target.id}).then(()=>void refresh()).catch(()=>{});},[route,data?.nodes,refresh]);
 const [planPending,setPlanPending]=useState(false);
 const planAction=async(restore=false)=>{if(planPending)return;setPlanPending(true);try{if(restore){for(const id of daily.data?.restoreNodeIds??[])await api('restoreNode',{id});}else await api('resolveToday',{date:planDate,create:true});await refresh();await daily.refetch();}catch(error){notify((error as Error).message);}finally{setPlanPending(false);}};
 useEffect(()=>{const id=daily.data?.documentId;if(route.kind!=='today'||!id||!data||query.isFetching||daily.isFetching||query.dataUpdatedAt<daily.dataUpdatedAt)return;const byId=new Map(data.nodes.map(node=>[node.id,node]));let node=byId.get(id);const visited=new Set<string>();let missing=!node;while(node){if(node.deletedAt||visited.has(node.id)){missing=true;break;}visited.add(node.id);node=node.parentId?byId.get(node.parentId):undefined;}if(missing)void daily.refetch();},[data?.nodes,daily.data,route.kind,query.isFetching,daily.isFetching,query.dataUpdatedAt,daily.dataUpdatedAt]);
 const treeState=useMemo(()=>{const raw=data?.nodes??[];const byId=new Map(raw.map(node=>[node.id,node]));const active=(node:TreeNode)=>{let item:TreeNode|undefined=node;const visited=new Set<string>();while(item){if(item.deletedAt||visited.has(item.id))return false;visited.add(item.id);item=item.parentId?byId.get(item.parentId):undefined;}return true;};const unread=new Set<string>();const mark=(node:TreeNode,seen:Set<string>):boolean=>{if(seen.has(node.id))return false;seen.add(node.id);let hit=!!node.reportPending;for(const child of raw)if(!child.deletedAt&&child.parentId===node.id&&mark(child,seen))hit=true;if(hit)unread.add(node.id);return hit;};raw.forEach(node=>mark(node,new Set()));return{byId,nodes:raw.filter(active),unread};},[data?.nodes]);
 if(!data)return<div className="workspace-loading"><LoadState error={query.error} retry={()=>void query.refetch()}/></div>;
 const nodeId=route.kind==='today'?daily.data?.documentId:route.id;const {nodes,byId,unread}=treeState;const current=nodes.find(node=>node.id===nodeId);
 const create=async(kind:string,parentId:string|null=null)=>{const node=await api<TreeNode>('createNode',{kind,parentId});if(parentId)setExpanded(s=>new Set([...s,parentId]));await openCreatedNode(node,navigate);};
 const toggleFolder=(id:string)=>setExpanded(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
 const tree=(parentId:string|null,depth=0):React.ReactNode=>nodes.filter(n=>n.parentId===parentId).sort((a,b)=>a.position-b.position).map(n=><div key={n.id}><div data-node-id={n.id} className={`tree-row ${current?.id===n.id?'selected':''}`} onClick={()=>{if(n.kind==='folder'&&renaming?.id!==n.id)toggleFolder(n.id);}} draggable={renaming?.id!==n.id} style={{paddingLeft:10+depth*15}} onDragStart={e=>{e.stopPropagation();setDragNode(n.id);e.dataTransfer.setData('application/a-node',n.id);}} onDragEnd={()=>{setDragNode(null);document.querySelectorAll('[data-node-drop]').forEach(el=>el.removeAttribute('data-node-drop'));}} onDragOver={e=>{if(e.dataTransfer.types.includes('application/a-task')&&n.planDate){e.preventDefault();e.stopPropagation();return;}if(!dragNode||dragNode===n.id)return;e.preventDefault();e.stopPropagation();const box=e.currentTarget.getBoundingClientRect();const ratio=(e.clientY-box.top)/box.height;e.currentTarget.dataset.nodeDrop=n.kind==='folder'&&ratio>.25&&ratio<.75?'inside':ratio<.5?'before':'after';}} onDragLeave={e=>e.currentTarget.removeAttribute('data-node-drop')} onDrop={e=>{e.preventDefault();e.stopPropagation();const taskId=e.dataTransfer.getData('application/a-task');if(taskId&&n.planDate){void act(async()=>{const task=await api<TaskDTO>('task',{id:taskId});await patchTask(task,{targetDocumentId:n.id});});return;}const location=e.currentTarget.dataset.nodeDrop;e.currentTarget.removeAttribute('data-node-drop');if(!dragNode||dragNode===n.id)return;const parentId=location==='inside'?n.id:n.parentId;const siblings=nodes.filter(v=>v.parentId===parentId&&v.id!==dragNode).sort((a,b)=>a.position-b.position);const index=siblings.findIndex(v=>v.id===n.id);const position=location==='inside'?Date.now():location==='before'?((siblings[index-1]?.position??n.position-2)+n.position)/2:(n.position+(siblings[index+1]?.position??n.position+2))/2;void act(async()=>{await api('updateNode',{id:dragNode,parentId,position});if(parentId)setExpanded(s=>new Set([...s,parentId]));await refresh();});setDragNode(null);}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();setNodeContext({node:n,point:{x:e.clientX,y:e.clientY}});}}>{n.kind==='folder'?<button className="tree-expand" aria-label={`${expanded.has(n.id)?'收起':'展开'} ${n.title}`} aria-expanded={expanded.has(n.id)}>{expanded.has(n.id)?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>:<span className="tree-expand"/>}{renaming?.id===n.id?<InlineRename key={n.id} title={n.title} onCancel={()=>setRenaming(null)} onSave={async title=>{await api('updateNode',{id:n.id,title});await refresh();setRenaming(null);}} onError={e=>notify(e.message)}/>:<button className="tree-label" aria-expanded={n.kind==='folder'?expanded.has(n.id):undefined} onClick={()=>{if(n.kind!=='folder')navigate({kind:'node',id:n.id});}}><span>{n.title||'未命名'}</span>{unread.has(n.id)&&<i className="tree-unread"/>}</button>}</div>{n.kind==='folder'&&expanded.has(n.id)&&tree(n.id,depth+1)}</div>);
 const label=route.kind==='calendar'?'日历':route.kind==='records'?'总记录':route.kind==='track'?'轨迹':route.kind==='trash'?'回收站':route.kind==='shared'?'共享总记录':current?.title??'Today';
 const breadcrumbs:TreeNode[]=[];let p=current;while(p){breadcrumbs.unshift(p);p=p.parentId?byId.get(p.parentId):undefined;}
 const siblings=current?nodes.filter(n=>n.parentId===current.parentId).sort((a,b)=>a.position-b.position):[];
 const goSibling=(step:number)=>{if(!current)return;const i=siblings.findIndex(n=>n.id===current.id);const target=siblings[i+step];if(target)navigate({kind:'node',id:target.id});};
 const shiftPlan=(step:number)=>setSelectedPlanDate(shiftDay(planDate,step));
 const prevStep=route.kind==='today'?()=>shiftPlan(-1):route.kind==='node'?()=>goSibling(-1):null;
 const nextStep=route.kind==='today'?()=>shiftPlan(1):route.kind==='node'?()=>goSibling(1):null;
 const visibleNav=interfacePref.value.order.filter(kind=>!interfacePref.value.hidden.includes(kind));
 const shortcutBindings:Record<string,(()=>void)|null>={
  'Mod+K':()=>setSearchOpen(true),
  'Mod+F':()=>{setFindOpen(true);setReplaceOpen(false);setFindFocusKey(value=>value+1);},
  [REPLACE_SHORTCUT]:current?.kind==='document'?()=>{setFindOpen(true);setReplaceOpen(true);setFindFocusKey(value=>value+1);}:null,
  'Mod+N':()=>void act(()=>create('document')),
  'Mod+Shift+N':()=>void act(()=>create('folder')),
  'Mod+,':()=>setSettings(true),
  'Mod+\\':()=>setCollapsed(v=>!v),
  'F1':()=>{setSettingsCategory('快捷键');setSettings(true);},
  'Escape':()=>{setFindOpen(false);setDetail(null);setSearchOpen(false);setNodeContext(null);},

  'F2':current?()=>setRenaming(current):null,
  '[':prevStep,
  ']':nextStep,
  'Mod+ArrowLeft':prevStep,
  'Mod+ArrowRight':nextStep,
  'Alt+ArrowLeft':prevStep,
  'Alt+ArrowRight':nextStep,
 };
 // Ctrl/Cmd + 1..5 按侧栏可见顺序切换入口
 visibleNav.slice(0,5).forEach((kind,index)=>{shortcutBindings[`Mod+${index+1}`]=()=>navigate({kind});});
 return<AppContext.Provider value={{bootstrap:data,route,navigate,openTask:(task,comments=false,sharedOwner)=>setDetail({task,comments,sharedOwner}),notify,refresh,nodes}}><ShortcutLayer bindings={shortcutBindings}/><div className={`app ${collapsed?'sidebar-collapsed':''}`}><aside className="sidebar"><div className="workspace-name"><span className="spacer"/><IconButton label={`收起侧栏`} onClick={()=>setCollapsed(true)}><ChevronsLeft size={17}/></IconButton></div><button className="nav-row search-nav" aria-label="搜索" onClick={()=>setSearchOpen(true)}><Search size={17}/><span>搜索</span></button><nav aria-label="快捷入口">{interfacePref.value.order.filter(kind=>!interfacePref.value.hidden.includes(kind)).map(kind=><button className={`nav-row ${route.kind===kind?'selected':''}`} key={kind} draggable={interfacePref.ready} onDragStart={e=>{setDragShortcut(kind);e.dataTransfer.setData('application/a-shortcut',kind);}} onDragEnd={()=>setDragShortcut(null)} onDragOver={e=>{if(dragShortcut){e.preventDefault();e.currentTarget.classList.add('shortcut-drop');}}} onDragLeave={e=>e.currentTarget.classList.remove('shortcut-drop')} onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('shortcut-drop');if(!dragShortcut)return;const order=interfacePref.value.order.filter(v=>v!==dragShortcut);order.splice(order.indexOf(kind),0,dragShortcut);void act(()=>interfacePref.save({...interfacePref.value,order}));setDragShortcut(null);}} onContextMenu={e=>{e.preventDefault();setShortcutMenu({kind,point:{x:e.clientX,y:e.clientY}});}} onClick={()=>navigate({kind})}>{{today:<Sun size={18}/>,calendar:<CalendarDays size={18}/>,records:<Table2 size={18}/>,track:<ChartNoAxesColumn size={18}/>}[kind]}<span>{shortcutLabels[kind]}</span></button>)}</nav><div className="tree-section-head"><span>个人空间</span></div><div className="file-tree" onDragOver={e=>{if(!dragNode)return;const box=e.currentTarget.getBoundingClientRect();if(e.clientY<box.top+40)e.currentTarget.scrollBy(0,-18);if(e.clientY>box.bottom-40)e.currentTarget.scrollBy(0,18);}}>{tree(null)}{data.sharedWithMe.length>0&&<><div className="tree-section-head">共享给我</div>{data.sharedWithMe.map(g=><button className={`nav-row ${route.kind==='shared'&&route.id===g.ownerId?'selected':''}`} key={g.ownerId} onClick={()=>navigate({kind:'shared',id:g.ownerId})}><Link2 size={16}/>{g.name} 的总记录</button>)}</>}</div><div className="sidebar-bottom"><button className={`nav-row ${route.kind==='trash'?'selected':''}`} onClick={()=>setTrashOpen(true)}><Trash2 size={17}/><span>回收站</span></button><button className="nav-row" onClick={()=>setHabitsOpen(true)}><Repeat size={17}/><span>习惯</span></button><button className="nav-row" onClick={()=>setSettings(true)}><Settings size={17}/><span>设置</span></button></div></aside><main className="main"><header className="topbar">{collapsed&&<IconButton label={`展开侧栏`} onClick={()=>setCollapsed(false)}><PanelLeft size={18}/></IconButton>}<div className="breadcrumbs">{breadcrumbs.length?breadcrumbs.map((n,i)=><span key={n.id}>{i>0&&<span className="crumb-divider">/</span>}<button onClick={()=>navigate({kind:'node',id:n.id})}>{n.kind==='folder'?<FolderIcon size={14}/>:<FileText size={14}/>}<span>{n.title}</span></button></span>):<span>{label}</span>}</div><span className="spacer"/>{route.kind==='today'&&<div className="today-date-control"><DatePicker value={planDate||null} zone={data.user.timezone} clearable={false} onChange={value=>{if(value){setDetail(null);setSelectedPlanDate(value);}}}/></div>}<div id="document-actions-slot"/></header><div className="canvas"><TodayReminders date={planDate}/><FindBar focusKey={findFocusKey} open={findOpen} replaceOpen={replaceOpen} onReplaceOpenChange={setReplaceOpen} onClose={()=>setFindOpen(false)}/>{(route.kind==='today'||route.kind==='node')?(current?current.kind==='folder'?<FolderView key={current.id} node={current} onImport={()=>setImportsOpen(true)}/>:<DocumentEditor key={current.id} node={current}/>:<div className="load-state today-unavailable">{route.kind==='today'&&daily.data&&!daily.data.documentId&&!daily.isFetching&&!daily.error?<><h2>{daily.data.reason==='deleted'?'该日计划已删除':'该日期还没有计划'}</h2><p className="muted">{planDate} · {daily.data.reason==='deleted'?'可以恢复原计划或重新创建。':'点击下方按钮创建，不会补建其他日期。'}</p>{!!daily.data.restoreNodeIds.length&&<button disabled={planPending} className="button" onClick={()=>void planAction(true)}>恢复计划{daily.data.restoreNodeIds.length>1?'及上级文件夹':''}</button>}<button disabled={planPending} className="button" onClick={()=>void planAction()}>{daily.data.reason==='deleted'?'重新创建该日计划':'创建该日计划'}</button></>:<><LoadState error={daily.error} retry={()=>void daily.refetch()}/>{daily.error&&<button className="button" onClick={()=>setSettings(true)}>打开设置</button>}</>}</div>):route.kind==='calendar'?<CalendarView/>:route.kind==='records'?<Records/>:route.kind==='shared'?<Records key={route.id} sharedOwner={route.id}/>:route.kind==='track'?<Track/>:null}</div></main></div><TooltipLayer/><Modal open={habitsOpen} onOpenChange={setHabitsOpen} title="习惯" className="habits"><div className="habits-modal"><HabitsView/></div></Modal><ContextCard point={nodeContext?.point??null} onClose={()=>setNodeContext(null)}><>{nodeContext?.node.kind==='folder'&&<><button className="menu-item" onClick={()=>{const id=nodeContext.node.id;setNodeContext(null);navigate({kind:'node',id});}}><FolderIcon size={16}/>打开文件夹总览</button><button className="menu-item" onClick={()=>{const id=nodeContext.node.id;setNodeContext(null);void act(()=>create('document',id));}}>新建文档</button><button className="menu-item" onClick={()=>{const id=nodeContext.node.id;setNodeContext(null);void act(()=>create('folder',id));}}>新建文件夹</button><HoverSubmenu label="文件名默认前缀"><FolderPrefix node={nodeContext.node} onChange={folder=>setNodeContext(ctx=>ctx?{...ctx,node:{...ctx.node,folder}}:ctx)}/></HoverSubmenu></>}<button className="menu-item" onClick={()=>{if(nodeContext){setRenaming(nodeContext.node);}setNodeContext(null);}}><span className="menu-item-label">重命名</span></button><button className="menu-item danger" onClick={()=>{const item=nodeContext?.node;setNodeContext(null);if(item)void act(async()=>{await api('deleteNode',{id:item.id});await refresh();if(current&&breadcrumbs.some(n=>n.id===item.id))navigate({kind:'today'});});}}><Trash2 size={15}/><span className="menu-item-label">删除</span></button></></ContextCard><ContextCard point={shortcutMenu?.point??null} onClose={()=>setShortcutMenu(null)}><button className="menu-item danger" onClick={()=>{if(shortcutMenu)void act(()=>interfacePref.save({...interfacePref.value,hidden:[...new Set([...interfacePref.value.hidden,shortcutMenu.kind])]}));setShortcutMenu(null);}}><Trash2 size={15}/>删除入口</button></ContextCard>{detail&&<TaskDetail key={detail.task.id} initial={detail.task} withComments={detail.comments} sharedOwner={detail.sharedOwner} onClose={()=>setDetail(null)}/>}<TrashCard open={trashOpen} onOpenChange={setTrashOpen}/><SettingsDialog open={settings} onOpenChange={setSettings} onLogout={onLogout} category={settingsCategory} onCategoryChange={setSettingsCategory}/><Imports open={importsOpen} onOpenChange={setImportsOpen} folderId={current?.kind==='folder'?current.id:current?.parentId??null}/><Modal open={searchOpen} onOpenChange={setSearchOpen} title="搜索" className="search-modal"><div className="global-search"><Search size={20}/><input autoFocus aria-label="搜索私人空间" placeholder="搜索文档" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="search-results">{nodes.filter(n=>n.title.toLowerCase().includes(search.toLowerCase())).slice(0,50).map(n=><button key={n.id} onClick={()=>{navigate({kind:'node',id:n.id});setSearchOpen(false);}}>{n.kind==='folder'?<FolderIcon size={17}/>:<FileText size={17}/>}<span>{n.title}</span></button>)}{!nodes.some(n=>n.title.toLowerCase().includes(search.toLowerCase()))&&<p className="picker-empty">没有匹配的文档</p>}</div></Modal><Modal open={!!move} onOpenChange={v=>!v&&setMove(null)} title="移动文档或文件夹" size="compact"><Field label="移动到"><select aria-label="移动目标" value={moveParent} onChange={e=>setMoveParent(e.target.value)}><option value="">根目录</option>{nodes.filter(n=>n.id!==move?.id).map(n=><option value={n.id} key={n.id}>{n.title}</option>)}</select></Field><footer className="modal-footer"><button className="button primary" onClick={()=>void act(async()=>{await api('updateNode',{id:move!.id,parentId:moveParent||null});await refresh();setMove(null);})}>移动</button></footer></Modal>{moveNotice&&<div className="toast move-toast" role="status"><span>{moveNotice.recordDate?`已移至 ${Number(moveNotice.recordDate.slice(5,7))} 月 ${Number(moveNotice.recordDate.slice(8,10))} 日`:'已移出每日计划'}</span><button onClick={()=>void act(async()=>{const restored=await api<TaskDTO>('undoTaskMutation',{id:moveNotice.undoToken});queryClient.setQueryData(['task',restored.id],restored);invalidate();setMoveNotice(null);})}>撤销</button>{moveNotice.dailyDocumentId&&<button onClick={()=>{navigate({kind:'node',id:moveNotice.dailyDocumentId!});setMoveNotice(null);}}>打开目标文档</button>}<button aria-label="关闭改期提示" onClick={()=>setMoveNotice(null)}><X size={15}/></button></div>}{notice&&<div className="toast" role="status"><span>{notice}</span><button aria-label="关闭消息" onClick={()=>setNotice('')}><X size={15}/></button></div>}</AppContext.Provider>;

}
function SettingsDialog({open,onOpenChange,onLogout,category,onCategoryChange}:{open:boolean;onOpenChange:(v:boolean)=>void;onLogout:()=>void;category:string;onCategoryChange:(value:string)=>void}){
 const ctx=ReactUseApp();const interfacePref=useInterfacePreferences();
 const [search,setSearch]=useState('');
 const contentRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(open)setSearch('');},[open]);
 useEffect(()=>{contentRef.current?.scrollTo(0,0);},[category]);
 const [server,setServer]=useState('');const [zone,setZone]=useState(ctx.bootstrap.user.timezone);const [error,setError]=useState('');
 const [themeId,setThemeId]=useState(defaultThemeId);
 // 打开设置时读取已保存的主题
 useEffect(()=>{if(!open)return;void api<{settings:{themeId?:string}}|null>('preference',{contextKey:'interface-theme'}).then(v=>{const id=v?.settings?.themeId;if(id){setThemeId(id);applyTheme(id);}}).catch(()=>{});},[open]);
 useEffect(()=>{if(open)void bridge().config().then(c=>setServer(c.serverUrl));},[open]);
 const save=async(fn:()=>Promise<unknown>)=>{try{await fn();await ctx.refresh();setError('');ctx.notify('设置已保存');}catch(e){setError((e as Error).message);}};
 const categories=['账户','界面','工作区','快捷键','关于'];const settingSearch:Record<string,string>={'账户':'名称 邮箱 时区 登录 账号','界面':'Today 日历 总记录 轨迹 侧栏 快捷入口 删除 恢复 重新添加 顺序','工作区':'每日计划 文件夹 习惯 备份 导出 服务 地址','快捷键':'键盘 按键 '+SHORTCUT_GROUPS.flatMap(group=>group.items.map(item=>item.label+' '+displayCombo(item.keys))).join(' '),'关于':'版本 A 桌面'};
 return<><Modal wide className="settings-modal" open={open} onOpenChange={onOpenChange} title="设置"><div className="settings-layout">
 <aside className="settings-navigation"><label className="settings-search"><Search size={18}/><input aria-label="搜索设置" placeholder="搜索设置…" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="settings-navigation-list"><div className="settings-navigation-label">选项</div><nav aria-label="设置分类">{categories.filter(c=>(c+' '+settingSearch[c]).toLowerCase().includes(search.toLowerCase())).map(c=><button type="button" className={category===c?'selected':''} aria-current={category===c?'page':undefined} key={c} onClick={()=>onCategoryChange(c)}>{{'账户':<UserRound size={19}/>,'界面':<Settings size={19}/>,'工作区':<FolderIcon size={19}/>,'快捷键':<Keyboard size={19}/>,'关于':<Info size={19}/>}[c]}<span>{c}</span></button>)}</nav>{!categories.some(c=>(c+' '+settingSearch[c]).toLowerCase().includes(search.toLowerCase()))&&<p className="settings-search-empty">未找到相关设置</p>}</div></aside>
 <section ref={contentRef} className="settings-details" aria-label={category+'设置'}><div className="settings-content"><h2>{category}</h2>
 {category==='账户'&&<><Field label="名称"><input readOnly value={ctx.bootstrap.user.name}/></Field><Field label="邮箱"><input readOnly value={ctx.bootstrap.user.email}/></Field><Field label="时区"><div className="row"><input value={zone} onChange={e=>setZone(e.target.value)}/><button className="button" onClick={()=>void save(()=>api('settings',{timezone:zone}))}>保存</button></div></Field><button className="button" onClick={()=>void save(async()=>{await bridge().logout();onOpenChange(false);queryClient.clear();onLogout();})}>切换账户 / 邮箱登录</button></>}
 {category==='界面'&&<div className="settings-section">
   <h3>主题色</h3>
   <p className="settings-description">选择界面主题，改动立即生效并随偏好保存。</p>
   <div className="theme-grid">{themes.map(t=>
     <button type="button" key={t.id}
       className={`theme-option ${themeId===t.id?'selected':''}`}
       aria-pressed={themeId===t.id}
       onClick={()=>void save(async()=>{
         await api('savePreference',{contextKey:'interface-theme',themeId:t.id});
         applyTheme(t);setThemeId(t.id);
       })}>
       <span className="theme-preview" style={{background:t.vars['--bg'],color:t.vars['--ink']}}>
         <span className="tp-sidebar" style={{background:t.vars['--sidebar']}}>
           <i className="tp-dot" style={{background:t.vars['--accent']}}/>
           <i className="tp-line"/>
           <i className="tp-line"/>
         </span>
         <span className="tp-body">
           <i className="tp-chip" style={{background:t.vars['--accent-soft']}}/>
           <i className="tp-bar"/>
           <i className="tp-bar short"/>
         </span>
       </span>
       <span className="theme-name">{t.name}{themeId===t.id&&<span className="check">✓</span>}</span>
     </button>)}
   </div>
  </div>}
 {category==='界面'&&<div className="settings-section"><h3>侧栏快捷入口</h3><p className="settings-description">拖拽侧栏快捷入口可调整顺序；移除仅影响显示。</p>{interfacePref.value.order.map(kind=><div className="shortcut-setting" key={kind}><span>{shortcutLabels[kind]}</span><span className="spacer"/><button className="button subtle" disabled={!interfacePref.ready} onClick={()=>void save(()=>interfacePref.save({...interfacePref.value,hidden:interfacePref.value.hidden.includes(kind)?interfacePref.value.hidden.filter(v=>v!==kind):[...interfacePref.value.hidden,kind]}))}>{interfacePref.value.hidden.includes(kind)?'重新添加':'删除入口'}</button></div>)}</div>}
 {category==='工作区'&&<><Field label="每日计划文件夹"><select value={ctx.bootstrap.settings.dailyPlanFolderId??''} onChange={e=>void save(()=>api('settings',{dailyPlanFolderId:e.target.value}))}>{ctx.nodes.filter(n=>n.kind==='folder').map(n=><option value={n.id} key={n.id}>{n.title}</option>)}</select></Field><button className="settings-link" onClick={()=>void save(()=>bridge().exportFile('json'))}>导出空间备份</button><Field label="服务地址"><input type="url" value={server} onChange={e=>setServer(e.target.value)}/></Field><button className="button" onClick={()=>void save(async()=>{await bridge().configure(server);onOpenChange(false);onLogout();})}>更换服务并退出当前账号</button></>}
 {category==='快捷键'&&<ShortcutsSettings/>}
 {category==='关于'&&<p className="settings-description">A · 每日计划与记录<br/>桌面版 1.0.0</p>}
 {error&&<div className="error">{error}</div>}</div></section></div></Modal></>;
}
import { useApp as ReactUseApp } from './lib/api';
