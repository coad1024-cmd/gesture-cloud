# Gesture Cloud — Reverse-Engineered Architecture & Bug-Fix Ledger

This workspace recreates and hardens **Gesture Cloud** (originally observed at `https://gesture.jeffemmett.com/`), rebuilt as a modular, strict-CSP, local-first WebGL2 + computer vision web application.

## 1. Reverse-Engineering Provenance (REA)

Static analysis was executed against the extracted upstream client bundle (`app.js`, 2,866 lines) and worker (`hand-worker.js`, 87 lines) using **REA (Reverse Engineer Anything)** v6.8.0:

- **REA Command**:
  `NODE_OPTIONS="--max-old-space-size=4096" rea analyze-javascript-application upstream_analysis --detail summary --evidence_output upstream_analysis/evidence.json`
- **Artifact Digest (`upstream_analysis`)**: `sha256:ae2d977b2ad97e25c9c13caa36a5a74313bad48cfefc5f9740a81e91c9e3`
- **Evidence ID**: `ev_11d148ad1d0d4da3125a31c13caa36a5a74313bad48cfefc5f9740a81e91c9e3`

## 2. System Architecture

```mermaid
flowchart TD
    UI["public/index.html + styles.css + src/ui.js"] --> Main["src/main.js (Loop & Source Lifecycle)"]
    Main --> VisionClassic["src/vision-classic.js (CbCr + Chamfer + Convex Hull)"]
    Main --> HandWorker["hand-worker.js (MediaPipe GestureRecognizer Worker)"]
    Main --> FaceLandmarker["FaceLandmarker + src/gaze.js (Ridge Regression + I-DT)"]
    Main --> Voice["src/voice.js (Vosk Worker + Fixation Referent)"]
    HandWorker --> Pose["src/pose.js (3D Landmarks -> 7 Poses + Threshold Fitting)"]
    Pose --> Gestures["src/gestures.js (OneEuro + Multi-Hand State Machine)"]
    VisionClassic --> Gestures
    Gestures --> Cloud["src/cloud.js (Physics + Shapes + WebGL2 / 2D Renderer)"]
    FaceLandmarker --> Cloud
    Voice --> Cloud
```

### Module Layout
- `server.mjs` — Zero-dependency HTTP static server enforcing strict `Content-Security-Policy` headers (blocking outbound origins via `connect-src 'self'`, restricting `'unsafe-eval'` strictly to `vosk-worker.js`, and serving zero inline script/style execution on the main page).
- `public/src/math.js` — Deterministic PRNG (`mulberry32`, `gauss`), `OneEuro` adaptive filter with non-finite guards, and WebGL renderer capability check (`isSoftwareWebGL`).
- `public/src/vision-classic.js` — Model-free classical computer vision pipeline (background capture/adaptation, CbCr skin histogram, 3×3 majority denoising, flood-fill blob selection, 3–4 chamfer palm center, convex hull solidity, and finger ring crossings).
- `public/src/pose.js` — MediaPipe 3D world-landmark feature extraction (`fingerExt`, `mpFeatures`), pose classification (`open`, `flat`, `relaxed`, `fist`, `point`, `pinch`, `bunched`), confusion matrices, and coordinate-descent threshold fitting.
- `public/src/gaze.js` — 9-point ridge-regression gaze model with calibration validation (`isValidGazeModel`), low-FPS adaptive calibration (`stepCalibration`), I-DT fixation detection, and sparse-safe density cluster detection (`clusterAt`).
- `public/src/parsers.js` — RFC-4180 quote-aware CSV/TSV/semicolon parser, image point-cloud sampler (closing bitmaps cleanly), and deterministic cluster generator.
- `public/src/cloud.js` — Point cloud store, selection bitmap + incremental WebGL2 buffer updates, aspect-preserving `handFrames`, image/camera stippling, spring-damper physics (`stepPhysics`), and WebGL2 + 2D fallback renderer.
- `public/src/gestures.js` — Multi-hand controller assignment, OneEuro smoothing + latency prediction, pinch-paint/lasso/pan/two-hand zoom state machine, and eye-grab hold/drop callbacks.
- `public/src/voice.js` — Self-hosted Vosk Kaldi recognizer with audio-clock fixation history (`fixationAt` / `referentAt`) and animated view transitions.
- `public/src/ui.js` — Control panel, live stats, coaching tray with animated stick-hand glyphs, pose recorder UI, and pointer/touch/keyboard input handlers.

## 3. Defects Found & Fixed from Upstream

