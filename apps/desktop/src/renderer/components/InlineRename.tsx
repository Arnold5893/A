import { useRef, useState } from 'react';
export function InlineRename({title,onSave,onCancel,onError}:{title:string;onSave:(title:string)=>Promise<void>;onCancel:()=>void;onError:(error:Error)=>void}){
 const [value,setValue]=useState(title);const finished=useRef(false);
 const submit=()=>{if(finished.current)return;finished.current=true;if(!value.trim()){onError(new Error('名称不能为空，已恢复原名'));onCancel();return;}if(value===title){onCancel();return;}void onSave(value).catch(error=>{finished.current=false;onError(error);});};
 return<input autoFocus className="tree-rename" aria-label="重命名" value={value} onChange={e=>setValue(e.target.value)} onFocus={e=>e.currentTarget.select()} onBlur={submit} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'){e.preventDefault();submit();}if(e.key==='Escape'){e.preventDefault();finished.current=true;onCancel();}}}/>;
}
