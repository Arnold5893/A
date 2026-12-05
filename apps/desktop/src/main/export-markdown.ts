import type { EditorNode, TaskDTO } from '../../../../packages/contracts/index.js';
import { isImageWidth } from '../../../../packages/contracts/images.js';
const cell=(text:string)=>text.replaceAll('|','\\|').replaceAll('\n','<br>');
const htmlAttribute=(value:unknown)=>String(value??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\n',' ');
export function documentMarkdown(node:EditorNode,tasks:Map<string,TaskDTO>,depth=0):string{
 const children=()=>node.content?.map(n=>documentMarkdown(n,tasks,depth)).join('')??'';
 if(node.type==='text'){
  let text=node.text??'';
  for(const mark of node.marks??[]){if(mark.type==='bold')text='**'+text+'**';if(mark.type==='italic')text='*'+text+'*';if(mark.type==='strike')text='~~'+text+'~~';if(mark.type==='code')text='`'+text+'`';if(mark.type==='link')text='['+text+']('+String(mark.attrs?.href??'')+')';if(mark.type==='highlight')text='<mark>'+text+'</mark>';}
  return text;
 }
 if(node.type==='taskReference'){const task=tasks.get(String(node.attrs?.taskId));return task?'- ['+(task.completed?'x':' ')+'] '+task.title+'\n':'';}
 if(node.type==='hardBreak')return '  \n';
 if(node.type==='heading')return '#'.repeat(Number(node.attrs?.level)||1)+' '+children()+'\n\n';
 if(node.type==='paragraph')return children()+'\n\n';
 if(node.type==='blockquote')return children().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
 if(node.type==='callout')return '> [!callout] '+String(node.attrs?.icon??'💡').replaceAll('\n','')+'\n'+children().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
 if(node.type==='codeBlock')return '\`\`\`'+String(node.attrs?.language??'')+'\n'+children()+'\n\`\`\`\n\n';
 if(node.type==='horizontalRule')return '---\n\n';
 if(node.type==='image')return isImageWidth(node.attrs?.width)?'<img src="'+htmlAttribute(node.attrs?.src)+'" alt="'+htmlAttribute(node.attrs?.alt)+'" width="'+node.attrs.width+'" />\n\n':'!['+String(node.attrs?.alt??'').replaceAll('\\','\\\\').replaceAll('[','\\[').replaceAll(']','\\]').replaceAll('\n',' ')+']('+String(node.attrs?.src??'')+')\n\n';
 if(['bulletList','orderedList','taskList'].includes(node.type))return (node.content??[]).map((item,i)=>{const prefix=node.type==='taskList'?'- ['+(item.attrs?.checked?'x':' ')+'] ':node.type==='orderedList'?(i+1)+'. ':'- ';return prefix+(item.content??[]).map(n=>documentMarkdown(n,tasks,depth+1)).join('').trim().replaceAll('\n','\n  ');}).join('\n')+'\n\n';
 if(node.type==='table'){
  const rows=(node.content??[]).map(row=>(row.content??[]).map(c=>cell((c.content??[]).map(n=>documentMarkdown(n,tasks)).join('').trim())));
  if(!rows.length)return '';
  return '| '+rows[0].join(' | ')+' |\n| '+rows[0].map(()=>'---').join(' | ')+' |\n'+rows.slice(1).map(r=>'| '+r.join(' | ')+' |').join('\n')+'\n\n';
 }
 if(node.type==='columns')return '<div data-columns="'+(node.content?.length??0)+'">\n\n'+(node.content??[]).map((column,i)=>'<section data-column="'+(i+1)+'">\n\n'+documentMarkdown(column,tasks)+'\n</section>').join('\n\n')+'\n\n</div>\n\n';
 if(node.type==='calendarView'||node.type==='recordView'||node.type==='documentCollection')return '> 嵌入'+({calendarView:'日历',recordView:'总记录视图',documentCollection:'文档集合'}[node.type])+' · 配置：'+JSON.stringify(node.attrs??{})+'\n\n';
 return children();
}
