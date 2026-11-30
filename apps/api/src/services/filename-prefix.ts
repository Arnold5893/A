export function defaultDocumentName(base:string|null,date:string,folder:{prefixMode:string;prefixText:string}|null){
 const parts:string[]=[];
 if(folder?.prefixMode==='date'||folder?.prefixMode==='date-custom')parts.push(date);
 if(folder?.prefixMode==='custom'||folder?.prefixMode==='date-custom'){
  const text=folder.prefixText.trim();if(text)parts.push(text);
 }
 // A missing title has no suffix. The placeholder is only used when the whole name is empty.
 const title=base?.trim();if(title)parts.push(title);
 return parts.join(' · ')||'未命名';
}
