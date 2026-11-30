import { transact } from '../db/index.js';
import { activeNodeIds, AppError, json } from './common.js';
import { initialize, ensureDailyIn } from './daily.js';

export async function resolveToday(ownerId:string,date:string,createIfDeleted=false){
 await initialize(ownerId);
 return transact(ownerId,async tx=>{
  const key={ownerId,contextKey:'today-content'};
  const preference=await tx.viewPreference.findUnique({where:{ownerId_contextKey:key}});
  const raw=preference?.settings as {mode?:string;id?:string}|undefined;
  let mode=raw?.mode==='document'?'document':raw?.mode==='none'?'none':'daily';
  const choice={mode,...(typeof raw?.id==='string'?{id:raw.id}:{})};
  let choiceVersion=preference?.version??0;
  if(mode==='none'&&createIfDeleted){const saved=await tx.viewPreference.upsert({where:{ownerId_contextKey:key},create:{...key,settings:{mode:'daily'}},update:{settings:{mode:'daily'},version:{increment:1}}});mode='daily';choiceVersion=saved.version;}
  const historyKey={ownerId,contextKey:'today-history'};
  const history=await tx.viewPreference.findUnique({where:{ownerId_contextKey:historyKey}});
  const stored=history?.settings as {documentIds?:unknown[];choiceVersion?:number}|undefined;
  const ids=Array.isArray(stored?.documentIds)?stored.documentIds.filter((id):id is string=>typeof id==='string'):[];
  const active=await activeNodeIds(tx,ownerId);
  const documents=await tx.node.findMany({where:{ownerId,kind:'document',id:{in:[...active]}},select:{id:true}});
  const available=new Set(documents.map(node=>node.id));
  const previous=ids.filter(id=>available.has(id));
  const remember=async(documentId:string|null)=>{
   const documentIds=documentId?[documentId,...previous.filter(id=>id!==documentId)]:previous;
   const settings={documentIds,choiceVersion};
   if(JSON.stringify(history?.settings)!==JSON.stringify(settings))await tx.viewPreference.upsert({where:{ownerId_contextKey:historyKey},create:{...historyKey,settings:json(settings)},update:{settings:json(settings),version:{increment:1}}});
  };
  const fallback=async()=>{
   const documentId=previous[0]??null;
   const next=documentId?{mode:'document',id:documentId}:{mode:'none'};
   const saved=await tx.viewPreference.upsert({where:{ownerId_contextKey:key},create:{...key,settings:json(next)},update:{settings:json(next),version:{increment:1}}});
   choiceVersion=saved.version;await remember(documentId);
   return {documentId,reason:'deleted' as const};
  };
  if(mode==='none'&&!createIfDeleted)return {documentId:null,reason:null};
  if(mode==='daily'&&!createIfDeleted&&stored?.choiceVersion===choiceVersion&&ids[0]&&!available.has(ids[0]))return fallback();
  if(mode==='document'){
   if(!choice.id||!available.has(choice.id))return fallback();
   await remember(choice.id);return {documentId:choice.id,reason:null};
  }
  try{
   const result=await ensureDailyIn(tx,ownerId,date,undefined,choice.id,createIfDeleted);
   await remember(result.documentId);return {...result,reason:null};
  }catch(error){
   if(!createIfDeleted&&error instanceof AppError&&['IN_TRASH','NOT_FOUND','NO_TEMPLATE','NO_FOLDER'].includes(error.code))return fallback();
   throw error;
  }
 });
}
