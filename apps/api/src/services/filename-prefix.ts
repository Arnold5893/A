export function defaultDocumentName(base:string,date:string,folder:{prefixMode:string;prefixText:string}|null){
 const parts:string[]=[];
 if(folder?.prefixMode==='date'||folder?.prefixMode==='date-custom')parts.push(date);
 if(folder?.prefixMode==='custom'||folder?.prefixMode==='date-custom'){
  const text=folder.prefixText.trim();if(text)parts.push(text);
 }
 parts.push(base);
 return parts.join(' · ');
}
