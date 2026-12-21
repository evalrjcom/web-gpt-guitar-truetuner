# TrueTuner Studio — v1.1.1 source audit

Scope: all browser modules, DSP math, audio capture and teardown, worker messaging, microphone/file/reference paths, UI state, FFT rendering, tests and Pages build. The changes are annotated inline with AUDIT comments or function-level descriptions. Only synthetic signals and software checks establish the numerical results below; physical instrument/mic and heterogeneous browser testing remain separate.

## Corrected findings

| Priority | Finding | Correction / location |
|---|---|---|
| High | Asynchronous stop completed after a replacement input started, allowing stale UI or context transitions. | Synchronous teardown and source generation in `app.js`; all asynchronous opening stages check ownership. |
| High | A late worker reply could update a new mode, source or paused file; an exception could leave capture busy indefinitely. | `lifecycle.js` frame tokens with sequence, source and epoch, stale-reply rejection, worker timeout/error recovery, acknowledgment in `worker.js`. |
| High | Fixed 8192 samples shortened bass analysis at high sample rates (E1 could disappear at 192 kHz). | `capture.js` adaptive 8192/16384/32768 frames and quarter-frame hop in worklet; fallback analyser and reference processing use the same sizing. |
| High | Weak fundamental plus dominant second harmonic could report the octave above the actual pitch. | `dsp.js` conservative integer-multiple lag check; pure-sine regression prevents blind octave-down correction. Ambiguous missing-fundamental mixtures remain difficult. |
| High | Phase refinement with fewer than four cycles in its Hann window could bias 35 Hz estimates despite a strong period match. | Fall back to the reliable lag estimate for that condition. |
| Medium | Long pitch window attenuated vocal modulation, and wall-clock receive times distorted vibrato. | Mode-specific shorter estimate and audio capture timestamps; reject insufficient, discontinuous or nonfinite samples. |
| Medium | Paused, ended, seeking or failed file could leave prior live meters/pitch visible. | Clear present-tense readouts and invalidate pending frames; preserve explicit spectrum freeze, reference and completed vocal stats on pause. |
| Medium | Tone startup/stop could race; ended oscillators retained idle contexts. | Request cancellation, separate standalone tone context, disconnect and close when finished. |
| Medium | Stale pitch/attack displays and wrong manual-target note label; unlocked tracking showed false precision before ready. | Reset upon pitch loss; detected note from actual frequency, hide unready numerical error/needle, segment pitch trail across gaps. |
| Medium | Log-spectrum intervals included neighboring FFT bins; relative normalization turned silence into an apparent full-level line. | Proper bin selection, native Nyquist bounds, silence suppression and input guards. |
| Medium | Reference decoder allocated entire arbitrarily long compressed inputs and could occupy a playback context. | Metadata preflight, 60 MB/5-minute limit, offline decode when supported, channel limit and generation cancellation. |
| Medium | Frequency band comparisons could treat unavailable Nyquist bands as real zero energy. | Identify unavailable bands, suppress reference deltas where bandwidth differs, guard silent/invalid power. |
| Low | Meter color scaled with bar height, misleading quiet signals; waterfall repainted unnecessarily when idle. | Fixed absolute dB gradient clipped to actual level; cache waterfall palette and skip unchanged rendering. |
| Low | Invalid saved combinations and malformed numerical input could affect targeting or analysis. | Clamp/sanitize settings, FFT and pitch inputs; reject duplicate/nonfinite vibrato capture timestamps. |
| Defense-in-depth | No explicit browser content policy. | Restrict scripts, workers, network destinations and media to the site/local blob; no external dependencies or audio uploads. |

## Verification

- `npm test`: 15/15 groups pass. The original 135 ideal harmonic fixtures still run; worst error ~0.105 cents on that grid, not a certified accuracy claim.
- New fixture grid: 35, 41.2 and 82.4 Hz at 44.1, 48, 88.2, 96, 176.4 and 192 kHz; all under 0.6 cents on the synthetic grid.
- Strong second harmonic test, pure-sine no-false-octave regression, 5 Hz synthetic modulated vocal test; initial synthetic ±28-cent modulation estimates improved from ~17 to ~25 cents (still window/resampling dependent).
- FFT amplitude/RMS/crest, Nyquist bounds, silence, DC/clip flag, invalid input and short-frame waveform checks.
- Source generation gate rejects cancelled, duplicate and stale tokens; all JS modules parse and literal DOM IDs and imports resolve.
- Pages workflow includes this document and runs tests before deployment.

## Concise changelog

- Fixed lifecycle races and stale data; recovered from worker errors.
- Improved high-rate/low-frequency pitch and dominant harmonic handling.
- Improved vocal modulation tracking and temporal validation.
- Corrected FFT display, reference compatibility and meter presentation.
- Bounded reference file decoding and reduced idle render cost.
- Added 8 regression groups, versioned audit notes and restrictive content policy.

