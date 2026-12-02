# BioLab Insights

A clickable React + TypeScript prototype of a telemetry dashboard for Organ-Chip cultures: a fleet view of 24 chips across two culture modules, a deep-dive triage screen with threshold-banded charts and a guarded flow-rate adjuster, a three-step export wizard, and a phone layout for off-hours alerts.

This is a portfolio concept by Rutuj Bhise. It is not affiliated with or endorsed by Emulate, Inc. All data is simulated, and thresholds are illustrative.

**Live demo:** https://rutujbhise.github.io/biolab-insights/ · **Case study (PDF):** https://rutujbhise.github.io/biolab-insights/case-study.pdf

## What to try

- Open the A-07 alarm from the banner (or press **Alt + A**), run **Regulate**, and watch the alarm clear.
- **Adjust flow** on any chip: the stepper is bounded, warns outside the protocol range, and requires a reason and a review step. Undo is in the toast and the log.
- **Demo controls** (bottom left): simulate a bubble on a healthy chip, switch between Lab Dark and Lab Light, or preview the 390 px phone layout.
- Keyboard only: Tab into a card grid, then use the arrow keys; focus the charts and use ← and → to step through readings. Press **?** for all shortcuts.

## Accessibility decisions built in

- Every status uses color, icon shape and a text label; charts add hatch patterns and marker shapes.
- Text tokens meet 4.5:1 and control edges 3:1 in both themes.
- Targets are at least 44 px, primary actions 48 px, and the flow stepper 56 px for gloved use. There are no drag-only controls.
- New alarms are announced once through an assertive live region; live numbers are not announced.
- Single-key shortcuts work only on focus or can be turned off in Settings (WCAG 2.1.4).
- Reduced-motion preferences remove all animation.

## Structure

| File | Purpose |
| --- | --- |
| `src/sim.ts` | Simulation model, status rules and actions |
| `src/TelemetryCard.tsx` | Fleet card with sparkline and status states |
| `src/Charts.tsx` | SVG chart with threshold bands that follow the setpoint |
| `src/ChipView.tsx` | Deep-dive: alert context, chart stack, intervention log |
| `src/FlowDrawer.tsx` | Bounded flow adjuster with review step |
| `src/ExportWizard.tsx` | Three-step export modal |
| `src/App.tsx` | Shell, routing, dialogs, shortcuts, live regions |
| `src/styles.css` | Design tokens for both themes and all component styles |

## Run it

```bash
npm install
npm run build       # writes dist/index.html, a single self-contained file
npm run typecheck   # strict TypeScript check
```

Open `dist/index.html` in a browser. No server is needed.

## Hosting

`docs/` holds a prebuilt copy for GitHub Pages (Settings → Pages → Deploy from branch → `main`, folder `/docs`). After changing the source, run `npm run build` and copy `dist/index.html` to `docs/index.html`.
