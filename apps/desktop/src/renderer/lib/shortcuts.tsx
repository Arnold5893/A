import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  displayCombo,
  isMac,
  isTypingSensitive,
  normalizeKey,
  parseCombo,
  SHORTCUT_GROUPS,
  type Combo,
} from './shortcut-keys';

/* ───────────────────────── 展示 ───────────────────────── */

export function Kbd({ spec, title }: { spec: string; title?: string }) {
  return (
    <kbd className="kbd" title={title}>
      {displayCombo(spec)}
    </kbd>
  );
}

/* ───────────────────────── 匹配 ───────────────────────── */

function matches(event: KeyboardEvent, combo: Combo): boolean {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  if (combo.mod !== mod) return false;
  if (combo.shift !== event.shiftKey) return false;
  if (combo.alt !== event.altKey) return false;
  return normalizeKey(event.key) === combo.key;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable === true;
}

function hasOpenDialog(): boolean {
  return !!document.querySelector('[role="dialog"]:not([aria-hidden="true"])');
}

/* ───────────────────────── Hook ───────────────────────── */

export type ShortcutHandler = ((event: KeyboardEvent) => void) | null | undefined;

/**
 * 绑定一个「组合键 → 动作」表。
 * - 输入框内放行应用的 Mod 组合及 F1/Escape；编辑移动和删除仍交给输入框
 * - 弹窗打开时只放行 Escape 和 F1
 */
export function useShortcuts(bindings: Record<string, ShortcutHandler>, enabled = true) {
  const ref = useRef(bindings);
  ref.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const typing = isTyping(event.target);
      for (const spec of Object.keys(ref.current)) {
        const handler = ref.current[spec];
        if (!handler) continue;
        const combo = parseCombo(spec);
        if (!matches(event, combo)) continue;
        const escape = combo.key === 'Escape';
        const help = combo.key === 'F1';
        if (typing && !escape && !help && (!combo.mod || isTypingSensitive(combo.key))) return;
        if(escape&&document.querySelector('.find-bar'))return;
        if(hasOpenDialog()&&!help&&(!escape||document.querySelector('[role="dialog"][data-state="open"]')))return;
        event.preventDefault();
        event.stopPropagation();
        handler(event);
        return;
      }
    };
    const capture=(event:KeyboardEvent)=>{if(event.key!=='Escape')onKey(event);};
    const bubble=(event:KeyboardEvent)=>{if(event.key==='Escape')onKey(event);};
    window.addEventListener('keydown',capture,true);window.addEventListener('keydown',bubble);
    return()=>{window.removeEventListener('keydown',capture,true);window.removeEventListener('keydown',bubble);};
  }, [enabled]);
}

/** 只挂载、不渲染任何东西的组件，方便塞进任意 JSX */
export function ShortcutLayer({ bindings }: { bindings: Record<string, ShortcutHandler> }) {
  useShortcuts(bindings);
  return null;
}

/* ───────────────────────── 设置内容 ───────────────────────── */

export function ShortcutsSettings() {
  const [search,setSearch]=useState('');
  const term=search.trim().toLocaleLowerCase();
  const groups=SHORTCUT_GROUPS.map(group=>({...group,items:group.items.filter(item=>(group.name+' '+item.label+' '+[item.keys,...(item.alts??[])].map(displayCombo).join(' ')).toLocaleLowerCase().includes(term))})).filter(group=>group.items.length);
  return (
    <div aria-label="快捷键说明">
      <label className="settings-search shortcut-search"><Search size={18}/><input aria-label="搜索快捷键" placeholder="搜索操作或按键…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {!groups.length&&<p className="settings-search-empty">未找到相关快捷键</p>}
      <div className="shortcut-help">
        {groups.map((group) => (
          <section key={group.name}>
            <h3>{group.name}</h3>
            {group.items.map((item) => (
              <div className="shortcut-row" key={`${group.name}-${item.label}`}>
                <span>{item.label}</span>
                <div className="shortcut-combinations"><Kbd spec={item.keys} />
                {item.alts?.map((alt) => (
                  <Kbd key={alt} spec={alt} />
                ))}</div>
              </div>
            ))}
          </section>
        ))}
      </div>
      <p className="shortcut-foot">
        输入框内可使用应用的 {isMac ? '⌘' : 'Ctrl'} 组合、F1 和 Esc；文字移动、退格和删除仍由编辑器处理。数字键按当前侧栏可见入口的顺序对应，隐藏的入口不占编号。
      </p>
    </div>
  );
}
