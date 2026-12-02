import React, { useMemo, useState } from 'react';
import {
  Alert, Channel, Chip, FLOW_ALARM, FLOW_WARN, LogEntry, P_ALARM, P_WARN, SHEAR_K, Sample, Sim, Status,
  assess, chipStatus, openAlert, readings, windowAt,
} from './sim';
import { Chart, ChartEvent, Series, nearest, useWidth, zoneOf } from './Charts';
import { StatusBadge, ago, fmtStamp, fmtTime, signed } from './ui';
import { IconAlarm, IconCycle, IconDrop, IconPause, IconPlay, IconSliders, IconWarning, IconOptimal } from './icons';

export type ChipAction =
  | { type: 'regulate' } | { type: 'flush'; channel: Channel } | { type: 'pause' } | { type: 'resume' }
  | { type: 'adjust' } | { type: 'false' } | { type: 'refill' } | { type: 'export' } | { type: 'ack'; alertId: string };

const RANGES = [
  { key: '1h', label: '1 h', ms: 3600e3 }, { key: '6h', label: '6 h', ms: 6 * 3600e3 },
  { key: '24h', label: '24 h', ms: 24 * 3600e3 }, { key: 'run', label: 'Full run', ms: 0 },
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function describe(chip: Chip, status: Status, alert: Alert | null, now: number) {
  const a = assess(windowAt(chip, now));
  const b = a.breach;
  if (status === 'regulating') return { tone: 'neutral', title: `${chip.op?.kind === 'flush' ? 'Flush' : 'Regulate cycle'} running`, what: 'Flow is paused while the cycle runs. In this demo it finishes in seconds; a real cycle takes longer.', cause: '', rule: '', next: 'Readings resume automatically when the cycle ends.', action: null as ChipAction | null, actionLabel: '' };
  if (status === 'paused') return { tone: 'neutral', title: 'Flow paused', what: `Paused ${ago(now - (chip.pausedSince ?? now))}${chip.pauseReason ? ` for: ${chip.pauseReason.toLowerCase()}` : ''}.`, cause: '', rule: '', next: 'Cells get no fresh media while paused. Resume within the window your protocol allows.', action: { type: 'resume' } as ChipAction, actionLabel: 'Resume flow' };
  if (!b) return { tone: 'optimal', title: 'All readings within protocol bands', what: 'Flow, derived shear and pressure are inside their safe bands on both channels.', cause: '', rule: '', next: '', action: null, actionLabel: '' };
  const alarm = a.level === 2 && !chip.suppressed;
  const ch = cap(b.channel);
  const mins = alert ? Math.max(1, Math.round((now - alert.startedAt) / 60000)) : 0;
  const recentSetChange = chip.samples.slice(-240).some((s) => s.sT !== chip.set.top || s.sB !== chip.set.bottom);
  if (b.metric === 'pressure' && b.value < 0) return {
    tone: alarm ? 'alarm' : 'warning', title: alarm ? 'Alarm: pressure falling' : 'Warning: pressure drifting low',
    what: `${ch}-channel pressure is ${Math.abs(b.value).toFixed(0)}% below baseline${alarm ? `, in the alarm zone for ${mins} min` : ''}.${recentSetChange ? '' : ' The flow setpoint hasn’t changed.'}`,
    cause: `A bubble in the ${b.channel} channel or Pod outlet is most likely. Partial occlusion is less likely.`,
    rule: `Rule: average pressure more than ${alarm ? P_ALARM : P_WARN}% below baseline over the last 20 seconds.`,
    next: 'Run Regulate on this chip, then recheck pressure.', action: { type: 'regulate' } as ChipAction, actionLabel: 'Run Regulate',
  };
  if (b.metric === 'pressure') return {
    tone: alarm ? 'alarm' : 'warning', title: alarm ? 'Alarm: pressure rising' : 'Warning: pressure high',
    what: `${ch}-channel pressure is ${b.value.toFixed(0)}% above baseline.`,
    cause: 'Partial occlusion or a kinked Pod connection is most likely.',
    rule: `Rule: average pressure more than ${alarm ? P_ALARM : P_WARN}% above baseline over the last 20 seconds.`,
    next: `Inspect the Pod, then flush the ${b.channel} channel.`, action: { type: 'flush', channel: b.channel } as ChipAction, actionLabel: `Flush ${b.channel} channel`,
  };
  return {
    tone: alarm ? 'alarm' : 'warning', title: alarm ? 'Alarm: flow off setpoint' : 'Warning: flow below setpoint',
    what: `${ch}-channel flow is ${Math.abs(b.value).toFixed(0)}% ${b.value < 0 ? 'below' : 'above'} its setpoint.`,
    cause: 'A low inlet reservoir or a Pod seal leak is most likely.',
    rule: `Rule: average flow more than ${alarm ? FLOW_ALARM : FLOW_WARN}% off setpoint over the last 20 seconds.`,
    next: 'Check the inlet reservoir level and refill it if needed.', action: { type: 'refill' } as ChipAction, actionLabel: 'Mark reservoir refilled',
  };
}

function seriesFor(ch: Channel): Series[] {
  const f = (s: Sample) => (ch === 'top' ? s.fT : s.fB), sp = (s: Sample) => (ch === 'top' ? s.sT : s.sB);
  const fe = (base: number): [number, number, number, number] => [base * (1 - FLOW_ALARM / 100), base * (1 - FLOW_WARN / 100), base * (1 + FLOW_WARN / 100), base * (1 + FLOW_ALARM / 100)];
  return [
    { key: 'flow', title: `Flow rate, ${ch} channel (µL/hr)`, unit: 'µL/hr', height: 200, value: f, edges: (s) => fe(sp(s)), baseline: sp, baselineLabel: (s) => `Setpoint ${sp(s)}`, format: (v) => v.toFixed(0) },
    { key: 'shear', title: 'Shear stress, derived from flow (dyne/cm²)', unit: 'dyne/cm²', height: 200, value: (s) => f(s) * SHEAR_K, edges: (s) => fe(sp(s) * SHEAR_K), baseline: (s) => sp(s) * SHEAR_K, baselineLabel: (s) => `Target ${(sp(s) * SHEAR_K).toFixed(3)}`, format: (v) => v.toFixed(3) },
    { key: 'pressure', title: `Pressure vs baseline, ${ch} channel (%)`, unit: '%', height: 170, value: (s) => (ch === 'top' ? s.pT : s.pB), edges: () => [-P_ALARM, -P_WARN, P_WARN, P_ALARM], baseline: () => 0, baselineLabel: () => 'Baseline', format: (v) => `${signed(v)}%` },
  ];
}

const EVENT_LABEL: Partial<Record<LogEntry['kind'], string>> = { regulate: 'Regulate', flush: 'Flush', flow: 'Flow change', pause: 'Paused', resume: 'Resumed', alarm: 'Alarm', dose: 'Dosing start', refill: 'Refilled', false: 'False alarm' };

function summarize(s: Series, samples: Sample[], label: string) {
  const live = samples.filter((x) => !x.paused);
  if (!live.length) return `${s.title}, ${label}. No flowing readings in this range.`;
  const vals = live.map(s.value), last = live[live.length - 1], v = s.value(last), z = zoneOf(v, s.edges(last));
  return `${s.title}, ${label}. Now ${s.format(v)}${s.unit === '%' ? '' : ` ${s.unit}`}, ${['inside the safe band', 'in the warning zone', 'in the alarm zone'][z]}. Range ${s.format(Math.min(...vals))} to ${s.format(Math.max(...vals))}.`;
}

function ChartStack({ chip, sim, now, channel, setChannel }: { chip: Chip; sim: Sim; now: number; channel: Channel; setChannel: (c: Channel) => void }) {
  const [range, setRange] = useState('1h');
  const [crossT, setCrossT] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const r = RANGES.find((x) => x.key === range)!;
  const t1 = now, t0 = r.ms ? now - r.ms : sim.runStart;
  const startIdx = Math.max(0, nearest(chip.samples, t0) - 1);
  const samples = chip.samples.slice(startIdx).filter((s) => s.t <= t1);
  const series = seriesFor(channel);
  const events: ChartEvent[] = sim.log.filter((l) => (l.chipId === chip.id || l.chipId === 'All') && EVENT_LABEL[l.kind]).map((l) => ({ t: l.t, label: /complete/i.test(l.event) ? `${EVENT_LABEL[l.kind]} done` : EVENT_LABEL[l.kind]! }));
  const live = samples.filter((s) => !s.paused);
  const ci = crossT !== null ? nearest(live, crossT) : -1;
  const cs = ci >= 0 ? live[ci] : null;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!live.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const i = ci < 0 ? live.length - 1 : ci;
    const d = e.shiftKey ? 10 : 1;
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? live.length - 1 : Math.max(0, Math.min(live.length - 1, i + (e.key === 'ArrowLeft' ? -d : d)));
    setCrossT(live[n].t);
  };
  const tableRows = (cs ? live.slice(Math.max(0, ci - 6), ci + 6) : live.slice(-12)).slice().reverse();
  return (
    <section className="charts" aria-labelledby="charts-h">
      <h2 id="charts-h" className="visually-hidden">Telemetry charts</h2>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Time range">
          {RANGES.map((x) => <button key={x.key} className="seg-btn" aria-pressed={range === x.key} onClick={() => setRange(x.key)}>{x.label}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Channel">
          {(['top', 'bottom'] as Channel[]).map((c) => <button key={c} className="seg-btn" aria-pressed={channel === c} onClick={() => setChannel(c)}>{cap(c)}</button>)}
        </div>
        <label className="switch"><input type="checkbox" checked={table} onChange={(e) => setTable(e.target.checked)} /><span>View as table</span></label>
        <p className="live"><span className="live-dot" aria-hidden="true" />Live</p>
      </div>
      <p className="readout" aria-live="off">
        {cs ? <>At {fmtTime(cs.t, true)}: flow {series[0].format(series[0].value(cs))} µL/hr, shear {series[1].format(series[1].value(cs))} dyne/cm², pressure {series[2].format(series[2].value(cs))}</>
          : 'Point at a chart, or focus the charts and use the arrow keys, to read exact values.'}
      </p>
      <div ref={wrapRef} className="chart-stack" tabIndex={0} role="group" onKeyDown={onKeyDown}
        aria-label="Telemetry charts. Left and right arrow keys step through readings; hold Shift to move ten."
        onFocus={() => { if (crossT === null && live.length) setCrossT(live[live.length - 1].t); }}>
        {series.map((s, i) => (
          <Chart key={s.key} series={s} samples={samples} t0={t0} t1={t1} crossT={crossT} onCross={setCrossT} events={events}
            showAxis={i === series.length - 1} showEventLabels={i === 0} width={width} summary={summarize(s, samples, `last ${r.label}`)} />
        ))}
      </div>
      {table && (
        <div className="table-wrap">
          <table className="data">
            <caption className="visually-hidden">Readings around the selected time, newest first</caption>
            <thead><tr><th scope="col">Time</th><th scope="col" className="num">Flow (µL/hr)</th><th scope="col" className="num">Shear (dyne/cm²)</th><th scope="col" className="num">Pressure</th><th scope="col">Zone</th></tr></thead>
            <tbody>{tableRows.map((s) => {
              const z = Math.max(...series.map((x) => zoneOf(x.value(s), x.edges(s))));
              return <tr key={s.t}><td className="mono">{fmtStamp(s.t)}</td><td className="num">{series[0].format(series[0].value(s))}</td><td className="num">{series[1].format(series[1].value(s))}</td><td className="num">{series[2].format(series[2].value(s))}</td><td>{['Safe', 'Warning', 'Alarm'][z]}</td></tr>;
            })}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ChipView({ chip, sim, now, onAction, dosingHour }: { chip: Chip; sim: Sim; now: number; onAction: (a: ChipAction) => void; dosingHour: number }) {
  const status = chipStatus(chip, now);
  const alert = openAlert(sim, chip.id);
  const d = describe(chip, status, alert, now);
  const r = readings(chip, now);
  const initialCh = useMemo<Channel>(() => assess(windowAt(chip, now)).breach?.channel ?? r.worst, [chip.id]);
  const [channel, setChannel] = useState<Channel>(initialCh);
  const log = sim.log.filter((l) => l.chipId === chip.id || l.chipId === 'All');
  const ToneIcon = d.tone === 'alarm' ? IconAlarm : d.tone === 'warning' ? IconWarning : d.tone === 'optimal' ? IconOptimal : IconCycle;
  const paused = chip.pausedSince !== null, busy = !!chip.op;
  return (
    <div className="page">
      <nav aria-label="Breadcrumb" className="crumbs"><a href="#fleet">Fleet</a><span aria-hidden="true">/</span><span>Zoë {chip.zoe}</span><span aria-hidden="true">/</span><span aria-current="page">{chip.id} {chip.organ}</span></nav>
      <div className="chip-head">
        <div>
          <h1 className="display">{chip.id}, {chip.organ} <StatusBadge status={status} label={chip.op?.kind === 'flush' ? 'Flushing' : undefined} /></h1>
          <p className="sub">Zoë {chip.zoe}, bay {chip.bay}. {chip.compound}, {chip.donor}. Dosing hour {dosingHour} of 48</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => onAction({ type: 'regulate' })} disabled={paused || busy}><IconCycle size={16} />Regulate</button>
          <button className="btn" onClick={() => onAction({ type: 'flush', channel })} disabled={paused || busy}><IconDrop size={16} />Flush</button>
          {paused
            ? <button className="btn" onClick={() => onAction({ type: 'resume' })}><IconPlay size={16} />Resume flow</button>
            : <button className="btn btn-danger-outline" onClick={() => onAction({ type: 'pause' })} disabled={busy}><IconPause size={16} />Pause flow</button>}
          <button className="btn btn-primary" onClick={() => onAction({ type: 'adjust' })} disabled={paused || busy}><IconSliders size={16} />Adjust flow</button>
        </div>
      </div>

      <section className={`context tone-bg-${d.tone}`} aria-labelledby="ctx-h">
        <h2 id="ctx-h" className="ctx-title"><span className={`tone-${d.tone}`}><ToneIcon size={20} /></span>{d.title}</h2>
        {d.cause ? (
          <div className="ctx-cols">
            <div><h3>What’s happening</h3><p>{d.what}</p></div>
            <div><h3>Likely cause</h3><p>{d.cause}</p><p className="dim small">{d.rule}</p></div>
            <div><h3>Suggested next step</h3><p>{d.next}</p></div>
          </div>
        ) : <p className="ctx-plain">{d.what} {d.next}</p>}
        {(d.action || d.tone === 'alarm') && (
          <div className="ctx-actions">
            {d.action && <button className="btn btn-primary btn-lg" onClick={() => onAction(d.action!)}>{d.actionLabel}</button>}
            {d.action?.type !== 'flush' && (d.tone === 'alarm' || d.tone === 'warning') && <button className="btn btn-lg" onClick={() => onAction({ type: 'flush', channel })}>Flush {channel} channel</button>}
            {alert && !alert.ack && <button className="btn btn-ghost btn-lg" onClick={() => onAction({ type: 'ack', alertId: alert.id })}>Acknowledge and keep watching</button>}
            {d.tone === 'alarm' && <button className="btn btn-ghost btn-lg" onClick={() => onAction({ type: 'false' })}>Mark as false alarm</button>}
          </div>
        )}
      </section>

      <ChartStack chip={chip} sim={sim} now={now} channel={channel} setChannel={setChannel} />

      <section aria-labelledby="log-h" className="log">
        <div className="log-head">
          <h2 id="log-h" className="title">Intervention log</h2>
          <button className="btn" onClick={() => onAction({ type: 'export' })}>Export this chip’s data</button>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th scope="col">Time</th><th scope="col">Event</th><th scope="col">By</th><th scope="col">Note</th></tr></thead>
            <tbody>{log.slice(0, 12).map((l) => <tr key={l.id}><td className="mono">{fmtStamp(l.t)}</td><td>{l.event}{l.chipId === 'All' ? ' (all chips)' : ''}</td><td>{l.by}</td><td>{l.note || <span className="dim">None</span>}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
