import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
export default defineConfig({ root: 'apps/desktop/src/renderer', plugins: [react(), tailwind()], server: { port: 5173 } });
