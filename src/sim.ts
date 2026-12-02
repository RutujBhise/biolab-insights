// Simulation of a 2-Zoë, 24-chip Organ-Chip run. All values are illustrative.
export type Status = 'optimal' | 'warning' | 'alarm' | 'regulating' | 'paused';
export type Organ = 'Liver-Chip' | 'Kidney-Chip' | 'Intestine-Chip';
export type Channel = 'top' | 'bottom';
export type FaultKind = 'bubble' | 'drift' | 'occlusion' | 'lowflow';

export interface Sample {
  t: number;
  fT: number; fB: number; // measured flow, µL/hr
  sT: number; sB: number; // setpoints at that time, µL/hr
  pT: number; pB: number; // pressure vs baseline, %
  paused: boolean;
}
export interface Fault { kind: FaultKind; channel: Channel; start: number; }
export interface Op { kind: 'regulate' | 'flush'; channel: Channel; until: number; }
export interface Chip {
  id: string; zoe: 'A' | 'B'; bay: number; organ: Organ;
  compound: string; donor: string;
  set: { top: number; bottom: number };
  fault: Fault | null;
  op: Op | null;
  pausedSince: number | null;
  pauseReason: string;
  suppressed: boolean;
  samples: Sample[];
}
export interface Alert { id: string; chipId: string; startedAt: number; ack: boolean; resolvedAt: number | null; }
export type LogKind = 'dose' | 'regulate' | 'flush' | 'flow' | 'pause' | 'resume' | 'alarm' | 'clear' | 'ack' | 'false' | 'refill' | 'info';
export interface LogEntry { id: string; t: number; chipId: string; kind: LogKind; event: string; by: string; note: string; }
export interface Sim { runStart: number; chips: Chip[]; alerts: Alert[]; log: LogEntry[]; }

export interface Breach { metric: 'pressure' | 'flow'; channel: Channel; value: number; }
export interface Assessment { level: 0 | 1 | 2; breach: Breach | null; }

export const FLOW_WARN = 10, FLOW_ALARM = 20; // % of setpoint
export const P_WARN = 10, P_ALARM = 15;       // % vs baseline
export const SHEAR_K = 0.02 / 30;              // dyne/cm² per µL/hr (illustrative, derived)
export const PROTOCOL = { min: 20, max: 60 };
export const SYSTEM = { min: 1, max: 1000 };
export const OP_MS = { regulate: 20000, flush: 10000 };
export const USER = 'S. Chen';
export const WINDOW_MS = 20000;

