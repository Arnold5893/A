import {useEffect,useRef,useState} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {useQuery} from '@tanstack/react-query';
import {MessageSquare,Check,X,Send} from 'lucide-react';
import type {CommentDTO,TaskDTO} from '../../../../../packages/contracts/index.js';
import {api,listApi,invalidate,useApp,useAction} from '../lib/api';
import {LoadState} from './ui';

/**
 * 一条记录只有一个讨论区：自己的空间写本机，别人的空间写服务器。
 * 这里不再区分「本地评论 / 共享讨论」——切换空间就是切换讨论区。
 */
export function Discussion({taskId,sharedOwner}:{taskId:string;sharedOwner?:string}){
 const {bootstrap}=useApp();const {run,pending}=useAction();
 const [body,setBody]=useState('');const [reply,setReply]=useState<CommentDTO|null>(null);const [items,setItems]=useState<CommentDTO[]>([]);const [cursor,setCursor]=useState<string|null>(null);const mutation=useRef(crypto.randomUUID());const [editing,setEditing]=useState<string|null>(null);
 const scope=sharedOwner?{scope:'shared',sharedOwnerId:sharedOwner}:{};
 const me=sharedOwner?bootstrap.cloudUser?.id:bootstrap.user.id;
 const query=useQuery({queryKey:['comments',taskId,sharedOwner??'local'],refetchInterval:sharedOwner?15000:false,queryFn:()=>listApi<CommentDTO>('comments',{id:taskId,...scope})});
 useEffect(()=>{if(query.data){setItems(query.data.data);setCursor(query.data.meta.nextCursor);}},[query.data]);
 const refresh=async()=>{await query.refetch();invalidate();};
 const send=async()=>{await api('comment',{id:taskId,...scope,body,clientMutationId:mutation.current,...(reply?{rootId:reply.rootId??reply.id,replyToId:reply.id}:{})});mutation.current=crypto.randomUUID();setBody('');setReply(null);await refresh();};
 const edit=async(comment:CommentDTO,input:HTMLInputElement)=>{await api('editComment',{id:comment.id,...scope,body:input.value});setEditing(null);await refresh();};
 const remove=async(comment:CommentDTO)=>{await api('deleteComment',{id:comment.id,...scope});await refresh();};
 const item=(comment:CommentDTO)=><div className={`comment ${comment.rootId?'reply':''}`} key={comment.id}>
  <span className="avatar">{comment.authorName.slice(0,1)}</span>
  <div className="comment-main">
   <div className="comment-meta"><strong>{comment.authorName}</strong><time dateTime={comment.createdAt}>{stamp(comment.createdAt)}</time></div>
   {editing===comment.id
    ?<form onSubmit={event=>{event.preventDefault();const input=event.currentTarget.elements.namedItem('body')as HTMLInputElement;void run(()=>edit(comment,input));}}><input name="body" defaultValue={comment.body} aria-label="编辑评论"/><button className="button" aria-label="保存评论"><Check size={14}/></button></form>
    :<p>{comment.body}</p>}
   {!comment.deletedAt&&<div className="comment-actions"><button onClick={()=>setReply(comment)}>回复</button>{comment.authorId===me&&<button onClick={()=>setEditing(comment.id)}>编辑</button>}{(comment.authorId===me||!sharedOwner)&&<button onClick={()=>void run(()=>remove(comment))}>删除</button>}</div>}
  </div>
 </div>;
 const roots=items.filter(comment=>!comment.rootId);
 const count=items.filter(comment=>!comment.deletedAt).length;
 return <section className="discussion" aria-label="讨论">
  <header className="discussion-head"><span>讨论</span>{count>0&&<span className="discussion-count">{count}</span>}</header>
  {query.error
   ?<LoadState error={query.error} retry={()=>void query.refetch()}/>
   :<div className="discussion-list">
    {items.length===0&&<p className="discussion-empty">还没有评论。</p>}
    {roots.map(root=><div key={root.id}>{item(root)}{items.filter(comment=>comment.rootId===root.id).map(item)}</div>)}
    {items.filter(comment=>comment.rootId&&!roots.some(root=>root.id===comment.rootId)).map(item)}
    {cursor&&<button className="button subtle" onClick={()=>void run(async()=>{const page=await listApi<CommentDTO>('comments',{id:taskId,cursor,...scope});setItems(old=>[...old,...page.data]);setCursor(page.meta.nextCursor);})}>加载更多</button>}
   </div>}
  {reply&&<div className="reply-target">回复 {reply.authorName}<button onClick={()=>setReply(null)} aria-label="取消回复"><X size={13}/></button></div>}
  <form className="comment-form" onSubmit={event=>{event.preventDefault();void run(send);}}>
   <textarea aria-label="评论内容" placeholder="添加评论…（回车发送，Shift+回车换行）" rows={1} value={body} onChange={event=>setBody(event.target.value)}
    onKeyDown={event=>{if(event.key!=='Enter'||event.shiftKey||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;event.preventDefault();if(!pending&&body.trim())void run(send);}} required/>
   <button type="submit" className="comment-send" aria-label="发送评论" disabled={pending||!body.trim()}><Send size={14}/></button>
  </form>
 </section>;
}

/** 总记录行内的讨论入口：徽标显示条数，点开就在行下方展开同一个讨论区。 */
export function DiscussionButton({task,sharedOwner}:{task:TaskDTO;sharedOwner?:string}){
 const [open,setOpen]=useState(false);const count=task.commentCount??0;
 return <Popover.Root open={open} onOpenChange={setOpen}>
  <Popover.Trigger asChild>
   <button type="button" className={`row-discussion ${count?'has-comments':''}`} aria-label={count?`讨论，${count} 条评论`:'讨论'} aria-expanded={open}
    onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>
    <MessageSquare size={13}/>{count>0&&<span>{count}</span>}
   </button>
  </Popover.Trigger>
  <Popover.Portal>
   <Popover.Content className="popover discussion-popover" side="bottom" align="start" sideOffset={6} collisionPadding={12} aria-label="讨论">
    <Discussion taskId={task.id} sharedOwner={sharedOwner}/>
   </Popover.Content>
  </Popover.Portal>
 </Popover.Root>;
}

const stamp=(value:string)=>{
 const date=new Date(value);if(Number.isNaN(date.getTime()))return '';
 const today=new Date();const same=date.toDateString()===today.toDateString();
 return same?date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):`${date.getMonth()+1}月${date.getDate()}日`;
};
