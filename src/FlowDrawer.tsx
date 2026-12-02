import React, { useEffect, useRef, useState } from 'react';
import { Channel, Chip, PROTOCOL, SHEAR_K, SYSTEM } from './sim';
import { IconMinus, IconPlus, IconWarning, IconX } from './icons';

const REASONS = ['Clear suspected bubble', 'Protocol step', 'Match other replicates', 'Other'];
const TRACK_MAX = 120;
const pos = (v: number) => Math.max(0, Math.min(1, v / TRACK_MAX));

export function FlowDrawer({ chip, initialChannel, onClose, onApply }: {
  chip: Chip; initialChannel: Channel; onClose: () => void;
  onApply: (ch: Channel, v: number, reason: string) => void;
}) {
  const [ch, setCh] = useState<Channel>(initialChannel);
  const [text, setText] = useState(String(chip.set[initialChannel]));
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [review, setReview] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  const timers = useRef<{ t?: number; i?: number; hold?: boolean }>({});
  const current = chip.set[ch];
  const v = Number(text.replace(',', '.'));
  const valid = text.trim() !== '' && isFinite(v) && v >= SYSTEM.min && v <= SYSTEM.max;
  const outside = valid && (v < PROTOCOL.min || v > PROTOCOL.max);
  const changed = valid && v !== current;
  const canReview = changed && reason !== '' && (reason !== 'Other' || note.trim() !== '');

  useEffect(() => { headRef.current?.focus(); return () => stop(); }, []);
  useEffect(() => { setText(String(chip.set[ch])); setReview(false); }, [ch]);

  const stepVal = (cur: number, dir: 1 | -1) => {
    const base = isFinite(cur) ? cur : current;
    const next = dir > 0 ? Math.floor(base / 5) * 5 + 5 : Math.ceil(base / 5) * 5 - 5;
    return Math.max(SYSTEM.min, Math.min(SYSTEM.max, next));
  };
  const bump = (dir: 1 | -1) => setText((t) => String(stepVal(Number(t), dir)));
  function stop() { window.clearTimeout(timers.current.t); window.clearInterval(timers.current.i); }
  const startHold = (dir: 1 | -1) => {
    bump(dir); stop();
    timers.current.t = window.setTimeout(() => {
      let paused = false;
      timers.current.i = window.setInterval(() => {
        setText((t) => {
          const cur = Number(t), next = stepVal(cur, dir);
          const inside = (x: number) => x >= PROTOCOL.min && x <= PROTOCOL.max;
          if (inside(cur) && !inside(next) && !paused) { paused = true; return t; } // pause one beat at the protocol edge
          paused = false; return String(next);
        });
      }, 150);
    }, 500);
  };
  const holdProps = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); startHold(dir); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) bump(dir); },
  });

  const pct = valid ? ((v - current) / current) * 100 : 0;
  return (
    <aside className="drawer" aria-labelledby="drawer-h" role="dialog" aria-modal="false"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="drawer-head">
        <h2 id="drawer-h" className="title" tabIndex={-1} ref={headRef}>Adjust flow, {chip.id}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close adjust flow"><IconX size={20} /></button>
      </div>
      {!review ? (
        <div className="drawer-body">
          <div className="seg seg-full" role="group" aria-label="Channel">
            {(['top', 'bottom'] as Channel[]).map((c) => <button key={c} className="seg-btn" aria-pressed={ch === c} onClick={() => setCh(c)}>{c === 'top' ? 'Top' : 'Bottom'}</button>)}
          </div>
          <div><span className="v-label">Current setpoint</span><div className="data-md">{current} µL/hr</div></div>
          <div className="stepper">
            <button className="step-btn" aria-label="Decrease by 5" disabled={valid && v <= SYSTEM.min} {...holdProps(-1)}><IconMinus size={24} /></button>
            <label className="step-field">
              <span className="visually-hidden">New flow rate, {ch} channel</span>
              <input value={text} inputMode="decimal" role="spinbutton" aria-valuemin={SYSTEM.min} aria-valuemax={SYSTEM.max}
                aria-valuenow={valid ? v : undefined} aria-valuetext={valid ? `${v} microliters per hour${outside ? ', outside protocol range' : ''}` : 'Not a valid flow rate'}
                aria-invalid={!valid} aria-describedby="flow-help"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); } if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); } }} />
              <span className="unit">µL/hr</span>
            </label>
            <button className="step-btn" aria-label="Increase by 5" disabled={valid && v >= SYSTEM.max} {...holdProps(1)}><IconPlus size={24} /></button>
          </div>
          <div className="track" aria-hidden="true">
            <div className="track-bar" />
            <div className="track-protocol" style={{ left: `${pos(PROTOCOL.min) * 100}%`, width: `${(pos(PROTOCOL.max) - pos(PROTOCOL.min)) * 100}%` }} />
            <div className="track-mark cur" style={{ left: `${pos(current) * 100}%` }} />
            {valid && <div className={`track-mark new${outside ? ' out' : ''}`} style={{ left: `${pos(v) * 100}%` }} />}
          </div>
          <div className="track-labels" aria-hidden="true"><span>0</span><span>Protocol {PROTOCOL.min}–{PROTOCOL.max}</span><span>{TRACK_MAX}+ µL/hr</span></div>
          <p id="flow-help" className={!valid ? 'field-error' : 'dim small'}>
            {!valid ? <><IconWarning size={16} /> Enter a flow rate between 1 and 1,000 µL/hr.</>
              : v >= SYSTEM.max ? 'System maximum is 1,000 µL/hr.' : 'Steps of 5. Hold a button to repeat, or type a value.'}
          </p>
          {outside && <div className="notice tone-bg-warning"><IconWarning size={16} /> Outside protocol range ({PROTOCOL.min}–{PROTOCOL.max} µL/hr). A reason is required.</div>}
          {valid && (
            <div className="preview">
              <strong>{current} → {v} µL/hr ({pct >= 0 ? '+' : '−'}{Math.abs(pct).toFixed(0)}%)</strong>
              <span className="dim">Derived shear {(current * SHEAR_K).toFixed(3)} → {(v * SHEAR_K).toFixed(3)} dyne/cm²</span>
              <span className="dim">Media use {((current * 24) / 1000).toFixed(2)} → {((v * 24) / 1000).toFixed(2)} mL per 24 h</span>
            </div>
          )}
          <label className="field">
            <span className="v-label">Reason (required)</span>
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose a reason</option>
              {REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          {reason === 'Other' && <label className="field"><span className="v-label">Note (required)</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
        </div>
      ) : (
        <div className="drawer-body">
          <p>Review this change before it reaches the chip.</p>
          <dl className="summary">
            <dt>Chip</dt><dd>{chip.id}, {chip.organ}</dd>
            <dt>Channel</dt><dd>{ch === 'top' ? 'Top' : 'Bottom'}</dd>
            <dt>Flow</dt><dd>{current} → {v} µL/hr</dd>
            <dt>Reason</dt><dd>{reason === 'Other' ? note : reason}</dd>
          </dl>
          {outside && <div className="notice tone-bg-warning"><IconWarning size={16} /> This is outside the protocol range.</div>}
        </div>
      )}
      <div className="drawer-foot">
        {!review ? (
          <>
            <button className="btn btn-ghost btn-lg" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary btn-lg" disabled={!canReview} onClick={() => setReview(true)}>Review change</button>
          </>
        ) : (
          <>
            <button className="btn btn-ghost btn-lg" onClick={() => setReview(false)}>Back</button>
            <button className="btn btn-primary btn-lg" onClick={() => onApply(ch, v, reason === 'Other' ? note : reason)}>Apply to {chip.id} {ch} channel</button>
          </>
        )}
      </div>
    </aside>
  );
}
