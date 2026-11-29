import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { bearer } from 'better-auth/plugins';
import { db } from '../db/index.js';
const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3001';
export const auth = betterAuth({ database: prismaAdapter(db, { provider: 'postgresql' }), baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  user: { additionalFields: { timezone: { type: 'string', defaultValue: 'Asia/Shanghai', input: true } } },
  trustedOrigins: [baseURL], plugins: [bearer()], advanced: { disableOriginCheck: false }
});
