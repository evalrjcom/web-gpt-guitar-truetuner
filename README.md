# TrueTuner
An original, dependency-free, client-side guitar and bass tuner designed for GitHub Pages.

## Run
Open the GitHub Pages site over HTTPS; grant microphone permission. Local development: `npm start` and visit http://localhost:8080. Use a direct audio interface for the cleanest signal. Play one string at a time. Simulated pluck mode exercises the same DSP without microphone access.

## Engineering
- AudioWorklet capture (8192 samples, 2048-sample hop), muted output to avoid feedback, worker-based analysis. AnalyserNode fallback.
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
