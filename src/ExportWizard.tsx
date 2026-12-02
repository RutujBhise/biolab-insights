import React, { useMemo, useState } from 'react';
import { Chip, FLOW_ALARM, FLOW_WARN, P_ALARM, P_WARN, SHEAR_K, Sim } from './sim';
import { Modal, fmtStamp } from './ui';
import { IconCheck, IconWarning, IconX } from './icons';

type Preset = 'dosing' | '24h' | '6h' | 'custom';
type Format = 'csv' | 'prism' | 'pdf';
const toLocalInput = (t: number) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const fromLocalInput = (s: string) => (s ? new Date(s).getTime() : NaN);

interface Row { t: number; chip: Chip; ch: 'Top' | 'Bottom'; flow: number; shear: number; p: number; status: string; event: string; }

export function ExportWizard({ sim, now, presetChip, onClose, onCopied }: {
  sim: Sim; now: number; presetChip: string | null; onClose: () => void; onCopied: (ok: boolean) => void;
}) {
  const [step, setStep] = useState(1);
  const [preset, setPreset] = useState<Preset>('dosing');
  const [start, setStart] = useState(toLocalInput(sim.runStart));
  const [end, setEnd] = useState(toLocalInput(now));
  const [scope, setScope] = useState<string>(presetChip ?? 'all');
  const [params, setParams] = useState({ flow: true, shear: true, pressure: true });
  const [anomalies, setAnomalies] = useState(false);
  const [format, setFormat] = useState<Format>('csv');
  const [sampling, setSampling] = useState('raw');
  const [prismParam, setPrismParam] = useState('pressure');
  const [fileName, setFileName] = useState('');
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p === 'dosing') { setStart(toLocalInput(sim.runStart)); setEnd(toLocalInput(now)); }
    if (p === '24h') { setStart(toLocalInput(now - 24 * 3600e3)); setEnd(toLocalInput(now)); }
    if (p === '6h') { setStart(toLocalInput(now - 6 * 3600e3)); setEnd(toLocalInput(now)); }
  };
  const t0 = fromLocalInput(start), t1 = fromLocalInput(end) + 59999;
  const rangeError = !isFinite(t0) || !isFinite(t1) ? 'Enter both a start and an end.' : t1 <= t0 ? 'End must be after start.' : '';
  const noParams = !params.flow && !params.shear && !params.pressure;
  const chips = sim.chips.filter((c) => scope === 'all' || (scope.length === 1 ? c.zoe === scope : c.id === scope));

  const rows = useMemo(() => {
    if (rangeError) return [] as Row[];
    const out: Row[] = [];
    for (const c of chips) {
      const logs = sim.log.filter((l) => l.chipId === c.id || l.chipId === 'All');
      let prevT = -Infinity;
      for (const s of c.samples) {
        if (s.t < t0 || s.t > t1) { prevT = s.t; continue; }
        const ev = logs.find((l) => l.t > prevT && l.t <= s.t)?.event ?? '';
        for (const ch of ['Top', 'Bottom'] as const) {
          const flow = ch === 'Top' ? s.fT : s.fB, sp = ch === 'Top' ? s.sT : s.sB, p = ch === 'Top' ? s.pT : s.pB;
          const dev = Math.abs(flow / sp - 1) * 100;
          const status = s.paused ? 'Paused' : Math.abs(p) > P_ALARM || dev > FLOW_ALARM ? 'Alarm' : Math.abs(p) > P_WARN || dev > FLOW_WARN ? 'Warning' : 'Optimal';
          if (anomalies && (status === 'Optimal' || status === 'Paused')) continue;
          out.push({ t: s.t, chip: c, ch, flow, shear: flow * SHEAR_K, p, status, event: ev });
        }
        prevT = s.t;
      }
    }
    return out.sort((a, b) => b.t - a.t);
  }, [start, end, scope, anomalies, sim.log.length]);

  const minutes = isFinite(t0) && isFinite(t1) ? (t1 - t0) / 60000 : 0;
  const exportRows = format === 'csv' && sampling !== 'raw' && !anomalies ? Math.round(minutes / (sampling === '1m' ? 1 : 5)) * chips.length * 2 : rows.length;
  const name = fileName || `R-2611_${scope === 'all' ? 'all-chips' : scope.length === 1 ? `Zoe${scope}` : scope}_${(start || '').slice(0, 10)}_${format === 'csv' ? `${sampling}.csv` : format === 'prism' ? 'prism.csv' : 'summary.pdf'}`;
  const scopeLabel = scope === 'all' ? `All ${sim.chips.length} chips` : scope.length === 1 ? `Zoë ${scope} (12 chips)` : `Chip ${scope}`;
  const fmtLabel = { csv: 'CSV', prism: 'Prism-ready table', pdf: 'PDF run summary' }[format];
  const canNext = step === 1 ? !rangeError && !noParams && rows.length > 0 : true;

  const doExport = () => { setPhase('working'); window.setTimeout(() => setPhase('done'), 1200); };
  const copySummary = async () => {
    const txt = `BioLab Insights export, run R-2611\n${scopeLabel}\n${fmtStamp(t0)} to ${fmtStamp(t1)}\nFormat: ${fmtLabel}\nRows: ${exportRows.toLocaleString()}\nFile: ${name}`;
    try { await navigator.clipboard.writeText(txt); onCopied(true); } catch { onCopied(false); }
  };
  const steps = ['Select data', 'Format', 'Review'];

  return (
    <Modal labelledBy="exp-h" onClose={onClose} width={1040} className="modal-export">
      <div className="exp-head">
        <h2 id="exp-h" className="title" tabIndex={-1} data-autofocus>Export run data, R-2611</h2>
        <ol className="steps">{steps.map((s, i) => (
          <li key={s} aria-current={step === i + 1 ? 'step' : undefined} className={step > i + 1 ? 'done' : step === i + 1 ? 'now' : ''}>
            <span className="step-n">{step > i + 1 ? <IconCheck size={14} /> : i + 1}</span>{s}
          </li>))}</ol>
        <button className="icon-btn" onClick={onClose} aria-label="Close export"><IconX size={20} /></button>
      </div>

      {step === 1 && (
        <div className="exp-body">
          <div className="exp-filters">
            <fieldset>
              <legend className="v-label">Date range</legend>
              <div className="chips-row">
                {([['dosing', 'Dosing window so far'], ['24h', 'Last 24 h'], ['6h', 'Last 6 h'], ['custom', 'Custom']] as [Preset, string][]).map(([k, l]) => (
                  <button key={k} className="pill" aria-pressed={preset === k} onClick={() => choosePreset(k)}>{l}</button>))}
              </div>
              <label className="field"><span className="v-label">Start</span>
                <input type="datetime-local" value={start} onChange={(e) => { setStart(e.target.value); setPreset('custom'); }} aria-describedby="range-hint range-err" aria-invalid={!!rangeError} /></label>
              <label className="field"><span className="v-label">End</span>
                <input type="datetime-local" value={end} onChange={(e) => { setEnd(e.target.value); setPreset('custom'); }} aria-describedby="range-hint range-err" aria-invalid={!!rangeError} /></label>
              <p id="range-hint" className="dim small">Type a date and time, or use the calendar button in each field.</p>
              {rangeError && <p id="range-err" className="field-error"><IconWarning size={16} /> {rangeError}</p>}
            </fieldset>
            <label className="field"><span className="v-label">Chips</span>
              <select value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="all">All {sim.chips.length} chips</option><option value="A">Zoë A (12 chips)</option><option value="B">Zoë B (12 chips)</option>
                {sim.chips.map((c) => <option key={c.id} value={c.id}>{c.id}, {c.organ}</option>)}
              </select></label>
            <fieldset>
              <legend className="v-label">Parameters</legend>
              {(['flow', 'shear', 'pressure'] as const).map((k) => (
                <label key={k} className="check"><input type="checkbox" checked={params[k]} onChange={(e) => setParams({ ...params, [k]: e.target.checked })} />
                  {{ flow: 'Flow rate', shear: 'Shear stress (derived)', pressure: 'Pressure vs baseline' }[k]}</label>))}
              {noParams && <p className="field-error"><IconWarning size={16} /> Choose at least one parameter.</p>}
            </fieldset>
            <label className="switch"><input type="checkbox" checked={anomalies} onChange={(e) => setAnomalies(e.target.checked)} /><span>Anomalies only</span></label>
          </div>
          <div className="exp-preview">
            <p className="dim small">Preview of the first 50 rows, newest first</p>
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <th scope="col" className="sticky-col">Timestamp</th><th scope="col">Bay</th><th scope="col">Organ</th><th scope="col">Channel</th>
                  {params.flow && <th scope="col" className="num">Flow µL/hr</th>}
                  {params.shear && <th scope="col" className="num">Shear dyne/cm²</th>}
                  {params.pressure && <th scope="col" className="num">Pressure Δ</th>}
                  <th scope="col">Status</th><th scope="col">Event</th></tr></thead>
                <tbody>{rows.slice(0, 50).map((r, i) => (
                  <tr key={i} className={`row-${r.status.toLowerCase()}`}>
                    <td className="mono sticky-col">{fmtStamp(r.t)}</td><td className="mono">{r.chip.id}</td><td>{r.chip.organ}</td><td>{r.ch}</td>
                    {params.flow && <td className="num">{r.flow.toFixed(1)}</td>}
                    {params.shear && <td className="num">{r.shear.toFixed(3)}</td>}
                    {params.pressure && <td className="num">{r.p.toFixed(1)}%</td>}
                    <td>{r.status}</td><td>{r.event}</td></tr>))}
                  {!rows.length && <tr><td colSpan={9} className="empty">No readings match. Widen the date range or turn off Anomalies only.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="exp-body exp-single">
          <fieldset className="formats">
            <legend className="visually-hidden">File format</legend>
            {([['csv', 'CSV', 'One row per reading and channel, with ISO timestamps and an anomaly flag column.'],
              ['prism', 'Prism-ready table', 'Elapsed hours as X and one column per chip, laid out for GraphPad Prism’s XY table import.'],
              ['pdf', 'PDF run summary', 'Alarms, interventions with reasons, and a chart per chip for the study file.']] as [Format, string, string][]).map(([k, l, d]) => (
              <label key={k} className={`format-card${format === k ? ' on' : ''}`}>
                <input type="radio" name="fmt" checked={format === k} onChange={() => setFormat(k)} />
                <span className="format-name">{format === k && <IconCheck size={16} />}{l}</span>
                <span className="dim">{d}</span>
              </label>))}
          </fieldset>
          {format === 'csv' && <label className="field narrow"><span className="v-label">Sampling</span>
            <select value={sampling} onChange={(e) => setSampling(e.target.value)} disabled={anomalies}>
              <option value="raw">Raw readings</option><option value="1m">1-minute means</option><option value="5m">5-minute means</option></select>
            {anomalies && <span className="dim small">Anomaly exports keep raw readings.</span>}</label>}
          {format === 'prism' && <label className="field narrow"><span className="v-label">Parameter</span>
            <select value={prismParam} onChange={(e) => setPrismParam(e.target.value)}>
              <option value="pressure">Pressure vs baseline</option><option value="flow">Flow rate</option><option value="shear">Shear stress</option></select></label>}
          {format === 'pdf' && <p className="dim small">Convenience report, not a validated electronic record.</p>}
        </div>
      )}

      {step === 3 && (
        <div className="exp-body exp-single">
          {phase !== 'done' ? (
            <>
              <dl className="summary">
                <dt>Range</dt><dd>{fmtStamp(t0)} to {fmtStamp(t1)}</dd>
                <dt>Chips</dt><dd>{scopeLabel}</dd>
                <dt>Parameters</dt><dd>{[params.flow && 'Flow', params.shear && 'Shear', params.pressure && 'Pressure'].filter(Boolean).join(', ')}</dd>
                <dt>Format</dt><dd>{fmtLabel}{anomalies ? ', anomalies only' : ''}</dd>
                <dt>Rows</dt><dd>{exportRows.toLocaleString()}</dd>
              </dl>
              <label className="field"><span className="v-label">File name</span><input value={name} onChange={(e) => setFileName(e.target.value)} /></label>
              {phase === 'working' && <div className="progress" role="progressbar" aria-label="Preparing export"><div /></div>}
            </>
          ) : (
            <div className="done-state" role="status">
              <p className="title"><span className="tone-optimal"><IconCheck size={20} /></span> Exported {exportRows.toLocaleString()} rows</p>
              <p className="dim">{name}. This prototype doesn’t create real files.</p>
              <div className="row-gap"><button className="btn btn-lg" onClick={copySummary}>Copy summary for lab notebook</button></div>
            </div>
          )}
        </div>
      )}

      <div className="exp-foot">
        <span className="data-md">{exportRows.toLocaleString()} rows, {chips.length} chip{chips.length === 1 ? '' : 's'}</span>
        <div className="row-gap">
          {phase === 'done' ? <button className="btn btn-primary btn-lg" onClick={onClose}>Done</button> : (
            <>
              <button className="btn btn-ghost btn-lg" onClick={onClose}>Cancel</button>
              {step > 1 && <button className="btn btn-lg" onClick={() => setStep(step - 1)} disabled={phase === 'working'}>Back</button>}
              {step < 3 ? <button className="btn btn-primary btn-lg" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>
                : <button className="btn btn-primary btn-lg" onClick={doExport} disabled={phase === 'working'}>Export</button>}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
