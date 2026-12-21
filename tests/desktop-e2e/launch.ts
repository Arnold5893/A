import {_electron as electron,type ElectronApplication} from '@playwright/test';
import {resolve} from 'node:path';

// CI 的 Windows runner 没有可用的图形会话，Electron 会在创建窗口前退出；
// 本地机器也可能缺少可用的 GPU。启动参数统一在这里拼接，额外参数由
// A_E2E_ARGS 注入（空格或逗号分隔），避免每个用例各写一份启动逻辑。
export function launchApp({userData,env={},timeout}:{userData:string;env?:Record<string,string|undefined>;timeout?:number}):Promise<ElectronApplication>{
  const extra=(process.env.A_E2E_ARGS??'').split(/[\s,]+/).filter(Boolean);
  const executable=process.env.A_TEST_EXECUTABLE;
  return electron.launch({
    ...(executable?{executablePath:resolve(executable)}:{}),
    args:executable?extra:[...extra,resolve('apps/desktop')],
    env:{
      ...process.env,
      A_USER_DATA:userData,
      A_DISABLE_UPDATE:'1',
      ...(process.env.A_TEST_RENDERER_URL?{ELECTRON_RENDERER_URL:process.env.A_TEST_RENDERER_URL}:{}),
      ...env
    },
    ...(timeout?{timeout}:{})
  });
}
