import {DatabaseSync,type SQLInputValue} from 'node:sqlite';
import type {SqlDriverAdapterFactory} from '@prisma/client/runtime/client';
type Adapter=Awaited<ReturnType<SqlDriverAdapterFactory['connect']>>;
type Query=Parameters<Adapter['queryRaw']>[0];
type Result=Awaited<ReturnType<Adapter['queryRaw']>>;

// Uses Electron's bundled SQLite, avoiding an external service or native-addon ABI mismatch.
export class NodeSQLite implements SqlDriverAdapterFactory {
 readonly provider='sqlite' as const;readonly adapterName='a-node-sqlite';
 constructor(readonly connection:DatabaseSync,private readonly encode:(value:string)=>string=v=>v,private readonly decode:(value:string)=>string=v=>v){}
 async connect():Promise<Adapter>{
  const db=this.connection;
  // Prisma emits quoted column LIKE parameter/concatenation filters. Lower both operands for Unicode
  // search; matching stays in SQLite rather than a backtracking JavaScript regex.
  const sql=(value:string)=>value.replace(/((?:(?:"[^"]+"|`[^`]+`)\.)*(?:"[^"]+"|`[^`]+`))(\s+(?:NOT\s+)?LIKE\s+)(\?|\((?:'[^']*'|\s|\|\||\?)+\))/gi,'lower($1)$2lower($3)');
  const args=(q:Query):SQLInputValue[]=>q.args.map((v,i)=>{
   if(v==null)return null;
   if(q.argTypes[i]?.scalarType==='datetime')return new Date(v instanceof Date?v.getTime():typeof v==='number'?v:String(v)).toISOString();
   if(typeof v==='boolean')return Number(v);
   if(typeof v==='object'&&!(v instanceof Uint8Array))return this.encode(JSON.stringify(v));
   return typeof v==='string'?this.encode(v):v as SQLInputValue;
  });
  const queryRaw=async(q:Query):Promise<Result>=>{
   const statement=db.prepare(sql(q.sql));statement.setReadBigInts(true);statement.setReturnArrays(true);
   const columns=statement.columns();
   const types:number[]=columns.map(c=>{const t=(c.type??'').toUpperCase();return t.includes('BOOL')?5:t.includes('DATE')?10:t.includes('JSON')?11:t.includes('INT')?0:t.includes('REAL')||t.includes('FLOAT')?3:t.includes('BLOB')?13:7;});
   const rows=statement.all(...args(q)) as unknown as unknown[][];
   // Expressions (COUNT, aggregates) have no declared SQLite column type.
   columns.forEach((c,i)=>{if(!c.type){const value=rows.find(r=>r[i]!=null)?.[i];if(typeof value==='bigint')types[i]=1;else if(typeof value==='number')types[i]=3;}});
   const date=(v:unknown)=>{const text=String(v);return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(text)?text.replace(' ','T')+'Z':text).toISOString();};
   return {columnNames:columns.map(c=>c.name),columnTypes:types as Result['columnTypes'],rows:rows.map(row=>row.map((v,i)=>typeof v==='bigint'?(types[i]===1?v.toString():Number(v)):types[i]===10&&v!=null?date(v):typeof v==='string'?this.decode(v):v))};
  };
  const executeRaw=async(q:Query)=>Number(db.prepare(sql(q.sql)).run(...args(q)).changes);
  return {provider:this.provider,adapterName:this.adapterName,queryRaw,executeRaw,
   executeScript:async script=>{db.exec(script);},dispose:async()=>{},getConnectionInfo:()=>({supportsRelationJoins:false,maxBindValues:999}),
   startTransaction:async()=>{const nested=db.isTransaction;db.exec(nested?'SAVEPOINT domain_transaction':'BEGIN IMMEDIATE');let done=false;return {provider:this.provider,adapterName:this.adapterName,queryRaw,executeRaw,options:{usePhantomQuery:true},commit:async()=>{if(!done){db.exec(nested?'RELEASE domain_transaction':'COMMIT');done=true;}},rollback:async()=>{if(!done){db.exec(nested?'ROLLBACK TO domain_transaction; RELEASE domain_transaction':'ROLLBACK');done=true;}}};}
  };
 }
}
