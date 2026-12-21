import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {fromNodeHeaders} from 'better-auth/node';
import {auth} from '../auth/index.js';
import {db} from '../db/index.js';
import {AppError,fail} from '../services/common.js';
import {registerBusinessRoutes,type Handler} from './business.js';
import {API_VERSION} from '../version.js';
export async function registerRoutes(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const err = error as Error;
    if (err instanceof z.ZodError) return reply.code(400).send({ error: { code: 'VALIDATION', message: err.issues.map(i=>i.message).join('；') }, requestId: request.id });
    if (err instanceof AppError) return reply.code(err.status).send({ error: { code: err.code, message: err.message }, requestId: request.id });
    if((err as Error&{statusCode?:number}).statusCode===429)return reply.code(429).send({error:{code:'RATE_LIMITED',message:'请求过于频繁，请稍后重试'},requestId:request.id});
    if((err as Error&{statusCode?:number}).statusCode===413)return reply.code(413).send({error:{code:'TOO_LARGE',message:'请求超过允许大小；共享快照上限为 64 MiB，请减少共享附件'},requestId:request.id});
    const diagnostic=err as Error&{code?:string;cause?:{code?:string};meta?:{code?:string;modelName?:string}};
    app.log.error({ requestId: request.id, method:request.method, path:request.routeOptions.url, name:err.name,code:diagnostic.code,causeCode:diagnostic.cause?.code,databaseCode:diagnostic.meta?.code,model:diagnostic.meta?.modelName }, 'request failed');
    reply.code(500).send({ error: { code: 'INTERNAL', message: '服务暂时无法完成请求，请重试' }, requestId: request.id });
  });
  app.route({ method: ['GET','POST'], url: '/api/auth/*', handler: async (request, reply) => {
    const url = new URL(request.url, process.env.BETTER_AUTH_URL ?? 'http://localhost:3001');
    const response = await auth.handler(new Request(url, { method: request.method, headers: fromNodeHeaders(request.headers), ...(request.body ? { body: JSON.stringify(request.body) } : {}) }));
    reply.status(response.status); response.headers.forEach((v,k)=>reply.header(k,v)); return reply.send(await response.text());
  } });
  app.get('/api/health', async () => ({ status: 'ok' }));
  app.get('/api/ready', async (_request, reply) => { try { await db.$queryRaw`SELECT 1`; return { status: 'ready', version: API_VERSION }; } catch { return reply.code(503).send({ status: 'unavailable' }); } });
  const route = (method: 'GET'|'POST'|'PUT'|'PATCH'|'DELETE', path: string, handler: Handler, envelope = true) => app.route({ method, url: `/api/v1${path}`,...(path==='/publisher/snapshot'?{bodyLimit:64*1024*1024}:{}), handler: async request => {
    if(process.env.ALLOW_LEGACY_PRIVATE_API!=='true'&&!/^\/(cloud\/|publisher(?:\/|$)|shares(?:\/|$)|shared\/|record-tasks\/|comments\/)/.test(path))fail('LOCAL_ONLY','私人数据由桌面本地空间处理',403);
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) fail('UNAUTHORIZED', '请先登录', 401);
    const data = await handler({ ownerId: session.user.id, params: request.params as Record<string,string>, query: request.query as Record<string,string>, body: request.body });
    return envelope ? { data } : data;
  } });
  registerBusinessRoutes(route);
}
