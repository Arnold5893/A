import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'tests/desktop-e2e',testMatch:'local-first.spec.ts',timeout:60000,workers:1,reporter:'list',use:{trace:'retain-on-failure'}});
