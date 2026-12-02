import React from 'react';
import { Alert, Chip, P_WARN, SHEAR_K, Status, chipSlug, readings } from './sim';
import { StatusBadge, ago, signed, statusLabel } from './ui';

function Sparkline({ chip, now }: { chip: Chip; now: number }) {
  const W = 276, H = 40, t0 = now - 6 * 3600e3, lo = -30, hi = 30;
  const r = readings(chip, now);
  const key = r.worst === 'top' ? 'pT' : 'pB';
  const pts: string[] = [];
  let lastX = -1;
  for (const s of chip.samples) {
    if (s.t < t0) continue;
    const x = ((s.t - t0) / (now - t0)) * W;
    if (x - lastX < 2 && s !== chip.samples[chip.samples.length - 1]) continue;
    lastX = x;
    const v = s.paused ? 0 : Math.max(lo, Math.min(hi, s[key]));
    pts.push(`${x.toFixed(1)},${(((hi - v) / (hi - lo)) * H).toFixed(1)}`);
  }
  const bandY = ((hi - P_WARN) / (hi - lo)) * H, bandH = ((2 * P_WARN) / (hi - lo)) * H;
  const st = chip.pausedSince !== null || chip.op ? 'neutral' : 'auto';
  return (
    <svg className={`spark spark-${st}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y={bandY} width={W} height={bandH} className="spark-band" />
      <polyline points={pts.join(' ')} fill="none" className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const unitWords = 'microliters per hour';

export function TelemetryCard({ chip, status, now, alert, tabIndex, onFocus, cardRef }: {
  chip: Chip; status: Status; now: number; alert: Alert | null; tabIndex: number;
  onFocus: () => void; cardRef: (el: HTMLAnchorElement | null) => void;
}) {
  const r = readings(chip, now);
  const pressure = r.worst === 'top' ? r.pT : r.pB;
  const shear = r.fB * SHEAR_K;
  const inactive = status === 'paused' || status === 'regulating';
  const last = chip.samples[chip.samples.length - 1];
  const opLabel = chip.op?.kind === 'flush' ? 'Flushing' : undefined;
  const mins = alert ? Math.max(1, Math.round((now - alert.startedAt) / 60000)) : 0;
  const label = [
    `${chip.id}, ${chip.organ}, ${opLabel ?? statusLabel(status)}.`,
    inactive ? 'Flow paused.' : `Flow top ${r.fT.toFixed(0)}, bottom ${r.fB.toFixed(0)} ${unitWords}.`,
    inactive ? '' : `Pressure ${Math.abs(pressure).toFixed(0)} percent ${pressure < 0 ? 'below' : 'above'} baseline.`,
    alert ? `Alarm for ${mins} minutes. Open to triage.` : '',
  ].filter(Boolean).join(' ');
  return (
    <a href={`#${chipSlug(chip.id)}`} className={`card card-${status}`} tabIndex={tabIndex}
      onFocus={onFocus} ref={cardRef} aria-label={label}>
      <div className="card-row card-id">
        <span><span className="mono dim">{chip.id}</span> <strong>{chip.organ}</strong></span>
        <StatusBadge status={status} label={opLabel} pulse={status === 'alarm' && !!alert && now - alert.startedAt < 1300} />
      </div>
      <div className="card-ctx">{chip.compound}, {chip.donor}</div>
      <div className="vitals">
        <div><span className="v-label">Flow T/B</span><span className="v-val">{inactive ? '—' : `${r.fT.toFixed(0)} / ${r.fB.toFixed(0)}`}</span><span className="v-unit">µL/hr</span></div>
        <div><span className="v-label">Shear B</span><span className="v-val">{inactive ? '—' : shear.toFixed(3)}</span><span className="v-unit">dyne/cm²</span></div>
        <div><span className="v-label">Pressure</span><span className="v-val">{inactive ? '—' : `${signed(pressure)}%`}</span><span className="v-unit">vs baseline</span></div>
      </div>
      <Sparkline chip={chip} now={now} />
      <div className="card-foot">
        {alert && status === 'alarm'
          ? <span className="foot-alarm">Alarm for {mins} min. Open to triage</span>
          : status === 'paused' ? <span>Paused: {chip.pauseReason || 'no reason given'}</span>
          : <span>Pressure, last 6 h</span>}
        <span>{last ? ago(now - last.t) : ''}</span>
      </div>
    </a>
  );
}
