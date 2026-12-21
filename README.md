# TrueTuner
An original, dependency-free, client-side guitar and bass tuner designed for GitHub Pages.

## Run
Open the GitHub Pages site over HTTPS; grant microphone permission. Local development: `npm start` and visit http://localhost:8080. Use a direct audio interface for the cleanest signal. Play one string at a time. Simulated pluck mode exercises the same DSP without microphone access.

## Engineering
- AudioWorklet capture (adaptive 8192–32768 samples; quarter-frame hop), muted output to avoid feedback, worker-based analysis. AnalyserNode fallback.
- YIN-style cumulative normalized difference period estimate; parabolic lag interpolation; harmonic phase-advance refinement on overlapping Hann-windowed blocks. Fundamental preferred over potentially inharmonic partials.
- Virtual four-band strobe integrates calculated frequency error against the reference; switching off magnification gives unscaled beat drift. This is a digital, calculated display, not an optical/mechanical strobe.
- Attack (first 200 ms of accepted frames), settling (200–320 ms), sustain (after 320 ms), median estimates, amplitude-based re-pluck detection. These are approximate windows and include analysis latency.
- Adjustable per-string fixed offsets, reference A, capo, tuning, manual/chromatic/automatic target, clock correction in ppm, in-tune threshold, tone generator, pitch history and persistent local settings.
- Audio never leaves the browser. Reference tone may be picked up by an active microphone.
- Original illustrative sweeteners (in low-to-high string order) are not Peterson presets or calibrated models. They are available for six-string configurations; bass and seven-string default to equal temperament, with manual offsets available.

## Validation
`npm test` tests synthetic harmonic signals at 44.1, 48 and 96 kHz, cent offsets, silence/noise rejection, target math and attack/sustain state. In the test grid the worst error was approximately 0.105 cents. This is not a certified ±0.1-cent accuracy specification. Physical testing with calibrated signal generators, audio-interface clock, string harmonics, noise, mobile permissions and varied plucking dynamics is still necessary. The tuner is monophonic.

## Research
- de Cheveigné & Kawahara, YIN (2002): https://pubmed.ncbi.nlm.nih.gov/12002874/
- Järveläinen & Välimäki, Audibility of Initial Pitch Glides in String Instrument Sounds: https://aaltodoc.aalto.fi/bitstreams/2bba5668-0896-4f8e-8185-76b21414948e/download
- Peterson strobe operation and sweetening concept: https://www.petersontuners.com/support/stroboRack and https://www.petersontuners.com/support/stroboSoft
- MDN AudioWorklet: https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet
- MDN microphone access: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia

## Pages
Enable Pages in the repository settings using GitHub Actions as the source, then run the Deploy workflow. Alternatively choose deployment from the main branch, root folder. No backend or third-party scripts are needed.

## Studio edition v1.1.0
- Three workspaces: Guitar Tuner, Vocal Studio, Sound Engineering. Select **Enable microphone**, **Open audio**, or **Try demo**; demo is synthetic and requires no permission.
- Real-time adaptive 8192–32768-point single-sided Hann FFT in the DSP worker, logarithmic spectrum, frequency range selection, peak hold, freeze, harmonic markers, live waveform, rolling spectrogram, dominant frequency and spectral centroid.
- Sample peak and RMS in dBFS, crest factor, peak hold and clipping indicator. These are mono digital sample measurements, not true peak, LUFS, SPL, calibrated loudness, or a substitute for a professional stereo mastering meter.
- Vocal mode: chromatic/major/minor scale or explicit fixed-note target, live pitch contour, observed range, mean absolute cent error, voiced-frame accuracy within the chosen tolerance, approximate vibrato rate and depth. No judgment of artistic vocal quality; mixed tracks may not provide reliable fundamental estimates.
- Local audio file playback/analysis and a separate reference upload. Comparison computes average energy from up to 90 sampled FFT windows in the first 30 seconds, ignoring near-silent frames, then displays spectral curve, relative frequency-band power, live versus reference percentage-point difference, reference RMS, and approximate monophonic reference pitch range. Relative-level view normalizes each spectrum to its own maximum bin. No celebrity datasets, identity inference, or melody/time alignment.
- Audio stays in the browser. The app supports only formats the browser can decode. Use isolated vocal tracks for meaningful pitch comparisons; reference profile is a sampled summary rather than a complete integrated measurement.

### Additional research
- MDN AnalyserNode frequency bin relationships: https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/frequencyBinCount
- UCSD, Physics of Music — The Voice: https://msp.ucsd.edu/syllabi/170.13f/course-notes/node5.html