let uid = 0;
const nextId = (p: string) => `${p}${++uid}`;

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r: () => number) {
  let u = 0, v = 0;
  while (u === 0) u = r();
  while (v === 0) v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function faultEffect(f: Fault, t: number): { p: number; flow: number } {
  if (t < f.start) return { p: 0, flow: 1 };
  const m = (t - f.start) / 60000;
  switch (f.kind) {
    case 'bubble': { const p = -Math.min(22, 3 + m * 1.6); return { p, flow: 1 + (0.3 * p) / 100 }; }
    case 'drift': return { p: -Math.min(11.5, 4 + m * 0.05), flow: 1 };
    case 'occlusion': return { p: Math.min(12.5, 6 + m * 0.05), flow: 0.97 };
    case 'lowflow': return { p: 0, flow: 0.88 };
  }
}

function makeSample(c: Chip, t: number, r: () => number): Sample {
  const paused = (c.pausedSince !== null && t >= c.pausedSince) || (c.op !== null && t < c.op.until);
  let pT = gauss(r) * 1.2, pB = gauss(r) * 1.2, ffT = 1, ffB = 1;
  if (c.fault && !paused) {
    const e = faultEffect(c.fault, t);
    if (c.fault.channel === 'top') { pT += e.p; ffT = e.flow; } else { pB += e.p; ffB = e.flow; }
  }
  const fT = paused ? 0 : c.set.top * ffT * (1 + gauss(r) * 0.012);
  const fB = paused ? 0 : c.set.bottom * ffB * (1 + gauss(r) * 0.012);
  return { t, fT, fB, sT: c.set.top, sB: c.set.bottom, pT, pB, paused };
}

/** Flowing samples in the 20 s before t, restarting after any paused stretch (at least one sample). */
export function windowAt(c: Chip, t: number): Sample[] {
  const out: Sample[] = [];
  for (let i = c.samples.length - 1; i >= 0; i--) {
    const s = c.samples[i];
    if (s.t > t) continue;
    if (s.paused) { if (out.length) break; out.push(s); break; }
    if (s.t <= t - WINDOW_MS && out.length) break;
    out.push(s);
    if (s.t <= t - WINDOW_MS) break;
  }
  return out;
}

export function assess(samples: Sample[]): Assessment {
  const live = samples.filter((s) => !s.paused);
  if (!live.length) return { level: 0, breach: null };
  const avg = (f: (s: Sample) => number) => live.reduce((a, s) => a + f(s), 0) / live.length;
  const cands: Breach[] = [
    { metric: 'pressure', channel: 'top', value: avg((s) => s.pT) },
    { metric: 'pressure', channel: 'bottom', value: avg((s) => s.pB) },
    { metric: 'flow', channel: 'top', value: avg((s) => s.fT / s.sT - 1) * 100 },
    { metric: 'flow', channel: 'bottom', value: avg((s) => s.fB / s.sB - 1) * 100 },
  ];
  let best: Breach | null = null, bestScore = 0, level: 0 | 1 | 2 = 0;
  for (const b of cands) {
    const [w, a] = b.metric === 'pressure' ? [P_WARN, P_ALARM] : [FLOW_WARN, FLOW_ALARM];
    const v = Math.abs(b.value);
    const l: 0 | 1 | 2 = v > a ? 2 : v > w ? 1 : 0;
    const score = v / a;
    if (l > level || (l === level && l > 0 && score > bestScore)) { level = l; best = b; bestScore = score; }
  }
  return { level, breach: level ? best : null };
}

export function readings(c: Chip, now: number) {
  const w = windowAt(c, now).filter((s) => !s.paused);
  const avg = (f: (s: Sample) => number) => (w.length ? w.reduce((a, s) => a + f(s), 0) / w.length : 0);
  const pT = avg((s) => s.pT), pB = avg((s) => s.pB);
  const worst: Channel = Math.abs(pT) >= Math.abs(pB) ? 'top' : 'bottom';
  return { fT: avg((s) => s.fT), fB: avg((s) => s.fB), pT, pB, worst, hasData: w.length > 0 };
}

export function chipStatus(c: Chip, now: number): Status {
  if (c.op && now < c.op.until) return 'regulating';
  if (c.pausedSince !== null) return 'paused';
  let l = assess(windowAt(c, now)).level;
  if (c.suppressed && l === 2) l = 1;
  return l === 2 ? 'alarm' : l === 1 ? 'warning' : 'optimal';
}

export const SEVERITY: Record<Status, number> = { alarm: 0, warning: 1, regulating: 2, paused: 3, optimal: 4 };

function addLog(sim: Sim, e: Omit<LogEntry, 'id'>) { sim.log.unshift({ id: nextId('l'), ...e }); }

const ORGANS: Organ[] = ['Liver-Chip', 'Kidney-Chip', 'Intestine-Chip'];
const DONOR: Record<Organ, string> = { 'Liver-Chip': 'Donor L-112', 'Kidney-Chip': 'Donor K-208', 'Intestine-Chip': 'Donor I-031' };
function compound(zoe: 'A' | 'B', bay: number) {
  const cpd = zoe === 'A' ? 'Cpd-114' : 'Cpd-207';
  if (bay <= 3) return 'Vehicle, 0.1% DMSO';
  if (bay <= 6) return `${cpd}, 1 µM`;
  if (bay <= 9) return `${cpd}, 10 µM`;
  return `${cpd}, 30 µM`;
}
export const chipSlug = (id: string) => `chip-${id.replace('-', '').toLowerCase()}`;

export function createSim(now: number): Sim {
  uid = 0;
  const runStart = now - 31 * 3600e3;
  const chips: Chip[] = [];
  for (const zoe of ['A', 'B'] as const) {
    for (let bay = 1; bay <= 12; bay++) {
      const organ = ORGANS[(bay - 1) % 3];
      chips.push({
        id: `${zoe}-${String(bay).padStart(2, '0')}`, zoe, bay, organ,
        compound: compound(zoe, bay), donor: DONOR[organ],
        set: { top: 30, bottom: 30 }, fault: null, op: null,
        pausedSince: null, pauseReason: '', suppressed: false, samples: [],
      });
    }
  }
  const byId = (id: string) => chips.find((c) => c.id === id)!;
  byId('A-07').fault = { kind: 'bubble', channel: 'bottom', start: now - 9.5 * 60000 };
  byId('A-03').fault = { kind: 'lowflow', channel: 'top', start: now - 50 * 60000 };
  byId('A-10').fault = { kind: 'drift', channel: 'bottom', start: now - 3 * 3600e3 };
  byId('B-05').fault = { kind: 'occlusion', channel: 'top', start: now - 4 * 3600e3 };
  const b02 = byId('B-02'); b02.pausedSince = now - 20 * 60000; b02.pauseReason = 'Media change';

  chips.forEach((c, i) => {
    const r = mulberry32(1000 + i * 77);
    for (let t = runStart; t < now - 2 * 3600e3; t += 120000) c.samples.push(makeSample(c, t, r));
    for (let t = now - 2 * 3600e3; t <= now; t += 15000) c.samples.push(makeSample(c, t, r));
  });

  const sim: Sim = { runStart, chips, alerts: [], log: [] };
  addLog(sim, { t: runStart, chipId: 'All', kind: 'dose', event: 'Dosing started', by: USER, note: 'Cpd-114 and Cpd-207, 48 h exposure' });
  addLog(sim, { t: now - 26 * 3600e3, chipId: 'A-01', kind: 'regulate', event: 'Regulate cycle', by: 'M. Oyelaran', note: 'Bubble seen at media change' });
  addLog(sim, { t: now - 20 * 60000, chipId: 'B-02', kind: 'pause', event: 'Flow paused', by: 'M. Oyelaran', note: 'Media change' });

  // Find alarms already running at load time.
  for (const c of chips) {
    let start: number | null = null;
    for (let i = c.samples.length - 1; i >= 0; i--) {
      const s = c.samples[i];
      if (s.t < now - 2 * 3600e3) break;
      if (assess(windowAt(c, s.t)).level === 2) start = s.t; else break;
    }
    if (start !== null && chipStatus(c, now) === 'alarm') {
      sim.alerts.push({ id: nextId('a'), chipId: c.id, startedAt: start, ack: false, resolvedAt: null });
      addLog(sim, { t: start, chipId: c.id, kind: 'alarm', event: 'Alarm raised', by: 'System', note: 'Pressure more than 15% below baseline' });
    }
  }
  sim.log.sort((a, b) => b.t - a.t);
  return sim;
}

export const openAlert = (sim: Sim, chipId: string) => sim.alerts.find((a) => a.chipId === chipId && a.resolvedAt === null) || null;

export interface TickEvents { newAlarms: Alert[]; cleared: Alert[]; }
export function tick(sim: Sim, now: number): TickEvents {
  const ev: TickEvents = { newAlarms: [], cleared: [] };
  for (const c of sim.chips) {
    if (c.op && now >= c.op.until) {
      const { kind, channel } = c.op;
      if (c.fault && c.fault.channel === channel) {
        const k = c.fault.kind;
        if ((kind === 'regulate' && (k === 'bubble' || k === 'drift')) || (kind === 'flush' && (k === 'bubble' || k === 'occlusion'))) c.fault = null;
      }
      addLog(sim, { t: now, chipId: c.id, kind, event: kind === 'regulate' ? 'Regulate complete' : 'Flush complete', by: 'System', note: '' });
      c.op = null;
    }
    c.samples.push(makeSample(c, now, Math.random));
    const st = chipStatus(c, now);
    const open = openAlert(sim, c.id);
    if (st === 'alarm' && !open) {
      const a: Alert = { id: nextId('a'), chipId: c.id, startedAt: now, ack: false, resolvedAt: null };
      sim.alerts.push(a); ev.newAlarms.push(a);
      addLog(sim, { t: now, chipId: c.id, kind: 'alarm', event: 'Alarm raised', by: 'System', note: '' });
    } else if (st !== 'alarm' && open && st !== 'regulating') {
      open.resolvedAt = now; ev.cleared.push(open);
      addLog(sim, { t: now, chipId: c.id, kind: 'clear', event: 'Alarm cleared', by: 'System', note: 'Readings back within band' });
    }
    if (c.suppressed && assess(windowAt(c, now)).level === 0) c.suppressed = false;
  }
  return ev;
}

// ---- Actions ----
const chipOf = (sim: Sim, id: string) => sim.chips.find((c) => c.id === id)!;

export function startOp(sim: Sim, id: string, kind: 'regulate' | 'flush', channel: Channel, now: number) {
  const c = chipOf(sim, id);
  c.op = { kind, channel, until: now + OP_MS[kind] };
  addLog(sim, { t: now, chipId: id, kind, event: kind === 'regulate' ? 'Regulate started' : `Flush started, ${channel} channel`, by: USER, note: '' });
}
export function setFlow(sim: Sim, id: string, ch: Channel, v: number, reason: string, now: number) {
  const c = chipOf(sim, id);
  const old = c.set[ch];
  c.set[ch] = v;
  addLog(sim, { t: now, chipId: id, kind: 'flow', event: `Flow ${old} → ${v} µL/hr, ${ch} channel`, by: USER, note: reason });
  return old;
}
export function pauseChips(sim: Sim, ids: string[], reason: string, now: number) {
  for (const id of ids) {
    const c = chipOf(sim, id);
    if (c.pausedSince === null) { c.pausedSince = now; c.pauseReason = reason; addLog(sim, { t: now, chipId: id, kind: 'pause', event: 'Flow paused', by: USER, note: reason }); }
  }
}
export function resumeChips(sim: Sim, ids: string[], now: number) {
  for (const id of ids) {
    const c = chipOf(sim, id);
    if (c.pausedSince !== null) { c.pausedSince = null; c.pauseReason = ''; addLog(sim, { t: now, chipId: id, kind: 'resume', event: 'Flow resumed', by: USER, note: '' }); }
  }
}
export function acknowledge(sim: Sim, alertId: string, now: number) {
  const a = sim.alerts.find((x) => x.id === alertId);
  if (a && !a.ack) { a.ack = true; addLog(sim, { t: now, chipId: a.chipId, kind: 'ack', event: 'Alarm acknowledged', by: USER, note: '' }); }
}
export function markFalseAlarm(sim: Sim, id: string, reason: string, now: number) {
  const c = chipOf(sim, id);
  c.suppressed = true;
  const a = openAlert(sim, id);
  if (a) a.resolvedAt = now;
  addLog(sim, { t: now, chipId: id, kind: 'false', event: 'Marked as false alarm', by: USER, note: reason });
}
export function markRefilled(sim: Sim, id: string, now: number) {
  const c = chipOf(sim, id);
  if (c.fault?.kind === 'lowflow') c.fault = null;
  addLog(sim, { t: now, chipId: id, kind: 'refill', event: 'Inlet reservoir refilled', by: USER, note: '' });
}
export function triggerBubble(sim: Sim, now: number): string | null {
  const pool = sim.chips.filter((c) => !c.fault && !c.op && c.pausedSince === null && chipStatus(c, now) === 'optimal');
  if (!pool.length) return null;
  const c = pool[Math.floor(Math.random() * pool.length)];
  c.fault = { kind: 'bubble', channel: Math.random() < 0.5 ? 'top' : 'bottom', start: now - 10.5 * 60000 };
  return c.id;
}
