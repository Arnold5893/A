import { defineConfig } from '@playwright/test';
// 桌面端 E2E 依赖真实窗口渲染，鼠标悬停提示、布局测量在慢机器上偶发丢帧；
// CI 上重试一次可避免单次抖动把整条流水线打红，真实回归仍会连续失败。
export default defineConfig({testDir:'tests/desktop-e2e',timeout:60000,workers:1,retries:process.env.CI?1:0,reporter:'list',use:{trace:'retain-on-failure'}});
