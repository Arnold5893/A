import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { resolve } from 'node:path';
export default defineConfig({
  main: { build: { externalizeDeps: false, outDir: resolve('apps/desktop/out/main'), rollupOptions: { input: { index: resolve('apps/desktop/src/main/index.ts'), 'import-worker': resolve('apps/desktop/src/main/imports/import-worker.ts'), 'local-worker':resolve('apps/desktop/src/main/local/worker.ts') }, external: ['electron','node:sqlite'] } } },
  preload: { build: { outDir: 'apps/desktop/out/preload', rollupOptions: { input: resolve('apps/desktop/src/preload/index.ts'), output: { format: 'cjs', entryFileNames: 'index.cjs' }, external: ['electron'] } } },
  renderer: { optimizeDeps: { include: ['@tiptap/core','@tiptap/react','@tiptap/starter-kit','@tiptap/extension-table','@tiptap/pm/state','@tiptap/pm/model','@tiptap/pm/view','@tiptap/pm/tables','@tiptap/pm/history'] }, resolve: { dedupe: ['@tiptap/core','@tiptap/pm','prosemirror-state','prosemirror-model','prosemirror-view','prosemirror-tables','prosemirror-history'] }, root: resolve('apps/desktop/src/renderer'), plugins: [react(), tailwind()], build: { outDir: resolve('apps/desktop/out/renderer'), rollupOptions: { input: resolve('apps/desktop/src/renderer/index.html') } } }
});
