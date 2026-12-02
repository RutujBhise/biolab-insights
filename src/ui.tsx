import React, { useEffect, useRef } from 'react';
import type { Status } from './sim';
import { IconAlarm, IconCycle, IconOptimal, IconPaused, IconWarning } from './icons';

const META: Record<Status, { label: string; Icon: (p: { size?: number }) => React.ReactElement; tone: string }> = {
  optimal: { label: 'Optimal', Icon: IconOptimal, tone: 'optimal' },
  warning: { label: 'Warning', Icon: IconWarning, tone: 'warning' },
  alarm: { label: 'Alarm', Icon: IconAlarm, tone: 'alarm' },
  regulating: { label: 'Regulating', Icon: IconCycle, tone: 'neutral' },
  paused: { label: 'Paused', Icon: IconPaused, tone: 'neutral' },
};
export const statusLabel = (s: Status) => META[s].label;
export const StatusIcon = ({ status, size = 16 }: { status: Status; size?: number }) => {
  const I = META[status].Icon; return <I size={size} />;
};

export function StatusBadge({ status, label, pulse }: { status: Status; label?: string; pulse?: boolean }) {
  const m = META[status];
  return (
    <span className={`badge tone-${m.tone}${pulse ? ' pulse' : ''}`}>
      <m.Icon size={16} />
      <span>{label ?? m.label}</span>
    </span>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function trapTab(e: React.KeyboardEvent, root: HTMLElement | null) {
  if (e.key !== 'Tab' || !root) return;
  const els = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function Modal({ labelledBy, onClose, children, width = 480, className = '', initialFocus }: {
  labelledBy: string; onClose: () => void; children: React.ReactNode; width?: number; className?: string;
  initialFocus?: React.RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      const target = initialFocus?.current ?? ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current;
      target?.focus();
    }, 0);
    return () => { window.clearTimeout(t); if (prev && document.contains(prev)) prev.focus(); };
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        ref={ref} tabIndex={-1} style={{ maxWidth: width }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } trapTab(e, ref.current); }}>
        {children}
      </div>
    </div>
  );
}

export const fmtTime = (t: number, sec = false) =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });
export const fmtStamp = (t: number) => {
  const d = new Date(t); const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
export const signed = (v: number, d = 0) => { const a = Math.abs(v).toFixed(d); return `${Number(a) === 0 ? '' : v < 0 ? '−' : '+'}${a}`; };
export const ago = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
