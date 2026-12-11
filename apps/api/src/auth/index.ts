import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { bearer,emailOTP } from 'better-auth/plugins';
import {sendLoginCode} from './mail.js';
import { db } from '../db/index.js';
const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3001';
export const auth = betterAuth({ database: prismaAdapter(db, { provider: 'postgresql' }), baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  // OTP is the release login. Password auth is retained only for legacy test fixtures.
  emailAndPassword: { enabled: process.env.ALLOW_PASSWORD_AUTH==='true', minPasswordLength: 8 },
  user: { additionalFields: { timezone: { type: 'string', defaultValue: 'Asia/Shanghai', input: true } } },
  trustedOrigins: [baseURL], plugins: [bearer(),emailOTP({otpLength:6,expiresIn:300,allowedAttempts:5,storeOTP:'hashed',sendVerificationOTP:async({email,otp,type})=>{if(type==='sign-in')await sendLoginCode(email,otp);}})], advanced: { disableOriginCheck: false }
});
