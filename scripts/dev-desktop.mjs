import {runPnpm} from './pnpm-run.mjs';
const child=runPnpm(process.env.npm_execpath,['dev:desktop:ui']);
child.on('exit',code=>process.exit(code??0));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
