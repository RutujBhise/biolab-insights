import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Channel, Sim, acknowledge, assess, chipSlug, chipStatus, createSim, markFalseAlarm, markRefilled, pauseChips,
  resumeChips, setFlow, startOp, tick, triggerBubble, windowAt, readings,
} from './sim';
import { Fleet, Filter } from './Fleet';
import { ChipAction, ChipView } from './ChipView';
import { FlowDrawer } from './FlowDrawer';
import { ExportWizard } from './ExportWizard';
import { Modal, prefersReducedMotion } from './ui';
import { IconBell, IconExport, IconFlask, IconGrid, IconPause, IconSearch, IconSliders, IconWarning, IconX } from './icons';

type Route = { view: 'fleet' | 'alerts' | 'export' } | { view: 'chip'; id: string };
function parseHash(sim: Sim): Route {
  const h = location.hash.replace('#', '');
  const m = /^chip-([ab])(\d{2})$/.exec(h);
  if (m) { const id = `${m[1].toUpperCase()}-${m[2]}`; if (sim.chips.some((c) => c.id === id)) return { view: 'chip', id }; }
  if (h === 'alerts' || h === 'export') return { view: h };
  return { view: 'fleet' };
}
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage may be unavailable */ } },
};

type Dialog =
  | { kind: 'pause'; chipId: string | null }
  | { kind: 'confirm'; title: string; body: string; confirm: string; danger?: boolean; run: () => void }
  | { kind: 'false'; chipId: string }
  | { kind: 'settings' } | { kind: 'shortcuts' } | null;
interface Toast { id: number; msg: string; undo?: () => void; ms: number; }

