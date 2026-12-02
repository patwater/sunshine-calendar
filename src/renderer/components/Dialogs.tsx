import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { MenuItem } from "./BankPanel";

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose(): void; wide?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? "modal wide" : "modal"} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

export function ConfirmDialog({ options, onResult }: { options: ConfirmOptions; onResult(ok: boolean): void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <Modal title={options.title} onClose={() => onResult(false)}>
      <p className="modal-message">{options.message}</p>
      <div className="modal-buttons">
        <button className="text-button" onClick={() => onResult(false)}>Cancel</button>
        <button ref={button} className={options.danger ? "text-button danger" : "text-button primary"} onClick={() => onResult(true)}>{options.confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function PromptDialog({ title, label, initial, confirmLabel, onResult }: { title: string; label: string; initial: string; confirmLabel: string; onResult(value: string | null): void }) {
  const [value, setValue] = useState(initial);
  return (
    <Modal title={title} onClose={() => onResult(null)}>
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onResult(value.trim()); }}>
        <label className="field">
          <span>{label}</span>
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <div className="modal-buttons">
          <button type="button" className="text-button" onClick={() => onResult(null)}>Cancel</button>
          <button type="submit" className="text-button primary" disabled={!value.trim()}>{confirmLabel}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ContextMenu({ items, x, y, onClose }: { items: MenuItem[]; x: number; y: number; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPosition({ left: Math.min(x, window.innerWidth - rect.width - 8), top: Math.min(y, window.innerHeight - rect.height - 8) });
  }, [x, y]);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", close);
    };
  }, [onClose]);
  return (
    <div className="context-menu" ref={ref} style={position} role="menu">
      {items.map((item, i) => item.separator ? <div key={i} className="menu-separator" /> : (
        <button key={i} role="menuitem" className={item.danger ? "menu-item danger" : "menu-item"} disabled={item.disabled}
          onClick={() => { onClose(); item.action?.(); }}>
          {item.label}
        </button>
      ))}
    </div>
  );
}
