import {afterEach,describe,expect,it,vi} from 'vitest';
import {UpdateController} from '../../apps/desktop/src/main/update-controller.js';

describe('自动更新状态机',()=>{
 afterEach(()=>vi.useRealTimers());
 it('不支持自动更新的环境保持 disabled，不调用更新器',()=>{
  const check=vi.fn(async()=>{});
  const controller=new UpdateController({currentVersion:'1.1.0',supported:false,disabledReason:'开发环境不检查更新。'});
  controller.start(check,{schedule:false});
  expect(controller.status()).toMatchObject({phase:'disabled',disabledReason:'开发环境不检查更新。'});
  expect(controller.requestCheck()).toMatchObject({phase:'disabled'});
  expect(check).not.toHaveBeenCalled();
 });
 it('手动检查从 checking 到下载、就绪；重入不会重复调用更新器',async()=>{
  const check=vi.fn(async()=>{});
  const controller=new UpdateController({currentVersion:'1.1.0',supported:true});
  controller.start(check,{schedule:false});
  expect(controller.requestCheck()).toMatchObject({phase:'checking'});
  expect(controller.requestCheck().phase).toBe('checking');
  expect(check).toHaveBeenCalledTimes(1);
  controller.available({version:'1.2.0'});
  expect(controller.status()).toMatchObject({phase:'downloading',availableVersion:'1.2.0',progressPercent:0});
  controller.progress(62);
  expect(controller.status()).toMatchObject({phase:'downloading',progressPercent:62});
  controller.downloaded({version:'1.2.0'});
  expect(controller.status()).toMatchObject({phase:'ready',availableVersion:'1.2.0',progressPercent:100});
  expect(controller.isReady()).toBe(true);
  expect(controller.requestCheck().phase).toBe('ready');
  expect(check).toHaveBeenCalledTimes(1);
  await Promise.resolve();
 });
 it('无更新时回到空闲并记录检查时间',async()=>{
  const controller=new UpdateController({currentVersion:'1.1.0',supported:true,now:()=>new Date('2026-12-21T12:00:00Z')});
  controller.start(async()=>{}, {schedule:false});
  controller.notAvailable();
  expect(controller.status()).toMatchObject({phase:'idle',availableVersion:null,lastCheckedAt:'2026-12-21T12:00:00.000Z',error:null});
  await Promise.resolve();
 });
 it('更新失败给出可读错误并允许再次检查',async()=>{
  const check=vi.fn(async()=>{});
  const controller=new UpdateController({currentVersion:'1.1.0',supported:true});
  controller.start(check,{schedule:false});
  controller.requestCheck();
  controller.fail(new Error('network failed'));
  expect(controller.status().phase).toBe('error');
  expect(controller.status().error).toContain('网络');
  controller.requestCheck();
  expect(check).toHaveBeenCalledTimes(2);
  await Promise.resolve();
 });
 it('检查 Promise 被拒绝时也会进入错误状态',async()=>{
  const check=vi.fn(async()=>{throw new Error('network failed');});
  const controller=new UpdateController({currentVersion:'1.1.0',supported:true});
  controller.start(check,{schedule:false});
  controller.requestCheck();
  await Promise.resolve();
  await Promise.resolve();
  expect(controller.status().phase).toBe('error');
  expect(controller.status().error).toContain('网络');
 });
 it('按初始延迟和周期自动检查，关闭后不再触发',async()=>{
  vi.useFakeTimers();
  const check=vi.fn(async()=>{});
  const controller=new UpdateController({currentVersion:'1.1.0',supported:true,initialDelayMs:100,checkIntervalMs:1000});
  controller.start(check);
  expect(check).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(2);
  controller.stop();
  await vi.advanceTimersByTimeAsync(4000);
  expect(check).toHaveBeenCalledTimes(2);
 });
});