## Audited release v1.1.1
See [AUDIT.md](AUDIT.md) for findings, inline change locations, test results and outstanding improvements. The capture size scales with the context rate; low strings are not forced into a short high-rate frame. Vocal mode estimates a shorter recent window and uses capture timestamps for vibrato. Reference files are limited to 60 MB, five minutes and up to eight decoded channels; the first 30 seconds are sampled. A mono downmix may cancel anti-phase stereo content. The digital readout does not replace calibrated test hardware.

## v1.2.0 — studio precision upgrade
- Vocal studio: signed cents (0.1-cent display), ±50-cent needle and three-band virtual strobe, with optional 12× magnification. The display drift follows measured frequency error with visual speed limiting to avoid motion aliasing; reduced-motion preferences disable motion.
- Intonation: measure open and 12th-fret notes repeatedly, compare octave error and fit a conservative per-string compromise (±5 cents). Only measured strings change. This is an original heuristic, not a commercial sweetener or substitute for saddle adjustment.
- Clock: compare at least three stable readings at two different independently generated frequencies; reject inconsistent or out-of-range corrections and save named profiles locally.
- Reference matching: bounded dynamic time warping on voiced pitch points; separately report cent deviation and phrase-relative time displacement, with a signed heatmap. Compare the same isolated melody; no singer identification or quality judgment.
- Mastering: stereo L/R and M/S RMS, phase correlation, K-weighted momentary/short-term/integrated estimated LUFS, 4× cubic interpolated peak estimate, band-balance suggestions, and DSP timing. These estimates are **not** certified ITU-R BS.1770/EBU R128 meters. The loudness accumulator resets after discontinuities and measures received frames only; a mono fallback is supported.
- PCM and float WAV references use bounded prefix reading; compressed formats retain metadata/size limits and browser full-file decode. FFT trigonometric tables are cached; engineering mode skips pitch analysis when harmonics are off.
- Session CSV/JSON export excludes raw audio; numbered local readings are bounded. Installable/offline PWA caches only the app shell after an online visit. When updating, close all app tabs then reopen to activate the next offline version.

### Physical validation checklist
1. Use an independently calibrated signal generator or interface loopback, disable automatic gain and use fixed input settings.
2. Test 82.4, 110, 220, 440 and 880 Hz at ±0.1, ±0.5, ±1 and ±5 cents; capture at least five stable readings per condition. Log signed error, absolute error, median and 95th percentile.
3. Test 44.1/48/96 kHz and repeat with guitar attacks, light/heavy plucks and sustained vowels. Compare with an independently calibrated hardware tuner, not the app's own tone generator.
4. Check microphone permission/revocation and offline playback on physical iOS/Android devices. Compare loudness and peak with a certified meter using EBU test material. Document failures and device/sample-rate metadata.
5. Automated tests are not a substitute for these physical tests.

### Research/technical references
- ITU-R BS.1770 (loudness and true peak): https://www.itu.int/rec/R-REC-BS.1770/
- EBU R128 (loudness normalisation): https://tech.ebu.ch/publications/r128
- Web Audio API: https://www.w3.org/TR/webaudio/

## v1.2.3 — audit release
Open an audio file and click **Play / analyze**. Supported PCM/float WAV files use native sample-rate random-access analysis without a browser audio graph; compressed audio still uses Web Audio. File playback does not apply microphone clock calibration. Signal meter peak/RMS is worst-channel for stereo, while charts remain mono. Calibration is deliberately restricted to microphone readings, and device-specific profiles should be independently verified. Guitar and vocal strobe animation is visually speed-limited to reduce aliasing. See AUDIT.md for the findings and validation checklist.

## v1.2.5 — practical performance and measurement improvements
- WebAssembly f64 period-search kernel with JavaScript fallback and reusable FFT/YIN scratch memory. Recent-window analysis is adaptive for voice and high guitar notes.
- AudioWorklet accumulates metering continuously across render quanta, independently of the pitch worker. Meter coverage identifies continuous capture vs frame-based playback/fallback.
- Independent L/R spectrum curves and channel-energy band balance preserve anti-phase stereo information. Turn off independent spectra to reduce CPU; direct reference band deltas are then suppressed for stereo mono mixes.
- Exact input-device and AudioContext sample-rate clock profile matching; unmatched input resets correction to 0 ppm. Recalibrate legacy profiles lacking sample-rate metadata.
- Background reference DSP with bounded random-access PCM WAV reads; compressed references still require bounded browser decoding before the first 30 seconds are transferred for analysis.
- Physical loopback accuracy and certified loudness/true peak compliance remain unverified. Browser clocks and microphone processing limit real-world precision; interpolated peak is an estimate.
