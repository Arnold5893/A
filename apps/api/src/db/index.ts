import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../generated/prisma/client.js';
export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
export type Tx = Prisma.TransactionClient;
export { Prisma };
export async function transact<T>(ownerId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async tx => {
    // One owner's document mutations/ensure operations serialize across API instances.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId}, 0))`;
    return fn(tx);
  }, { timeout: 20000, maxWait: 30000 });
}
