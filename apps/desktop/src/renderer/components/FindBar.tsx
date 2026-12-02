import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { bridge } from '../lib/api';

/**
 * 页内查找（Ctrl+F）。
 * 走 Electron 的 webContents.findInPage，高亮和滚动都由 Chromium 负责，
 * 关掉时用 stopFindInPage('clearSelection') 清掉高亮。
 */
export function FindBar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [text, setText] = useState('');
  const [result, setResult] = useState({ matches: 0, active: 0 });

  // 打开时聚焦并全选，方便直接覆盖上一次的关键词
  useEffect(() => {
    if (!open) return;
    const el = input.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [open]);

  // 关闭时清空高亮与状态
  useEffect(() => {
    if (open) return;
    window.clearTimeout(timer.current);
    setText('');
    setResult({ matches: 0, active: 0 });
    void bridge().findStop();
  }, [open]);

  // Esc 优先关查找条，别让全局快捷键先吃掉
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [open, onClose]);

  const run = (value: string, forward: boolean, findNext: boolean) => {
    if (!value) {
      void bridge().findStop();
      setResult({ matches: 0, active: 0 });
      return;
    }
    void bridge()
      .find({ text: value, forward, findNext })
      .then(setResult)
      .catch(() => setResult({ matches: 0, active: 0 }));
  };

  const change = (value: string) => {
    setText(value);
    window.clearTimeout(timer.current);
    // 稍作防抖：连续输入时不必每个字符都触发一次查找
    timer.current = window.setTimeout(() => run(value, true, false), 120);
  };

  if (!open) return null;

  const label = !text ? '' : result.matches ? `${result.active}/${result.matches}` : '无结果';

  return (
    <div className="find-bar" role="search">
      <input
        ref={input}
        value={text}
        placeholder="在页面中查找"
        aria-label="在页面中查找"
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            run(text, !event.shiftKey, true);
          }
        }}
      />
      <span className="find-count">{label}</span>
      <button
        type="button"
        className="icon-button"
        aria-label="上一个匹配"
        onClick={() => run(text, false, true)}
      >
        <ChevronUp size={16} />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="下一个匹配"
        onClick={() => run(text, true, true)}
      >
        <ChevronDown size={16} />
      </button>
      <button type="button" className="icon-button" aria-label="关闭查找" onClick={onClose}>
        <X size={16} />
      </button>
    </div>
  );
}