export function App() {
  const simRef = useRef<Sim>(createSim(Date.now()));
  const sim = simRef.current;
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [now, setNow] = useState(Date.now());
  const [route, setRoute] = useState<Route>(() => parseHash(sim));
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState<{ chipId: string; channel: Channel } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (store.get('bl-theme') === 'light' ? 'light' : 'dark'));
  const [singleKeys, setSingleKeys] = useState(() => store.get('bl-single') !== 'off');
  const [phone, setPhone] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [intro, setIntro] = useState(() => store.get('bl-intro') !== 'seen');
  const [exportChip, setExportChip] = useState<string | null>(null);
  const [assertive, setAssertive] = useState('');
  const [polite, setPolite] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const lastPolite = useRef(0);

  const update = () => { setNow(Date.now()); force(); };

  // Live data
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now();
      const ev = tick(simRef.current, t);
      if (ev.newAlarms.length) {
        const worst = ev.newAlarms[0];
        const c = simRef.current.chips.find((x) => x.id === worst.chipId)!;
        setAssertive(ev.newAlarms.length > 1
          ? `${ev.newAlarms.length} new alarms. Most severe: ${c.id} ${c.organ}.`
          : `New alarm: ${c.id} ${c.organ}, readings in the alarm zone.`);
      } else if (ev.cleared.length && t - lastPolite.current > 30000) {
        lastPolite.current = t;
        setPolite(`${ev.cleared.map((a) => a.chipId).join(', ')} back within band.`);
      }
      setNow(t); force();
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

  // Routing
  useEffect(() => {
    const on = () => { setRoute(parseHash(simRef.current)); setDrawer(null); mainRef.current?.scrollTo?.(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (route.view === 'alerts') setFilter('attention');
    else if (route.view === 'fleet') setFilter((f) => (f === 'attention' ? 'all' : f));
  }, [route.view]);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme); store.set('bl-theme', theme);
  }, [theme]);
  useEffect(() => { store.set('bl-single', singleKeys ? 'on' : 'off'); }, [singleKeys]);

  // Toast timer
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast((x) => (x && x.id === toast.id ? null : x)), toast.ms);
    return () => window.clearTimeout(t);
  }, [toast]);
  const showToast = (msg: string, undo?: () => void, ms = undo ? 10000 : 5000) => setToast({ id: Date.now(), msg, undo, ms });

  const go = (hash: string) => { if (location.hash === `#${hash}`) setRoute(parseHash(sim)); else location.hash = hash; };
  const chip = route.view === 'chip' ? sim.chips.find((c) => c.id === route.id)! : null;
  const dosingHour = Math.floor((now - sim.runStart) / 3600e3);
  const unacked = sim.alerts.filter((a) => a.resolvedAt === null && !a.ack);

  const confirmOp = (id: string, kind: 'regulate' | 'flush', channel: Channel) => setDialog({
    kind: 'confirm',
    title: kind === 'regulate' ? `Run Regulate on ${id}?` : `Flush the ${channel} channel on ${id}?`,
    body: kind === 'regulate'
      ? 'Flow pauses briefly while the cycle clears bubbles from the channels. In this demo the cycle takes 20 seconds.'
      : 'Media runs at high flow for a short time to clear the channel. In this demo it takes 10 seconds.',
    confirm: kind === 'regulate' ? 'Run Regulate' : 'Flush channel',
    run: () => { startOp(sim, id, kind, channel, Date.now()); showToast(kind === 'regulate' ? `Regulate started on ${id}` : `Flush started on ${id}, ${channel} channel`); update(); },
  });

  const onAction = (a: ChipAction) => {
    if (!chip) return;
    const ch: Channel = assess(windowAt(chip, now)).breach?.channel ?? readings(chip, now).worst;
    switch (a.type) {
      case 'regulate': return confirmOp(chip.id, 'regulate', ch);
      case 'flush': return confirmOp(chip.id, 'flush', a.channel);
      case 'pause': return setDialog({ kind: 'pause', chipId: chip.id });
      case 'resume': resumeChips(sim, [chip.id], Date.now()); showToast(`Flow resumed on ${chip.id}`); return update();
      case 'adjust': return setDrawer({ chipId: chip.id, channel: ch });
      case 'false': return setDialog({ kind: 'false', chipId: chip.id });
      case 'refill': markRefilled(sim, chip.id, Date.now()); showToast(`Logged: inlet reservoir refilled on ${chip.id}`); return update();
      case 'export': setExportChip(chip.id); return go('export');
      case 'ack': acknowledge(sim, a.alertId, Date.now()); showToast('Alarm acknowledged. It stays on the card until readings recover.'); return update();
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (e.altKey && e.code === 'KeyA') {
        e.preventDefault();
        const a = simRef.current.alerts.filter((x) => x.resolvedAt === null && !x.ack).sort((x, y) => y.startedAt - x.startedAt)[0];
        if (a) go(chipSlug(a.chipId)); else showToast('No unacknowledged alarms');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); searchRef.current?.focus();
      } else if (e.altKey && e.code === 'KeyF' && route.view === 'chip') {
        e.preventDefault(); onAction({ type: 'adjust' });
      } else if (e.altKey && e.code === 'KeyR' && route.view === 'chip') {
        e.preventDefault(); onAction({ type: 'regulate' });
      } else if (e.key === 'Escape' && drawer) {
        setDrawer(null);
      } else if (e.key === '?' && singleKeys && !typing && !dialog) {
        e.preventDefault(); setDialog({ kind: 'shortcuts' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const dismissIntro = () => { setIntro(false); store.set('bl-intro', 'seen'); };

  const nav = [
    { key: 'fleet', label: 'Fleet', Icon: IconGrid, href: '#fleet', on: route.view === 'fleet' || route.view === 'chip' },
    { key: 'alerts', label: 'Alerts', Icon: IconBell, href: '#alerts', on: route.view === 'alerts', count: unacked.length },
    { key: 'export', label: 'Export', Icon: IconExport, href: '#export', on: route.view === 'export' },
  ];

  return (
    <div className={`stage${phone ? ' phone' : ''}`}>
      <div className="device">
        <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); (bannerRef.current ?? mainRef.current)?.focus(); }}>Skip to alerts</a>
        <div className="shell">
          <nav className="rail" aria-label="Main">
            {nav.map((n) => (
              <a key={n.key} href={n.href} className="rail-item" aria-current={n.on ? 'page' : undefined}>
                <span className="rail-icon"><n.Icon size={24} />{!!n.count && <span className="count" aria-label={`${n.count} unacknowledged`}>{n.count}</span>}</span>
                <span>{n.label}</span>
              </a>
            ))}
            <button className="rail-item" onClick={() => setDialog({ kind: 'settings' })}><span className="rail-icon"><IconSliders size={24} /></span><span>Settings</span></button>
          </nav>
          <header className="topbar">
            <div className="brand"><IconFlask size={20} /><span className="brand-name">BioLab Insights</span><span className="orb">Orb 01, 2 Zoës, 24 chips</span></div>
            <div className="top-right">
              <label className="search"><IconSearch size={16} /><span className="visually-hidden">Search chips</span>
                <input ref={searchRef} type="search" placeholder="Search chips, organs, compounds" value={query}
                  onChange={(e) => { setQuery(e.target.value); if (route.view === 'chip') go('fleet'); }} /><kbd className="kbd">Ctrl K</kbd></label>
              <a className="icon-btn bell" href="#alerts" aria-label={`Alerts, ${unacked.length} unacknowledged`}><IconBell size={20} />{!!unacked.length && <span className="count">{unacked.length}</span>}</a>
              <button className="btn btn-danger-outline" onClick={() => setDialog({ kind: 'pause', chipId: chip?.id ?? null })}><IconPause size={16} /><span className="hide-sm">Pause flow</span></button>
              <span className="avatar" aria-label="Signed in as Sarah Chen" role="img">SC</span>
            </div>
          </header>
          <div className={`main-wrap${drawer ? ' with-drawer' : ''}`}>
            <main id="main" ref={mainRef} tabIndex={-1} className="main">
              {route.view === 'chip' && chip
                ? <ChipView key={chip.id} chip={chip} sim={sim} now={now} onAction={onAction} dosingHour={dosingHour} />
                : <Fleet sim={sim} now={now} filter={filter} setFilter={(f) => { setFilter(f); if (route.view === 'alerts' && f !== 'attention') go('fleet'); }}
                  query={query} bannerRef={bannerRef} dosingHour={dosingHour}
                  onAck={(id) => { acknowledge(sim, id, Date.now()); showToast('Alarm acknowledged. It stays on the card until readings recover.'); update(); }}
                  onResumeAll={(ids) => { resumeChips(sim, ids, Date.now()); showToast(`Flow resumed on ${ids.length} chip${ids.length > 1 ? 's' : ''}`); update(); }} />}
            </main>
            {drawer && chip && (
              <FlowDrawer key={drawer.chipId} chip={chip} initialChannel={drawer.channel} onClose={() => setDrawer(null)}
                onApply={(ch, v, reason) => {
                  const old = setFlow(sim, chip.id, ch, v, reason, Date.now());
                  setDrawer(null);
                  showToast(`Flow set to ${v} µL/hr on ${chip.id} ${ch} channel`, () => { setFlow(sim, chip.id, ch, old, 'Undo', Date.now()); showToast(`Flow back to ${old} µL/hr`); update(); });
                  update();
                }} />
            )}
          </div>
        </div>

        {route.view === 'export' && (
          <ExportWizard sim={sim} now={now} presetChip={exportChip} onClose={() => { const back = exportChip ? chipSlug(exportChip) : 'fleet'; setExportChip(null); go(back); }}
            onCopied={(ok) => showToast(ok ? 'Summary copied' : 'Copying isn’t available here. Select the text in the review step instead.')} />
        )}

        {dialog?.kind === 'pause' && <PauseDialog sim={sim} chipId={dialog.chipId} onClose={() => setDialog(null)}
          onPause={(ids, reason) => { pauseChips(sim, ids, reason, Date.now()); setDialog(null); showToast(`Flow paused on ${ids.length} chip${ids.length > 1 ? 's' : ''}`, () => { resumeChips(sim, ids, Date.now()); showToast('Flow resumed'); update(); }); update(); }} />}
        {dialog?.kind === 'confirm' && <ConfirmDialog d={dialog} onClose={() => setDialog(null)} />}
        {dialog?.kind === 'false' && <FalseAlarmDialog chipId={dialog.chipId} onClose={() => setDialog(null)}
          onConfirm={(reason) => { markFalseAlarm(sim, dialog.chipId, reason, Date.now()); setDialog(null); showToast(`Marked as false alarm on ${dialog.chipId}. Logged with your reason.`); update(); }} />}
        {dialog?.kind === 'settings' && <SettingsDialog theme={theme} setTheme={setTheme} singleKeys={singleKeys} setSingleKeys={setSingleKeys} onClose={() => setDialog(null)} onShortcuts={() => setDialog({ kind: 'shortcuts' })} />}
        {dialog?.kind === 'shortcuts' && <ShortcutsDialog onClose={() => setDialog(null)} singleKeys={singleKeys} />}

        <ToastView toast={toast} onClose={() => setToast(null)} />
        <div className="visually-hidden" aria-live="assertive" role="alert">{assertive}</div>
        <div className="visually-hidden" aria-live="polite">{polite}</div>
      </div>

      <div className="demo">
        {intro && !demoOpen && (
          <div className="intro" role="note">
            <p><strong>Portfolio prototype.</strong> Data is simulated and updates live. Open Demo controls to trigger an alarm, switch theme or preview the phone layout. The <a href="case-study.pdf" target="_blank" rel="noopener">case study</a> explains the design decisions.</p>
            <button className="btn btn-ghost" onClick={dismissIntro}>Got it</button>
          </div>
        )}
        {demoOpen && (
          <div className="demo-panel" role="dialog" aria-labelledby="demo-h" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDemoOpen(false); } }}>
            <h2 id="demo-h" className="title">Demo controls</h2>
            <div className="seg seg-full" role="group" aria-label="Layout preview">
              <button className="seg-btn" aria-pressed={!phone} onClick={() => setPhone(false)}>Desktop</button>
              <button className="seg-btn" aria-pressed={phone} onClick={() => setPhone(true)}>Phone, 390 px</button>
            </div>
            <div className="seg seg-full" role="group" aria-label="Theme">
              <button className="seg-btn" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Lab Dark</button>
              <button className="seg-btn" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Lab Light</button>
            </div>
            <button className="btn" onClick={() => { const id = triggerBubble(sim, Date.now()); showToast(id ? `Bubble simulated on ${id}. The alarm fires within a few seconds.` : 'No healthy chip left to simulate on'); update(); }}><IconWarning size={16} />Simulate a bubble</button>
            <button className="btn" onClick={() => { simRef.current = createSim(Date.now()); setDrawer(null); setDialog(null); go('fleet'); showToast('Demo reset'); update(); }}>Reset demo</button>
            <button className="btn btn-ghost" onClick={() => setDialog({ kind: 'shortcuts' })}>Keyboard shortcuts</button>
            <a className="btn btn-ghost" href="case-study.pdf" target="_blank" rel="noopener">Read the case study (PDF)</a>
          </div>
        )}
        <button className="btn demo-btn" aria-expanded={demoOpen} onClick={() => { setDemoOpen(!demoOpen); dismissIntro(); }}>{demoOpen ? <IconX size={16} /> : <IconSliders size={16} />}Demo controls</button>
      </div>
    </div>
  );
}

