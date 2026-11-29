import { createRoot, type Root } from 'react-dom/client';
import type { ReactNode } from 'react';
const rootKey:unique symbol=Symbol.for('a.renderer.react-root');
type MountedRoot={container:HTMLElement;root:Root};
const registry=globalThis as typeof globalThis & {[rootKey]?:MountedRoot};
// The entry module can execute again during Vite invalidation. Reuse the root:
// createRoot on an already-owned container leaves the previous tree's effects alive.
export function mountRenderer(children:ReactNode){
 const container=document.getElementById('root');
 if(!container)throw new Error('应用挂载容器不存在');
 let mounted=registry[rootKey];
 if(mounted&&mounted.container!==container){mounted.root.unmount();mounted=undefined;}
 if(!mounted){mounted={container,root:createRoot(container)};registry[rootKey]=mounted;}
 mounted.root.render(children);
}
