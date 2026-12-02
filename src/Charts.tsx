import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Sample } from './sim';
import { fmtTime } from './ui';

export interface Series {
  key: string; title: string; unit: string; height: number;
  value: (s: Sample) => number;
  edges: (s: Sample) => [number, number, number, number]; // alarm low, warn low, warn high, alarm high
  baseline: (s: Sample) => number;
  baselineLabel: (s: Sample) => string;
  format: (v: number) => string;
}
export interface ChartEvent { t: number; label: string; }

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(800);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver((e) => setW(Math.max(260, Math.floor(e[0].contentRect.width))));
    ro.observe(el); setW(Math.max(260, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export const zoneOf = (v: number, e: [number, number, number, number]) => (v < e[0] || v > e[3] ? 2 : v < e[1] || v > e[2] ? 1 : 0);
export function nearest(samples: Sample[], t: number) {
  let lo = 0, hi = samples.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m].t < t) lo = m + 1; else hi = m; }
  if (lo > 0 && Math.abs(samples[lo - 1].t - t) < Math.abs(samples[lo].t - t)) return lo - 1;
  return lo;
}

const ML = 56, MR = 12, MT = 8;
const ZONE_CLASS = ['', 'warn', 'alarm'];

export function Chart({ series, samples, t0, t1, crossT, onCross, events, showAxis, showEventLabels, width, summary }: {
  series: Series; samples: Sample[]; t0: number; t1: number; crossT: number | null;
  onCross: (t: number | null) => void; events: ChartEvent[]; showAxis: boolean; showEventLabels: boolean;
  width: number; summary: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const H = series.height, MB = showAxis ? 26 : 6, W = width;
  const iw = W - ML - MR, ih = H - MT - MB;
  const live = samples.filter((s) => !s.paused);
  let lo = Infinity, hi = -Infinity;
  for (const s of samples) { const e = series.edges(s); lo = Math.min(lo, e[0]); hi = Math.max(hi, e[3]); }
  for (const s of live) { const v = series.value(s); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  const span = hi - lo || 1; lo -= span * 0.3; hi += span * 0.3;
  const x = (t: number) => ML + ((t - t0) / (t1 - t0)) * iw;
  const y = (v: number) => MT + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * ih;

  // Threshold bands follow the setpoint over time.
  const bandPts = samples.length ? [{ ...samples[0], t: t0 }, ...samples, { ...samples[samples.length - 1], t: t1 }] : [];
  const bounds = (s: Sample) => { const e = series.edges(s); return [hi, e[3], e[2], e[1], e[0], lo]; };
  const zones = ['alarm', 'warn', 'safe', 'warn', 'alarm'];
  const bandPolys = zones.map((z, k) => {
    if (!bandPts.length) return null;
    const upper = bandPts.map((s) => `${x(Math.max(t0, s.t)).toFixed(1)},${y(bounds(s)[k]).toFixed(1)}`);
    const lower = [...bandPts].reverse().map((s) => `${x(Math.max(t0, s.t)).toFixed(1)},${y(bounds(s)[k + 1]).toFixed(1)}`);
    return { z, pts: [...upper, ...lower].join(' '), k };
  }).filter(Boolean) as { z: string; pts: string; k: number }[];

  // Data line split at paused gaps, with out-of-band overlays and shape markers.
  const segs: Sample[][] = []; let cur: Sample[] = [];
  for (const s of samples) { if (s.paused) { if (cur.length) segs.push(cur); cur = []; } else cur.push(s); }
  if (cur.length) segs.push(cur);
  const path = (arr: Sample[]) => arr.map((s, i) => `${i ? 'L' : 'M'}${x(s.t).toFixed(1)} ${y(series.value(s)).toFixed(1)}`).join('');
  const overlays: { z: number; d: string }[] = [];
  for (const seg of segs) {
    let run: Sample[] = [], rz = 0;
    for (let i = 0; i < seg.length; i++) {
      const z = zoneOf(series.value(seg[i]), series.edges(seg[i]));
      if (z > 0) {
        if (run.length && z !== rz) { overlays.push({ z: rz, d: path(run) }); run = [seg[i - 1]]; }
        if (!run.length && i > 0) run = [seg[i - 1]];
        run.push(seg[i]); rz = z;
      } else if (run.length) {
        run.push(seg[i]); overlays.push({ z: rz, d: path(run) }); run = []; rz = 0;
      }
    }
    if (run.length > 1) overlays.push({ z: rz, d: path(run) });
  }
  const outs = live.filter((s) => zoneOf(series.value(s), series.edges(s)) > 0);
  const step = Math.max(1, Math.ceil(outs.length / 14));
  const markers = outs.filter((_, i) => i % step === 0 || i === outs.length - 1);

  // Paused intervals
  const pausedRuns: [number, number][] = []; let ps: number | null = null;
  samples.forEach((s, i) => {
    if (s.paused && ps === null) ps = s.t;
    if ((!s.paused || i === samples.length - 1) && ps !== null) { pausedRuns.push([ps, s.t]); ps = null; }
  });

  // Axis ticks
  const dur = t1 - t0;
  const tstep = dur <= 1.5 * 3600e3 ? 10 * 60e3 : dur <= 7 * 3600e3 ? 3600e3 : dur <= 25 * 3600e3 ? 4 * 3600e3 : 6 * 3600e3;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / tstep) * tstep; t <= t1; t += tstep) ticks.push(t);

  const last = samples[samples.length - 1];
  const e = last ? series.edges(last) : [0, 0, 0, 0];
  const ci = crossT !== null ? nearest(live, crossT) : -1;
  const cs = ci >= 0 ? live[ci] : null;

  const onMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    if (px < ML || px > ML + iw) return onCross(null);
    onCross(t0 + ((px - ML) / iw) * (t1 - t0));
  };

  return (
    <svg className="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}
      onPointerMove={onMove} onPointerLeave={() => onCross(null)}>
      <defs>
        <pattern id={`w${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" className="hatch-warn" />
        </pattern>
        <pattern id={`a${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V6M0 0H6" className="hatch-alarm" />
        </pattern>
        <clipPath id={`c${uid}`}><rect x={ML} y={MT} width={iw} height={ih} /></clipPath>
      </defs>
      <g clipPath={`url(#c${uid})`}>
        {bandPolys.map((b) => (
          <g key={b.k}>
            <polygon points={b.pts} className={`band band-${b.z}`} />
            {b.z !== 'safe' && <polygon points={b.pts} fill={`url(#${b.z === 'warn' ? 'w' : 'a'}${uid})`} />}
          </g>
        ))}
        {pausedRuns.map(([a, b], i) => (
          <g key={i}>
            <rect x={x(a)} y={MT} width={Math.max(2, x(b) - x(a))} height={ih} className="paused-band" />
            {x(b) - x(a) > 56 && <text x={x(a) + 6} y={MT + ih - 8} className="chart-note">Flow paused</text>}
          </g>
        ))}
        <path d={samples.length ? bandPts.map((s, i) => `${i ? 'L' : 'M'}${x(Math.max(t0, s.t)).toFixed(1)} ${y(series.baseline(s)).toFixed(1)}`).join('') : ''} className="baseline" />
        {segs.map((seg, i) => <path key={i} d={path(seg)} className="data-line" />)}
        {overlays.map((o, i) => <path key={i} d={o.d} className={`data-line out-${ZONE_CLASS[o.z]}`} />)}
        {markers.map((s, i) => {
          const z = zoneOf(series.value(s), series.edges(s)), cx = x(s.t), cy = y(series.value(s));
          return z === 2
            ? <rect key={i} x={cx - 4} y={cy - 4} width="8" height="8" className="mk mk-alarm" />
            : <path key={i} d={`M${cx} ${cy - 5}L${cx + 5} ${cy + 4}L${cx - 5} ${cy + 4}Z`} className="mk mk-warn" />;
        })}
        {events.filter((ev) => ev.t >= t0 && ev.t <= t1).map((ev, i) => (
          <g key={i}>
            <line x1={x(ev.t)} x2={x(ev.t)} y1={MT} y2={MT + ih} className="event-line" />
            {showEventLabels && <text x={x(ev.t) > ML + iw - 90 ? x(ev.t) - 4 : x(ev.t) + 4} textAnchor={x(ev.t) > ML + iw - 90 ? 'end' : 'start'} y={MT + 30 + (i % 3) * 14} className="chart-note halo">{ev.label}</text>}
          </g>
        ))}
        {cs && (
          <g>
            <line x1={x(cs.t)} x2={x(cs.t)} y1={MT} y2={MT + ih} className="cross" />
            <circle cx={x(cs.t)} cy={y(series.value(cs))} r="4" className="cross-dot" />
          </g>
        )}
      </g>
      <rect x={ML} y={MT} width={iw} height={ih} className="plot-frame" />
      <text x={ML + 8} y={MT + 15} className="chart-title halo">{series.title}</text>
      {last && <text x={ML + iw - 6} y={y(series.baseline(last)) - 5} textAnchor="end" className="chart-note halo">{series.baselineLabel(last)}</text>}
      {last && [e[0], series.baseline(last), e[3]].map((v, i) => (
        <text key={i} x={ML - 8} y={y(v) + 4} textAnchor="end" className="tick">{series.format(v)}</text>
      ))}
      {showAxis && ticks.map((t) => (
        <text key={t} x={x(t)} y={H - 8} textAnchor="middle" className="tick">{fmtTime(t)}</text>
      ))}
    </svg>
  );
}
