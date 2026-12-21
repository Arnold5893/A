import {unified} from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type {EditorNode} from '../contracts/index.js';
import {isImageSource,isImageWidth} from '../contracts/images.js';
import {parseCalloutHeader} from './callout.js';
type Ast={type:string;value?:string;depth?:number;checked?:boolean|null;ordered?:boolean;start?:number;url?:string;alt?:string;title?:string|null;lang?:string;children?:Ast[]};
const text=(value:string):EditorNode=>({type:'text',text:value});
const paragraph=(value:string):EditorNode=>({type:'paragraph',...(value?{content:[text(value)]}:{})});
const safeHref=(href:string)=>/^(https?:|mailto:)/i.test(href);
// Obsidian 的 ==高亮== 不是 CommonMark；先换成 <mark> 再交给 remark，代码块与行内代码原样保留。
function normalizeHighlight(source:string){
 let fenced=false;
 return source.split('\n').map(line=>{
  if(/^\s{0,3}(```|~~~)/.test(line)){fenced=!fenced;return line;}
  if(fenced)return line;
  return line.split(/(`[^`]*`)/g).map(part=>part.startsWith('`')?part:part.replace(/(^|[^=\\])==((?:\\=|[^=\n])+)==/g,'$1<mark>$2</mark>')).join('');
 }).join('\n');
}
function imageAttributes(html:string){
 const attr=(name:string)=>{const value=new RegExp(name+`\\s*=\\s*(["'])(.*?)\\1`,'i').exec(html)?.[2]??'';return value.replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');};
 return {src:attr('src')||null,alt:attr('alt'),width:Number(attr('width')),...(/\btitle\s*=/i.test(html)?{title:attr('title')}:{})};
}
export function convertMarkdown(value: string, readImage:(html:string)=>{src:string|null;alt:string;width:number;title?:string}=imageAttributes) {
  const ast = unified().use(remarkParse).use(remarkGfm).parse(normalizeHighlight(value)) as Ast; const warnings: string[] = [];
  const withHighlight=(node:EditorNode):EditorNode=>node.type==='text'?{...node,marks:[...(node.marks??[]).filter(mark=>mark.type!=='highlight'),{type:'highlight'}]}:{...node,...(node.content?{content:node.content.map(withHighlight)}:{})};
  const children = (n: Ast):EditorNode[] => {
    let highlighted=false;const result:EditorNode[]=[];
    for(const child of n.children??[]){if(child.type==='html'&&/^\s*<mark>\s*$/.test(child.value??'')){highlighted=true;continue;}if(child.type==='html'&&/^\s*<\/mark>\s*$/.test(child.value??'')){highlighted=false;continue;}const converted=convert(child);result.push(...(highlighted?converted.map(withHighlight):converted));}
    return result;
  };
  const mark = (n: Ast, type: string, attrs?: Record<string,string>) => children(n).map(c=>({...c, marks:[...(c.marks??[]),{type,...(attrs?{attrs}:{})}]}));
  function convert(n: Ast): EditorNode[] {
    switch(n.type) {
      case 'root': return children(n);
      case 'text': return n.value ? [text(n.value)] : [];
      case 'paragraph': {
        const result: EditorNode[] = []; let inline: EditorNode[] = [];
        const flush = () => { if (inline.length) result.push({type:'paragraph',content:inline}); inline = []; };
        for (const child of children(n)) { if (child.type === 'image') { flush(); result.push(child); } else inline.push(child); }
        flush(); return result.length ? result : [paragraph('')];
      }
      case 'heading': return [{type:'heading',attrs:{level:Math.min(n.depth??1,6)},content:children(n)}];
      case 'strong': return mark(n,'bold'); case 'emphasis': return mark(n,'italic'); case 'delete': return mark(n,'strike');
      case 'inlineCode': return [{...text(n.value??''),marks:[{type:'code'}]}];
      case 'code': return [{type:'codeBlock',attrs:{language:n.lang??null},content:n.value?[text(n.value)]:[]}];
      case 'break': return [{type:'hardBreak'}]; case 'thematicBreak': return [{type:'horizontalRule'}];
      case 'blockquote': {
        const first=n.children?.[0],head=first?.type==='paragraph'?first.children?.[0]:undefined;
        if(first?.type==='paragraph'&&head?.type==='text'){
          const value=head.value??'';const newline=value.indexOf('\n');const firstLine=newline>=0?value.slice(0,newline):value;
          const header=parseCalloutHeader(firstLine);
          if(header){
            const remainder=newline>=0?value.slice(newline+1):'';
            const inline=[...(remainder?[{...head,value:remainder}]:[]),...(first.children?.slice(1)??[])];
            const content=children({...n,children:[...(inline.length?[{...first,children:inline}]:[]),...(n.children?.slice(1)??[])]});
            return [{type:'callout',attrs:{type:header.type,...(header.title?{title:header.title}:{}),...(header.fold?{fold:header.fold}:{})},content:content.length?content:[paragraph('')]}];
          }
        }
        return [{type:'blockquote',content:children(n)}];
      }
      case 'list': {
        const result: EditorNode[]=[]; let run: EditorNode | null=null;
        for(const item of n.children??[]) { const type=item.checked!=null?'taskList':n.ordered?'orderedList':'bulletList'; if((run as EditorNode | null)?.type!==type){run={type,attrs:type==='orderedList'?{start:n.start??1}:undefined,content:[]};result.push(run);}run!.content!.push({type:type==='taskList'?'taskItem':'listItem',...(type==='taskList'?{attrs:{checked:item.checked??false}}:{}),content:children(item)}); } return result;
      }
      case 'link': if(safeHref(n.url??''))return mark(n,'link',{href:n.url!});warnings.push('相对或不安全链接保留文字，未迁移目标');return children(n);
      case 'image': if(isImageSource(n.url))return [{type:'image',attrs:{src:n.url,alt:n.alt??'',...(n.title?{title:n.title}:{})}}];warnings.push('外部或不支持的图片未导入，仅保留替代文字');return [text(n.alt||'图片未导入')];
      case 'table': return [{type:'table',content:(n.children??[]).map((row,i)=>({type:'tableRow',content:(row.children??[]).map(cell=>({type:i===0?'tableHeader':'tableCell',content:[{type:'paragraph',content:children(cell)}]}))}))}];
      case 'html': {
        // Resized images export as HTML because Markdown has no standard width syntax.
        if (/^\s*<img\s[^>]*>\s*$/i.test(n.value??'')) {
          const {src,alt,width,title}=readImage(n.value!);
          if(isImageSource(src))return [{type:'image',attrs:{src,alt,...(title?{title}:{}),...(isImageWidth(width)?{width}:{})}}];
        }
        warnings.push('HTML 按可见文字保留，不执行脚本');return n.value?[text(n.value)]:[];
      }
      case 'definition': warnings.push('引用链接定义保留为文字');return [paragraph(n.url??'')];
      default: if(n.children)return children(n);if(n.value)return[text(n.value)];warnings.push(`未支持的对象：${n.type}`);return[];
    }
  }
  const content=convert(ast);return {content:{type:'doc',content:content.length?content:[paragraph('')]} as EditorNode,warnings:[...new Set(warnings)]};
}