## Prioritized improvements (not yet implemented)

1. **P0 — Physical validation:** calibrated generator or audio-interface loopback at known ±0.1/0.5/1-cent offsets; validate tuning, drift, mechanical pluck attack and iOS/Android input permissions. Publish absolute and percentile error.
2. **P1 — Browser integration CI:** Playwright on Chromium + Firefox + WebKit with synthetic WAV/permission fixtures, rapidly switch inputs, file pause/seek/resume, failed decoder, reference clear and UI layouts at 320–1920 px.
3. **P1 — DSP profiling:** benchmark real mobile CPU load, use precomputed FFT tables and transfer/recycle frame buffers where worthwhile. Avoid costly phase refinement in sound-engineering mode when harmonics disabled.
4. **P1 — Reference efficiency:** decode only a bounded prefix via streaming demux/WebCodecs or a proven container library; current decode still allocates all accepted PCM, metadata preflight is not a security boundary.
5. **P2 — Calibration:** add calibrated frequency reference wizard, estimate sample clock offset with multiple stable tones; user-saved device profiles.

## Innovation roadmap (proposed)

- Instrument-specific bridge/12th-fret intonation assistant and repeated-pluck consistency measurement.
- Adaptive sweetener fitting from user-recorded fretted notes, with constrained offsets and explicit comparison of equal vs custom temperament.
- Vocal note-by-note reference alignment using dynamic time warping, melody error heatmap and independent timing/pitch scores; avoid singer identity claims.
- Stereo signal analyzer (L/R, mid/side, correlation, true peak and standards-based loudness), reference-matched band suggestions, session CSV/JSON report.
- Harmonic inharmonicity estimation, per-note confidence intervals, calibration history and offline/PWA operation.

## Limitations

Monophonic pitch only; dense chords/mixes and weak fundamentals can still be ambiguous. Guitar attack/sustain classification is approximate and includes frame latency. Spectrum uses mono peak-amplitude bins and relative band energy, not LUFS, true peak, SPL or calibrated analog measurements. Vocal accuracy is relative to selected note/scale, not singing quality. Browser decoders and microphones differ. No claim of hardware-level certified precision. Real-device and reference-recording validation is outstanding.

## v1.2.0 implementation follow-up
- Added vocal digital cents, needle and strobe; silence/source changes clear current indication.
- Added repeated capture, constrained sweetener fit, partial stiffness estimate, stable-frame median deviation, calibration and local device profiles.
- Added reference pitch DTW and signed error heatmap, separate timing/pitch measures, stereo and mastering estimates, EQ audition guidance and session exports.
- Added cached FFT tables, conditional pitch bypass, bounded PCM/float WAV prefix reads, versioned offline app shell and Playwright Chromium/Firefox/WebKit workflow.
- New pure-math tests cover calibration, stability, fitting, alignment, stereo, interpolated peak, K-weighted level scaling, WAV prefix and partials. 22 test groups pass locally.
- Remaining limitations: hardware/mobile validation and profiling require real devices; compressed audio still uses bounded full decoding; meter implementation is approximate rather than certified; no statistical confidence interval calibration is claimed (frame MAD is a robustness indicator). Browser workflow results are tracked separately in Actions.
- v1.2.1 follow-up: preserve a recorded vocal phrase when the user stops input; start a new take on the next source, and clear the take explicitly via Reset session/Clear take. Include repeat-pluck pitch spread in intonation feedback.
- v1.2.2: Firefox integration test exposed a file-player startup stall if Web Audio resume awaits a trusted gesture. File controls now appear without waiting on resume, and direct player interaction retries it. Smoke tests open the file chooser through a user gesture.

## v1.2.3 — deep audit (2026-12-18)

### Findings and corrective changes

