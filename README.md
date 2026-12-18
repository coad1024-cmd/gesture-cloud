# Gesture Cloud

A local-first WebGL2 interactive point cloud steered by **MediaPipe hand landmarks**, **model-free Classic Computer Vision**, **eye gaze tracking**, **offline Vosk voice commands**, and **mouse / touch**.

Every script, WebAssembly binary, and ML model is self-hosted in `public/` and locked down with a strict `Content-Security-Policy` (`connect-src 'self'`, zero third-party requests, zero inline scripts/styles).

## Requirements

- **Node.js** `>= 20`
- **Python 3** with `playwright` + Chromium (`/usr/bin/chromium-browser`) for browser E2E verification

## Running Locally

```bash
npm start
```

Then open [http://127.0.0.1:4173/](http://127.0.0.1:4173/) (or [http://127.0.0.1:4173/?input=mouse](http://127.0.0.1:4173/?input=mouse) to start directly in mouse mode without prompting for camera access).

## Running Tests

```bash
# Modular unit test suite (Node test runner)
npm test

# End-to-end Playwright browser tests (WebGL2, MediaPipe worker, Classic CV, Gaze, Voice, UI)
npm run test:e2e
```

## Keyboard Shortcuts

- `H` — Collapse / expand controls panel
- `G` — Hide / show gesture guide tray
- `V` — Toggle camera preview overlay
- `M` — Toggle Classic CV hand mask overlay
- `S` — Cycle / toggle point-cloud hand shape mode
- `E` — Toggle eye tracking
- `K` — Run 9-point eye calibration
- `T` — Toggle offline voice commands (`enhance`, `zoom in`, `zoom out`, `back`, `reset`, `select`, `also`, `clear`, `undo`, `calibrate`)
- `Z` — Reset zoom & pan
- `U` — Undo last selection / view command
- `Esc` — Cancel calibration / drop eye grab / clear selection
- `R` — Generate new cluster cloud
- `B` / `C` / `1` / `2` / `0` — Classic CV background, hand colour, fist pose, open pose, clear poses

## Architecture & Reverse-Engineering Notes

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the REA reverse-engineering provenance, module diagram, and complete bug-fix ledger.
