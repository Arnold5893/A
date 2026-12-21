import type { EditorNode, TaskDTO } from '../contracts/index.js';
import { isImageWidth } from '../contracts/images.js';
import { formatCalloutHeader } from './callout.js';
const cell=(text:string)=>text.replaceAll('|','\\|').replaceAll('\n','<br>');
/** 纯文本导出时转义 Markdown 语义字符，保证再次导入后仍是原文。 */
const escapeText=(text:string)=>text.replace(/[\\`*_\[\]<>~&]/g,ch=>'\\'+ch).replace(/==/g,'\\=\\=').replace(/^([ \t]*)([#>+\-=])/gm,'$1\\$2').replace(/^([ \t]*)(\d{1,9})([.)])/gm,'$1$2\\$3');
const plainText=(node:EditorNode):string=>(node.text??'')+(node.content?.map(plainText).join('')??'');
const htmlAttribute=(value:unknown)=>String(value??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\n',' ');
export function documentMarkdown(node:EditorNode,tasks:Map<string,TaskDTO>,depth=0):string{
 const children=()=>node.content?.map(n=>documentMarkdown(n,tasks,depth)).join('')??'';
 if(node.type==='text'){
  let text=node.marks?.some(mark=>mark.type==='code')?node.text??'':escapeText(node.text??'');
  for(const mark of node.marks??[]){if(mark.type==='bold')text='**'+text+'**';if(mark.type==='italic')text='*'+text+'*';if(mark.type==='strike')text='~~'+text+'~~';if(mark.type==='code')text='`'+text+'`';if(mark.type==='link')text='['+text+']('+String(mark.attrs?.href??'')+')';if(mark.type==='highlight')text='=='+text+'==';}
  return text;
 }
 if(node.type==='taskReference'){const task=tasks.get(String(node.attrs?.taskId));return task?'- ['+(task.completed?'x':' ')+'] '+escapeText(task.title).replace(/\n/g,' ')+'\n':'';}
 if(node.type==='hardBreak')return '  \n';
 if(node.type==='heading')return '#'.repeat(Number(node.attrs?.level)||1)+' '+children()+'\n\n';
 if(node.type==='paragraph')return children()+'\n\n';
 if(node.type==='blockquote')return children().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
 if(node.type==='callout')return '> '+formatCalloutHeader(node.attrs)+'\n'+children().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
 if(node.type==='codeBlock')return '\`\`\`'+String(node.attrs?.language??'')+'\n'+plainText(node)+'\n\`\`\`\n\n';
 if(node.type==='horizontalRule')return '---\n\n';
 if(node.type==='image'){const title=typeof node.attrs?.title==='string'&&node.attrs.title?' title="'+htmlAttribute(node.attrs.title)+'"':'';return isImageWidth(node.attrs?.width)?'<img src="'+htmlAttribute(node.attrs?.src)+'" alt="'+htmlAttribute(node.attrs?.alt)+'"'+title+' width="'+node.attrs.width+'" />\n\n':'!['+String(node.attrs?.alt??'').replaceAll('\\','\\\\').replaceAll('[','\\[').replaceAll(']','\\]').replaceAll('\n',' ')+']('+String(node.attrs?.src??'')+(typeof node.attrs?.title==='string'&&node.attrs.title?' "'+String(node.attrs.title).replaceAll('\\','\\\\').replaceAll('"','\\"').replace(/\r?\n/g,' ')+'"':'')+')\n\n';}
 if(['bulletList','orderedList','taskList'].includes(node.type)){const start=node.type==='orderedList'?Math.max(1,Number(node.attrs?.start??1)||1):1;return (node.content??[]).map((item,i)=>{const prefix=node.type==='taskList'?'- ['+(item.attrs?.checked?'x':' ')+'] ':node.type==='orderedList'?(start+i)+'. ':'- ';return prefix+(item.content??[]).map(n=>documentMarkdown(n,tasks,depth+1)).join('').trim().replaceAll('\n','\n  ');}).join('\n')+'\n\n';}
 if(node.type==='table'){
  const rows=(node.content??[]).map(row=>(row.content??[]).map(c=>cell((c.content??[]).map(n=>documentMarkdown(n,tasks)).join('').trim())));
  if(!rows.length)return '';
  const width=Math.max(1,...rows.map(row=>row.length)),pad=(row:string[])=>[...row,...Array(width-row.length).fill('')],header=pad(rows[0]);
  return '| '+header.join(' | ')+' |\n| '+header.map(()=>'---').join(' | ')+' |\n'+rows.slice(1).map(r=>'| '+pad(r).join(' | ')+' |').join('\n')+'\n\n';
 }
 if(node.type==='columns')return '<div data-columns="'+(node.content?.length??0)+'">\n\n'+(node.content??[]).map((column,i)=>'<section data-column="'+(i+1)+'">\n\n'+documentMarkdown(column,tasks)+'\n</section>').join('\n\n')+'\n\n</div>\n\n';
 if(node.type==='calendarView'||node.type==='recordView'||node.type==='documentCollection')return '> 嵌入'+({calendarView:'日历',recordView:'总记录视图',documentCollection:'文档集合'}[node.type])+' · 配置：'+JSON.stringify(node.attrs??{})+'\n\n';
 return children();
}