function PauseDialog({ sim, chipId, onClose, onPause }: { sim: Sim; chipId: string | null; onClose: () => void; onPause: (ids: string[], reason: string) => void }) {
  const chip = chipId ? sim.chips.find((c) => c.id === chipId)! : null;
  const active = (ids: string[]) => ids.filter((id) => sim.chips.find((c) => c.id === id)!.pausedSince === null);
  const scopes = [
    ...(chip ? [{ key: 'chip', label: `This chip, ${chip.id}`, ids: [chip.id] }] : []),
    ...(['A', 'B'] as const).filter((z) => !chip || chip.zoe === z).map((z) => ({ key: z, label: `Zoë ${z}`, ids: sim.chips.filter((c) => c.zoe === z).map((c) => c.id) })),
    { key: 'all', label: 'All Zoës on Orb 01', ids: sim.chips.map((c) => c.id) },
  ].map((s) => ({ ...s, ids: active(s.ids) }));
  const [scope, setScope] = useState(scopes[0].key);
  const [reason, setReason] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const sel = scopes.find((s) => s.key === scope)!;
  return (
    <Modal labelledBy="pause-h" onClose={onClose} initialFocus={cancelRef}>
      <h2 id="pause-h" className="title">Pause flow</h2>
      <fieldset className="radio-list"><legend className="v-label">Which chips?</legend>
        {scopes.map((s) => <label key={s.key} className="radio-row"><input type="radio" name="scope" checked={scope === s.key} onChange={() => setScope(s.key)} />{s.label}<span className="dim">{s.ids.length} flowing</span></label>)}
      </fieldset>
      <div className="notice tone-bg-warning"><IconWarning size={16} /> Chips get no fresh media while paused. Resume within the window your protocol allows.</div>
      <label className="field"><span className="v-label">Reason (required)</span>
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose a reason</option><option>Media change</option><option>Imaging</option><option>Suspected leak</option><option>Other</option>
        </select></label>
      <div className="dialog-actions">
        <button ref={cancelRef} className="btn btn-ghost btn-lg" onClick={onClose}>Cancel</button>
        <button className="btn btn-danger btn-lg" disabled={!reason || !sel.ids.length} onClick={() => onPause(sel.ids, reason)}>Pause {sel.ids.length} chip{sel.ids.length === 1 ? '' : 's'}</button>
      </div>
    </Modal>
  );
}

