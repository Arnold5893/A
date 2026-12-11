import 'dotenv/config';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { registerRoutes } from './routes/index.js';
export async function buildServer(options:{rateLimitMax?:number}={}) {
  z.string().min(32).parse(process.env.BETTER_AUTH_SECRET);
  z.string().url().parse(process.env.DATABASE_URL);
  const app = Fastify({trustProxy:process.env.TRUST_PROXY?process.env.TRUST_PROXY.split(',').map(v=>v.trim()):false, logger: { level: 'warn', redact: ['req.headers.authorization','req.headers.cookie','password','body'] }, bodyLimit: 12 * 1024 * 1024 });
  const rateLimitMax=z.coerce.number().int().min(1).max(100000).parse(options.rateLimitMax??process.env.API_RATE_LIMIT_MAX??300);
  await app.register(rateLimit, { max: rateLimitMax, timeWindow: '1 minute' });
  await registerRoutes(app); return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await buildServer(); await app.listen({ port: Number(process.env.PORT ?? 3001), host: process.env.HOST ?? '127.0.0.1' }); console.log('A API 已启动');
}
