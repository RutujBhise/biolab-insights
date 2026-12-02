import React, { useRef, useState } from 'react';
import { Chip, SEVERITY, Sim, Status, chipStatus, openAlert, chipSlug } from './sim';
import { TelemetryCard } from './TelemetryCard';
import { StatusIcon, ago, statusLabel } from './ui';
import { IconAlarm, IconPlay } from './icons';

type Filter = 'all' | 'attention' | Status;

function CardGrid({ chips, sim, now, label }: { chips: Chip[]; sim: Sim; now: number; label: string }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLAnchorElement | null)[]>([]);
  const idx = Math.min(active, chips.length - 1);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const els = refs.current.slice(0, chips.length);
    if (!els.length) return;
    const top0 = els[0]?.offsetTop ?? 0;
    const cols = Math.max(1, els.filter((el) => el && el.offsetTop === top0).length);
    let n = idx;
    if (e.key === 'ArrowRight') n = idx + 1;
    else if (e.key === 'ArrowLeft') n = idx - 1;
    else if (e.key === 'ArrowDown') n = idx + cols;
    else if (e.key === 'ArrowUp') n = idx - cols;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = chips.length - 1;
    else return;
    e.preventDefault();
    n = Math.max(0, Math.min(chips.length - 1, n));
    setActive(n); els[n]?.focus();
  };
  if (!chips.length) return <p className="empty">No chips match this filter. Choose All to see every chip.</p>;
  return (
    <div className="grid" role="group" aria-label={`${label}. Use arrow keys to move between chips.`} onKeyDown={onKeyDown}>
      {chips.map((c, i) => (
        <TelemetryCard key={c.id} chip={c} status={chipStatus(c, now)} now={now} alert={openAlert(sim, c.id)}
          tabIndex={i === idx ? 0 : -1} onFocus={() => setActive(i)} cardRef={(el) => { refs.current[i] = el; }} />
      ))}
    </div>
  );
}

export function Fleet({ sim, now, filter, setFilter, query, onAck, onResumeAll, bannerRef, dosingHour }: {
  sim: Sim; now: number; filter: Filter; setFilter: (f: Filter) => void; query: string;
  onAck: (alertId: string) => void; onResumeAll: (ids: string[]) => void;
  bannerRef: React.RefObject<HTMLDivElement | null>; dosingHour: number;
}) {
  const [grouped, setGrouped] = useState(true);
  const statuses = new Map(sim.chips.map((c) => [c.id, chipStatus(c, now)] as const));
  const count = (s: Status) => sim.chips.filter((c) => statuses.get(c.id) === s).length;
  const q = query.trim().toLowerCase();
  const visible = sim.chips
    .filter((c) => filter === 'all' || (filter === 'attention' ? ['alarm', 'warning'].includes(statuses.get(c.id)!) : statuses.get(c.id) === filter))
    .filter((c) => !q || `${c.id} ${c.organ} ${c.compound} ${c.donor}`.toLowerCase().includes(q))
    .sort((a, b) => SEVERITY[statuses.get(a.id)!] - SEVERITY[statuses.get(b.id)!] || a.zoe.localeCompare(b.zoe) || a.bay - b.bay);
  const paused = sim.chips.filter((c) => c.pausedSince !== null).map((c) => c.id);
  const banner = sim.alerts.filter((a) => a.resolvedAt === null && !a.ack).sort((a, b) => b.startedAt - a.startedAt)[0];
  const bannerChip = banner ? sim.chips.find((c) => c.id === banner.chipId)! : null;
  const pills: { f: Filter; label: string; n: number; status?: Status }[] = [
    { f: 'all', label: 'All', n: sim.chips.length },
    { f: 'alarm', label: 'Alarm', n: count('alarm'), status: 'alarm' },
    { f: 'warning', label: 'Warning', n: count('warning'), status: 'warning' },
    { f: 'optimal', label: 'Optimal', n: count('optimal'), status: 'optimal' },
    { f: 'paused', label: 'Paused', n: count('paused'), status: 'paused' },
  ];
  if (count('regulating')) pills.push({ f: 'regulating', label: 'Regulating', n: count('regulating'), status: 'regulating' });
  if (filter === 'attention') pills.splice(1, 0, { f: 'attention', label: 'Needs attention', n: count('alarm') + count('warning') });

  const section = (zoe: 'A' | 'B') => {
    const list = visible.filter((c) => c.zoe === zoe);
    const a = list.filter((c) => statuses.get(c.id) === 'alarm').length, w = list.filter((c) => statuses.get(c.id) === 'warning').length;
    return (
      <section key={zoe} className="zoe" aria-labelledby={`zoe-${zoe}`}>
        <h2 id={`zoe-${zoe}`} className="zoe-head">Zoë {zoe} <span className="zoe-sub">Bays 1–12. {a} alarm, {w} warning, {list.length} shown</span></h2>
        <CardGrid chips={list} sim={sim} now={now} label={`Zoë ${zoe} chips`} />
      </section>
    );
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="display">Fleet overview</h1>
          <p className="sub">Run R-2611, dosing hour {dosingHour} of 48</p>
        </div>
        <p className="live"><span className="live-dot" aria-hidden="true" />Live, updates every 2 s</p>
      </div>

      <div className="filters">
        <div className="pills" role="group" aria-label="Filter chips by status">
          {pills.map((p) => (
            <button key={p.f} className="pill" aria-pressed={filter === p.f} onClick={() => setFilter(p.f)}>
              {p.status && <span className={`tone-${p.status === 'paused' || p.status === 'regulating' ? 'neutral' : p.status} pill-icon`}><StatusIcon status={p.status} /></span>}
              <span>{p.label}</span><span className="pill-n">{p.n}</span>
            </button>
          ))}
        </div>
        <div className="filter-right">
          {paused.length > 0 && <button className="btn" onClick={() => onResumeAll(paused)}><IconPlay size={16} />Resume {paused.length} paused</button>}
          <label className="switch"><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /><span>Group by Zoë</span></label>
        </div>
      </div>

      {banner && bannerChip && (
        <div className="banner" role="alert" ref={bannerRef} tabIndex={-1}>
          <span className="tone-alarm"><IconAlarm size={24} /></span>
          <div className="banner-text">
            <strong>{bannerChip.id}, {bannerChip.organ}: readings in the alarm zone</strong>
            <span className="dim">Started {ago(now - banner.startedAt)}. Severity sorting has moved it to the top of Zoë {bannerChip.zoe}.</span>
          </div>
          <div className="banner-actions">
            <a className="btn btn-danger" href={`#${chipSlug(bannerChip.id)}`}>Triage</a>
            <button className="btn btn-ghost" onClick={() => onAck(banner.id)}>Acknowledge</button>
          </div>
        </div>
      )}

      {grouped ? (['A', 'B'] as const).map(section) : (
        <section className="zoe" aria-labelledby="zoe-all">
          <h2 id="zoe-all" className="zoe-head">All chips <span className="zoe-sub">Sorted by severity, {visible.length} shown</span></h2>
          <CardGrid chips={visible} sim={sim} now={now} label="All chips" />
        </section>
      )}
    </div>
  );
}
export type { Filter };