function ConfirmDialog({ d, onClose }: { d: Extract<Dialog, { kind: 'confirm' }>; onClose: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Modal labelledBy="confirm-h" onClose={onClose} initialFocus={cancelRef} className="sheet">
      <h2 id="confirm-h" className="title">{d.title}</h2>
      <p>{d.body}</p>
      <div className="dialog-actions">
        <button ref={cancelRef} className="btn btn-ghost btn-lg" onClick={onClose}>Cancel</button>
        <button className={`btn btn-lg ${d.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { d.run(); onClose(); }}>{d.confirm}</button>
      </div>
    </Modal>
  );
}

function FalseAlarmDialog({ chipId, onClose, onConfirm }: { chipId: string; onClose: () => void; onConfirm: (r: string) => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const final = reason === 'Other' ? note.trim() : reason;
  return (
    <Modal labelledBy="false-h" onClose={onClose}>
      <h2 id="false-h" className="title" tabIndex={-1} data-autofocus>Mark {chipId} as a false alarm?</h2>
      <p>The alarm clears and is logged with your reason. It re-alerts if readings get worse.</p>
      <label className="field"><span className="v-label">Reason (required)</span>
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose a reason</option><option>Sensor artifact during handling</option><option>Expected after media change</option><option>Imaging in progress</option><option>Other</option>
        </select></label>
      {reason === 'Other' && <label className="field"><span className="v-label">Note (required)</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
      <div className="dialog-actions">
        <button className="btn btn-ghost btn-lg" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary btn-lg" disabled={!final} onClick={() => onConfirm(final)}>Mark as false alarm</button>
      </div>
    </Modal>
  );
}

function SettingsDialog({ theme, setTheme, singleKeys, setSingleKeys, onClose, onShortcuts }: {
  theme: 'dark' | 'light'; setTheme: (t: 'dark' | 'light') => void; singleKeys: boolean; setSingleKeys: (b: boolean) => void; onClose: () => void; onShortcuts: () => void;
}) {
  return (
    <Modal labelledBy="set-h" onClose={onClose}>
      <h2 id="set-h" className="title" tabIndex={-1} data-autofocus>Settings</h2>
      <fieldset className="radio-list"><legend className="v-label">Theme</legend>
        <label className="radio-row"><input type="radio" name="theme" checked={theme === 'dark'} onChange={() => setTheme('dark')} />Lab Dark<span className="dim">For dim imaging rooms</span></label>
        <label className="radio-row"><input type="radio" name="theme" checked={theme === 'light'} onChange={() => setTheme('light')} />Lab Light<span className="dim">For bright benches</span></label>
      </fieldset>
      <label className="switch"><input type="checkbox" checked={singleKeys} onChange={(e) => setSingleKeys(e.target.checked)} /><span>Single-key shortcuts</span></label>
      <p className="dim small">Turn this off if you use voice control, so spoken words can’t trigger shortcuts.</p>
      <div className="dialog-actions">
        <button className="btn btn-ghost btn-lg" onClick={onShortcuts}>View shortcuts</button>
        <button className="btn btn-primary btn-lg" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

function ShortcutsDialog({ onClose, singleKeys }: { onClose: () => void; singleKeys: boolean }) {
  const rows: [string, string][] = [
    ['Alt + A', 'Open the newest unacknowledged alarm'], ['Ctrl + K', 'Search chips'], ['Arrow keys', 'Move between chip cards, or step through chart readings'],
    ['Alt + F', 'Adjust flow on the open chip'], ['Alt + R', 'Run Regulate on the open chip (asks to confirm)'], ['Esc', 'Close a drawer or dialog'],
    ['?', singleKeys ? 'Show this list' : 'Show this list (turned off in Settings)'],
  ];
  return (
    <Modal labelledBy="sc-h" onClose={onClose}>
      <h2 id="sc-h" className="title" tabIndex={-1} data-autofocus>Keyboard shortcuts</h2>
      <table className="data"><tbody>{rows.map(([k, v]) => <tr key={k}><td><kbd className="kbd">{k}</kbd></td><td>{v}</td></tr>)}</tbody></table>
      <div className="dialog-actions"><button className="btn btn-primary btn-lg" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

function ToastView({ toast, onClose }: { toast: Toast | null; onClose: () => void }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!toast?.undo) return;
    const end = toast.id + toast.ms;
    setLeft(Math.ceil((end - Date.now()) / 1000));
    const i = window.setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    return () => window.clearInterval(i);
  }, [toast]);
  const reduced = useMemo(prefersReducedMotion, []);
  return (
    <div className="toast-region" role="status">
      {toast && (
        <div className="toast" key={toast.id}>
          <span>{toast.msg}</span>
          {toast.undo && <button className="btn btn-ghost" onClick={() => { toast.undo!(); }}>Undo{reduced ? ` (${left} s)` : ''}</button>}
          <button className="icon-btn" aria-label="Dismiss" onClick={onClose}><IconX size={16} /></button>
          {toast.undo && !reduced && <span className="toast-bar" style={{ animationDuration: `${toast.ms}ms` }} />}
        </div>
      )}
    </div>
  );
}
