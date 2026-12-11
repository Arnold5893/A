import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../generated/prisma/client.js';
import { AsyncLocalStorage } from 'node:async_hooks';
const context = new AsyncLocalStorage<PrismaClient>();
let cloud:PrismaClient|undefined;
export const db = new Proxy({} as PrismaClient,{get(_target,key){const client=context.getStore()??(cloud??=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})}));const value=Reflect.get(client,key);return typeof value==='function'?value.bind(client):value;}});
// One domain implementation; the desktop supplies its local adapter without HTTP or auth.
export function withDatabase<T>(client:PrismaClient,fn:()=>Promise<T>){return context.run(client,fn);}
export type Tx = Prisma.TransactionClient;
export { Prisma };
export async function transact<T>(ownerId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async tx => {
    // One owner's document mutations/ensure operations serialize across API instances.
    if(!context.getStore())await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId}, 0))`;
    return fn(tx);
  }, { timeout: 20000, maxWait: 30000 });
}
