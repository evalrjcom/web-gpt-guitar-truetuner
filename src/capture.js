// Keep the analysis window near 170 ms on high-rate interfaces rather than
// silently shrinking the number of low-string periods at 96/192 kHz.
// AnalyserNode's maximum FFT size is 32768.
export function frameSizeForRate(sr){
 if(!Number.isFinite(sr)||sr<=0)return 8192;
 return sr<=48000?8192:sr<=96000?16384:32768;
}
