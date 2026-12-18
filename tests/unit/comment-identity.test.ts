import {it,expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalWorkspace} from '../../apps/desktop/src/main/local/workspace.js';

it('显示名可修改并作用于历史评论，记录列表带讨论条数',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'a-comments-'));
 const w=new LocalWorkspace(directory);
 try{
  await w.open();const boot=await w.request('bootstrap') as {data:{user:{name:string}}};
  const row=(await w.request('createTask',{title:'讨论条数',directRecords:true,recordDate:'2026-12-14'}) as {data:{id:string}}).data;
  await w.request('comment',{id:row.id,body:'第一条',clientMutationId:crypto.randomUUID()});
  await w.request('comment',{id:row.id,body:'第二条',clientMutationId:crypto.randomUUID()});
  const listed=await w.request('records',{dateFilter:{mode:'all'},limit:50}) as {data:{id:string;commentCount?:number}[]};
  expect(listed.data.find(task=>task.id===row.id)?.commentCount).toBe(2);

  // 显示名就是评论作者名：改名后历史评论一起显示新名字，而不是固化成写入时的旧名。
  await w.request('settings',{name:'冠冠'});
  const renamed=await w.request('comments',{id:row.id}) as {data:{authorName:string}[]};
  expect(renamed.data.every(comment=>comment.authorName==='冠冠')).toBe(true);
  expect(renamed.data[0].authorName).not.toBe(boot.data.user.name);
  await expect(w.request('settings',{name:'   '})).rejects.toThrow();

  const first=renamed.data[0] as unknown as {id:string};
  await w.request('deleteComment',{id:first.id});
  const afterDelete=await w.request('records',{dateFilter:{mode:'all'},limit:50}) as {data:{id:string;commentCount?:number}[]};
  expect(afterDelete.data.find(task=>task.id===row.id)?.commentCount).toBe(1);
 }finally{await w.close();await rm(directory,{recursive:true,force:true});}
},30000);
