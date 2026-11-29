import { parentPort, workerData } from 'node:worker_threads';
import { readFile, stat } from 'node:fs/promises';
import { convertFile } from './adapters.js';
import { IMPORT_LIMITS } from '../../../../../packages/contracts/index.js';
const input=workerData as {path:string;name:string;encoding?:string};
try{const info=await stat(input.path);if(info.size>IMPORT_LIMITS.bytes)throw new Error('单文件超过 10 MiB');const result=await convertFile(await readFile(input.path),input.name,input.encoding);parentPort?.postMessage({result});}catch(error){parentPort?.postMessage({error:error instanceof Error?error.message:'解析失败'});}