| # | Upstream Defect | Root Cause in Upstream | Fix Implemented |
|---|---|---|---|
| 1 | **Two-hand pinch zoom destroys just-painted selection** | `zoomStart()` unconditionally restored `G.snap` captured when Hand 1 entered `'select'`, wiping out points painted before Hand 2 joined | `zoomStart()` only reverts `G.snap` for simultaneous quick-entry pinches (`< 0.25s`, `< 15px` drag without clear/paint), preserving intentional painted selections and pushing `G.snap` to undo |
| 2 | **`Ctrl+drag` lasso broken in `Pan & zoom` mode** | `pointerdown` matched `e.button === 0 && !movesPoints()` before `(e.ctrlKey \|\| e.metaKey)` | Check `(e.ctrlKey \|\| e.metaKey)` first so lasso works in both modes |
| 3 | **Hand leaving frame erases selection, freezes lasso/eye-grab, & undo/zoom collisions** | `gestureStep()` wiped selection on 0.5s exit; `resetCtl()` cleared `c.act` before `actLeave()` could finish lassos or drop eye-grabs; `pendingClear` + `actLeave` pushed duplicate undos; selection undo clobbered current zoom | Only release `EYE.grab` on full exit; invoke `actLeave` from `resetCtl` on hand dropout/steal; deduplicate `G.snap` undo and separate `restoreView` flag so selection undo preserves zoom; sync button states without 120ms lag |
| 4 | **Eye calibration overlay traps pointer/keyboard users & leaks shortcuts** | `#eyecal` was a `<div hidden>` without a cancel button, allowed background shortcuts/Tab, and waited for `rAF` to hide | Upgraded `#eyecal` to a native modal `<dialog>` (`showModal()` / `close()`) with `autofocus` `#eyecal-cancel`, native `Esc`/`inert` background blocking, and live-region ordering |
| 5 | **`FaceLandmarker` stalls on software WebGL (SwiftShader/llvmpipe)** | `hand-worker.js` avoided software GPU, but `loadFace()` tried `'GPU'` unconditionally on the main thread | Shared `isSoftwareWebGL()` detection in `loadFace()` to select `'CPU'` directly on software renderers |
| 6 | **Classic CV `NaN` height, stale `V.frame`, & `0×0` worker error cascade** | `startEngine()` and `cameraFrame()` read `video.videoWidth` before `loadedmetadata` finished; `visionResize()` kept stale `V.frame` | `waitForVideoDimensions()` before Classic CV init, `visionResize()` bounds + `V.frame = null`, and `videoWidth > 0` check before `mpSend` |
| 7 | **`startCamera()` cancellation race & re-entrancy** | `camTok` wasn't guarded across `try`/`catch`/`finally`, or mid-flight cancel left `#src-camera` disabled | Guarded `tok === app.camTok`, prevented duplicate concurrent prompts, and reset camera button state when `setSource` cancels mid-flight |
| 8 | **Pinch classification failures & corrupt `localStorage` thresholds** | `bunched` swallowed relaxed pinches, `pinchExt = 0.25` rejected curled-index pinches, and `localStorage` thresholds lacked validation | Tightened `bunched` (`rest > 0.40`), lowered `pinchExt` to `0.10`, relaxed `stickyTh('pinch')`, and validated loaded `poseTh` against `POSE_TH_RANGE` |
| 9 | **Classic CV background absorption** | `adaptBackground()` ran during `'colour'` calibration and absorbed paused/dropped hands into `V.bg` | Restricted `adaptBackground()` to `'tracking'` phase, skipped frames with `>5%` unowned foreground, and protected masked pixels |
| 10 | **Low-FPS eye calibration deadlock & sparse cluster rejection** | Calibration dot restarted infinitely below 6 fps; `clusterAt()` hardcoded `>= 18` points per 48px box; `localStorage` didn't check `NaN` | Adaptive dwell extension up to `3.0s` (`>= 3` samples), dynamic sparse threshold in `clusterAt()`, and `isValidGazeModel()`/`ridgeFit` validation |
| 11 | **Voice `AudioContext` suspended after 40 MB fetch** | `new AudioContext()` ran after `await getUserMedia` + `await loadVosk()`, after user gesture activation expired | Construct and resume `AudioContext` synchronously on toggle before awaiting model fetch; buffer split two-word phrases across non-`[unk]` boundaries |
| 12 | **Hand shape distortion & silent no-op in Mouse mode** | `handFrames()` stretched normalized camera coordinates across viewport `W×H`; `#draw-hand` silently set `shapeMode` without camera/MediaPipe | Scale `handFrames()` by true camera aspect ratio; `#draw-hand` switches to MediaPipe and starts camera (reverting cleanly if camera fails) |
| 13 | **CSV parser & ImageBitmap memory leak** | Naive `.split(sep)` broke on quoted commas and stray inch quotes; `cloudFromImage()` leaked `ImageBitmap` | Added RFC-4180 `parseDelimited()` (opening quotes only at field start), strict valid-row checks, and `try/finally { bmp.close(); }` |
| 14 | **Pointer/Touch spikes, stuck `Shift`, `oklch` tint, HTTP 500 on bad URI, & `/favicon.ico` 404** | Missing `setPointerCapture`, `blur` kept `mouse.shift`, entry spiked `ctl.vx`, `visionDt` capped at `0.1s`, `oklch` tinted neutral chips pink, `decodeURIComponent` threw 500, no favicon | Added pointer capture (mouse & touch), `blur` reset of `mouse.shift`, zeroed entry velocity, unclamped `visionDt`, `in oklab`, `400` bad-URI handling + stream cleanup, `<section id="guide">`, and `favicon.svg` |
