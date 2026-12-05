import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import mammoth from 'mammoth';
import iconv from 'iconv-lite';
import { unzipSync } from 'fflate';
import { parseHTML } from 'linkedom';
import { IMPORT_LIMITS, type EditorNode } from '../../../../../packages/contracts/index.js';
import { isImageSource, isImageWidth } from '../../../../../packages/contracts/images.js';
type Ast = { type: string; value?: string; depth?: number; checked?: boolean | null; ordered?: boolean; start?: number; url?: string; alt?: string; lang?: string; children?: Ast[] };
const text = (value: string): EditorNode => ({ type: 'text', text: value });
const paragraph = (value: string): EditorNode => ({ type: 'paragraph', ...(value ? { content: [text(value)] } : {}) });
const safeHref = (href: string) => /^(https?:|mailto:)/i.test(href);
export function decodeText(buffer: Buffer, encoding?: string) {
  let value: string;
  const bom = buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le' : buffer[0] === 0xfe && buffer[1] === 0xff ? 'utf-16be' : undefined;
  const codec = encoding ?? bom ?? 'utf-8';
  if (codec === 'gb18030') { value = iconv.decode(buffer, 'gb18030'); if (value.includes('\ufffd')) throw new Error('编码无法可靠识别，请选择其他编码'); }
  else { try { value = new TextDecoder(codec, { fatal: true }).decode(buffer); } catch { throw new Error('无法解码，请选择 UTF-8、UTF-16 LE/BE 或 GB18030 后重试'); } }
  return value.replace(/^\ufeff/, '');
}
export function convertMarkdown(value: string) {
  const ast = unified().use(remarkParse).use(remarkGfm).parse(value) as Ast; const warnings: string[] = [];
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
        const match=head?.type==='text'?/^\[!callout\](?: ([^\n]*))?(?:\n|$)/.exec(head.value??''):null;
        if(match){const remainder=head!.value!.slice(match[0].length);const inline=[...(remainder?[{...head!,value:remainder}]:[]),...(first?.children?.slice(1)??[])];const content=children({...n,children:[...(inline.length?[{...first!,children:inline}]:[]),...(n.children?.slice(1)??[])]});return [{type:'callout',attrs:{icon:match[1]?.slice(0,32)||'💡'},content:content.length?content:[paragraph('')]}];}
        return [{type:'blockquote',content:children(n)}];
      }
      case 'list': {
        const result: EditorNode[]=[]; let run: EditorNode | null=null;
        for(const item of n.children??[]) { const type=item.checked!=null?'taskList':n.ordered?'orderedList':'bulletList'; if((run as EditorNode | null)?.type!==type){run={type,attrs:type==='orderedList'?{start:n.start??1}:undefined,content:[]};result.push(run);}run!.content!.push({type:type==='taskList'?'taskItem':'listItem',...(type==='taskList'?{attrs:{checked:item.checked??false}}:{}),content:children(item)}); } return result;
      }
      case 'link': if(safeHref(n.url??''))return mark(n,'link',{href:n.url!});warnings.push('相对或不安全链接保留文字，未迁移目标');return children(n);
      case 'image': if(isImageSource(n.url))return [{type:'image',attrs:{src:n.url,alt:n.alt??''}}];warnings.push('外部或不支持的图片未导入，仅保留替代文字');return [text(n.alt||'图片未导入')];
      case 'table': return [{type:'table',content:(n.children??[]).map((row,i)=>({type:'tableRow',content:(row.children??[]).map(cell=>({type:i===0?'tableHeader':'tableCell',content:[{type:'paragraph',content:children(cell)}]}))}))}];
      case 'html': {
        // Resized images export as HTML because Markdown has no standard width syntax.
        if (/^\s*<img\s[^>]*>\s*$/i.test(n.value??'')) {
          const {document}=parseHTML(n.value!);const image=document.querySelector('img');
          const src=image?.getAttribute('src'),width=Number(image?.getAttribute('width'));
          if(isImageSource(src))return [{type:'image',attrs:{src,alt:image?.getAttribute('alt')??'',...(isImageWidth(width)?{width}:{})}}];
        }
        warnings.push('HTML 按可见文字保留，不执行脚本');return n.value?[text(n.value)]:[];
      }
      case 'definition': warnings.push('引用链接定义保留为文字');return [paragraph(n.url??'')];
      default: if(n.children)return children(n);if(n.value)return[text(n.value)];warnings.push(`未支持的对象：${n.type}`);return[];
    }
  }
  const content=convert(ast);return {content:{type:'doc',content:content.length?content:[paragraph('')]} as EditorNode,warnings:[...new Set(warnings)]};
}
export function checkDocx(buffer: Buffer) {
  // ZIP central-directory sizes are inspected before inflation, then verified by fflate.
  let total=0;let count=0;
  for(let i=0;i+46<buffer.length;i++)if(buffer.readUInt32LE(i)===0x02014b50){const flags=buffer.readUInt16LE(i+8);const unpacked=buffer.readUInt32LE(i+24);if(flags&1)throw new Error('不支持加密 Word 文件');total+=unpacked;count++;if(total>IMPORT_LIMITS.unpacked)throw new Error('DOCX 解包内容超过 50 MiB');i+=45+buffer.readUInt16LE(i+28)+buffer.readUInt16LE(i+30)+buffer.readUInt16LE(i+32);}
  if(!count)throw new Error('DOCX 文件损坏或不是有效的 ZIP 容器');
  const files=unzipSync(buffer,{filter:entry=>entry.name==='word/document.xml'||entry.name==='[Content_Types].xml'});
  if(!files['word/document.xml']||!files['[Content_Types].xml'])throw new Error('缺少 Word 文档内容');
  return new TextDecoder().decode(files['word/document.xml']);
}
export async function convertDocx(buffer: Buffer) {
  const xml=checkDocx(buffer); const warnings:string[]=[];
  if(/<(?:m:oMath|w:comment|w:ins|w:del|w:object|w:drawing)/.test(xml))warnings.push('公式、批注、修订、图片或复杂对象可能只保留可读文字');
  const converted=await mammoth.convertToHtml({buffer},{externalFileAccess:false,convertImage:mammoth.images.imgElement(async()=>({src:'',alt:'图片未导入'}))});
  warnings.push(...converted.messages.map(m=>m.message));
  const {document}=parseHTML(`<main>${converted.value}</main>`);
  function inline(node: globalThis.Node): EditorNode[] {
    if(node.nodeType===3)return node.textContent?[text(node.textContent)]:[];
    const el=node as Element;const tag=el.tagName?.toLowerCase(); if(['script','style','iframe','object'].includes(tag))return[];
    if(tag==='img'){warnings.push('图片未导入');return[text(el.getAttribute('alt')||'图片未导入')];}
    if(tag==='br')return[{type:'hardBreak'}];
    const parts=Array.from(el.childNodes).flatMap(inline); const kind=tag==='strong'||tag==='b'?'bold':tag==='em'||tag==='i'?'italic':tag==='code'?'code':tag==='a'&&safeHref(el.getAttribute('href')??'')?'link':null;
    return kind?parts.map(n=>({...n,marks:[...(n.marks??[]),{type:kind,...(kind==='link'?{attrs:{href:el.getAttribute('href')!}}:{})}]})):parts;
  }
  function block(el: Element): EditorNode[] {
    const tag=el.tagName.toLowerCase();
    if(/^h[1-6]$/.test(tag))return[{type:'heading',attrs:{level:Math.min(Number(tag[1]),6)},content:inline(el)}];
    if(tag==='ul'||tag==='ol')return[{type:tag==='ul'?'bulletList':'orderedList',content:Array.from(el.children).map(li=>({type:'listItem',content:[{type:'paragraph',content:inline(li)}]}))}];
    if(tag==='table')return[{type:'table',content:Array.from(el.querySelectorAll('tr')).map(tr=>({type:'tableRow',content:Array.from(tr.children).map(td=>({type:td.tagName.toLowerCase()==='th'?'tableHeader':'tableCell',content:[{type:'paragraph',content:inline(td)}]}))}))}];
    if(tag==='blockquote')return[{type:'blockquote',content:Array.from(el.children).flatMap(block)}];
    return[{type:'paragraph',content:inline(el)}];
  }
  const content=Array.from(document.querySelector('main')!.children).flatMap(el=>block(el as unknown as Element));
  return{content:{type:'doc',content:content.length?content:[paragraph('')]}as EditorNode,warnings:[...new Set(warnings)]};
}
export async function convertFile(buffer: Buffer, name: string, encoding?: string) {
  if(buffer.length>IMPORT_LIMITS.bytes)throw new Error('单文件超过 10 MiB');
  const format=name.split('.').at(-1)?.toLowerCase();
  if(!['md','txt','docx'].includes(format??''))throw new Error('仅支持 .md、.txt、.docx；.doc 请先另存为 .docx');
  const result=format==='docx'?await convertDocx(buffer):format==='md'?convertMarkdown(decodeText(buffer,encoding)):{content:{type:'doc',content:decodeText(buffer,encoding).split(/\r?\n/).map(paragraph)}as EditorNode,warnings:[]};
  if(Buffer.byteLength(JSON.stringify(result.content))>IMPORT_LIMITS.jsonBytes)throw new Error('转换后内容超过保存限制');
  return{...result,title:name.replace(/\.(md|txt|docx)$/i,''),schemaVersion:1,sourceName:name,sourceFormat:format,converterVersion:'1.0.0'};
}