| Severity | Finding | Correction |
|---|---|---|
| High | Firefox integration run 50433291776 failed waiting for A4 after playback started, despite v1.2.2 startup changes. | PCM WAV/float files now use bounded random-access native-rate sample reads aligned to the media playhead; explicit Play / analyze button and guarded native playback. Compressed formats retain Web Audio with an analyser fallback if worklet frames stall. |
| High | Mono mix could cancel stereo overload and conceal clipping; RMS and crest then misrepresented signal health. | Worst-channel sample peak/RMS and any-channel clipping; mono spectrum/waveform remain explicitly distinct. |
| High | Median absolute deviation could accept a gross calibration outlier or mixed note; calibration could accidentally measure synthetic/file input. | Require contiguous stable frames, bounded deviations, consistent multi-frequency readings on selected microphone, and device-matched saved profiles. Clock correction applies to microphone only. |
| High | Malformed/truncated WAV chunk could be silently clipped to file length; float overs discarded. | Validate RIFF/chunk bounds, channel/frame dimensions, sample rate, requested range; preserve finite float overs (guard ±16 FS) and read no more than requested. |
| Medium | Late worklet frames after seek/pause could enter the new capture; display could retain a false live reading when capture stalls. | Worklet reset epoch, worker generation, async WAV ownership and stale-frame watchdog; suspend/resume affordance. |
| Medium | Vocal takes could contain old points after seek or more than 30 seconds during silence, or DTW could accept non-monotonic timestamps. | Clear the take on seek, trim every vocal frame, validate finite and strictly increasing alignment inputs. |
| Medium | Invalid data could poison peak and loudness accumulators; prototype-key tuning and malformed calibration profile paths could throw. | Guard sample, sample rate, channel lengths and persisted values; safe own-property preset lookup. |
| Medium | Pluck history could retain stale attack across capture gaps; extreme strobe drift could visually alias/reverse. | Reset pluck tracking on discontinuities, bound visual drift, honor reduced-motion preference for guitar as well as voice. |
| Low | Reference metadata check unnecessarily depended on browser codec for ordinary PCM. | Parse supported WAV first; preserve bounded compressed decode fallback. |
| Low | Session export lacked source and mode context. | Include source and mode in CSV/JSON; validate service worker assets and version. |

### Verification
- 27/27 Node test groups passed, including all earlier DSP tests and five new regression groups.
- 135 ideal harmonic fixtures: maximum measured error approximately 0.105 cents on the existing synthetic grid.
- Previous v1.2.2 Chromium and WebKit smoke passed; Firefox file detection failed. New matrix tests exercise explicit playback, original sample reads, stereo, pause/seek, and responsive layouts. Results tracked in GitHub Actions; do not infer a pass from the unit suite.
- Physical tuner/microphone accuracy, mobile hardware, compressed codec coverage and standards-compliant loudness remain unverified.

### Concise changelog
- Fixed WAV playback portability and malformed containers, including float overs.
- Corrected stereo overload and calibration logic; guarded invalid data.
- Hardened capture epochs, pause/seek and strobe motion.
- Added regression tests and documented limitations.

### Next improvement priorities
- P0: calibrated electrical loopback against the hardware reference, per input/sample-rate profile, with median/95th percentile error and uncertainty.
- P1: continuous low-latency PCM accumulation in the worklet; decouple display update rate from analysis to avoid gaps in integrated loudness. Implement standard oversampling FIR and validated BS.1770 K-weighting against conformance vectors.
- P1: device fingerprint and automatic profile selection, explicit channel selection and stereo reference analysis (currently mono spectral comparison); add fake-input mic permission and compressed codec fixtures.
- P1: worker-based reference decode/feature extraction, compressed streaming decoder where supported, buffer pool and mobile CPU/memory benchmarks.
- P2: polyphonic string identification/chord intonation; note segmentation with vibrato-aware onset, pitch center and breath/timing reports; persistent user consent-based session library; measured A/B reference EQ audition with bypass, loudness matching and non-destructive export.
- v1.2.4 follow-up: latest Firefox headless test reported media-element decode/playback error even for valid PCM WAV. Keep successfully parsed WAV available for explicitly labeled silent playback-position analysis, with pause and seek; do not claim audible playback. Browser smoke tests use the app controls for both native and silent modes.

## v1.2.5 — implemented improvement audit
- Replaced the period-search hot loop with a local f64 WebAssembly kernel, retaining equivalent JavaScript fallback; startup/CSP failure is nonfatal. Reused bounded scratch arrays and Hann windows.
- Continuous worklet loudness/peak accumulation with meter epochs prevents analysis backpressure and stale reset frames from corrupting meter coverage. WAV random-access and legacy capture remain frame-based.
- Adaptive recent-window pitch search falls back to the longer frame when confidence or note continuity is insufficient.
- Independent L/R FFT and averaged channel band energy prevent destructive interference from hiding stereo spectral energy. Pitch analysis remains monophonic.
- Clock corrections are selected only by exact device and context sample rate. Older device-only profiles require recalibration; unmatched devices reset correction rather than inheriting a wrong clock factor.
- Reference spectral DSP runs in a cancellable worker, reading only requested PCM windows; compressed input retains bounded full browser decode. A streaming compressed decoder, hardware calibration and conformance vectors are still outstanding.
- Local automated suite: 35/35 test groups passed. Existing ideal harmonic fixtures retain maximum error 0.1047 cents; this is not a hardware accuracy claim. New regression tests cover WASM/JS parity, scratch aliasing, adaptive tracking, continuous sample coverage, stereo cancellation, and profile matching.
