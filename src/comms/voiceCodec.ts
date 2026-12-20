import type { VoiceEffectId } from '../types/game';

export const VOICE_EFFECTS: Array<{ id: VoiceEffectId; label: string; desc: string }> = [
  { id: 'radio', label: 'Bộ đàm F1', desc: 'Lọc dải tần pit-wall + tiếng tít radio' },
  { id: 'robot', label: 'Robot Cyber', desc: 'Biến điệu vòng 68Hz + vang kim loại' },
  { id: 'deep', label: 'Giọng Trầm', desc: 'Hạ tông trầm mạnh mẽ' },
  { id: 'high', label: 'Giọng Cao', desc: 'Tăng cao độ vui nhộn' },
  { id: 'clean', label: 'Giọng Gốc', desc: 'Khử ồn nhẹ, giữ nguyên tông' },
];

export const VOICE_SAMPLE_RATE = 8000;

// Standard G.711 µ-law compression for ultra-compact Bluetooth audio packets (~8 KB/s)
const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function linearToMuLawSample(sample: number): number {
  let s = Math.max(-1, Math.min(1, sample)) * 32767;
  const sign = (s >> 8) & 0x80;
  if (sign !== 0) s = -s;
  if (s > MULAW_CLIP) s = MULAW_CLIP;
  s += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (s & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find segment
  }
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  const ulaw = ~(sign | (exponent << 4) | mantissa);
  return ulaw & 0xff;
}

function muLawToLinearSample(ulawByte: number): number {
  const ulaw = (~ulawByte) & 0xff;
  const sign = ulaw & 0x80;
  const exponent = (ulaw >> 4) & 0x07;
  const mantissa = ulaw & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  const pcm = sign !== 0 ? -sample : sample;
  return pcm / 32768;
}

export function encodeMuLaw(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = linearToMuLawSample(samples[i]);
  }
  return out;
}

export function decodeMuLaw(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = muLawToLinearSample(bytes[i]);
  }
  return out;
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i * ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = srcIdx - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

function makeDistortionCurve(amount = 35): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const deg = Math.PI / 180;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export async function applyVoiceModulation(
  rawPcm: Float32Array,
  inputRate: number,
  effect: VoiceEffectId
): Promise<Float32Array> {
  // Pitch-shift via time-domain resampling while keeping duration natural
  let processedInput = rawPcm;
  let playbackRate = 1.0;

  if (effect === 'deep') {
    playbackRate = 0.74;
  } else if (effect === 'high') {
    playbackRate = 1.36;
  }

  // Normalize input peak gently before DSP
  let maxAbs = 0.01;
  for (let i = 0; i < processedInput.length; i++) {
    const a = Math.abs(processedInput[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const normGain = Math.min(4.0, 0.85 / maxAbs);
  const normalized = new Float32Array(processedInput.length);
  for (let i = 0; i < processedInput.length; i++) {
    normalized[i] = processedInput[i] * normGain;
  }

  // Apply Ring Modulation / Metallic Comb directly in DSP sample pass for Robot
  if (effect === 'robot') {
    const combDelay = Math.max(1, Math.floor(inputRate * 0.011));
    const robotOut = new Float32Array(normalized.length);
    for (let i = 0; i < normalized.length; i++) {
      const mod = Math.sin((2 * Math.PI * 68 * i) / inputRate);
      const delayed = i >= combDelay ? robotOut[i - combDelay] * 0.45 : 0;
      robotOut[i] = Math.max(-1, Math.min(1, normalized[i] * (0.45 + 0.65 * mod) + delayed));
    }
    processedInput = robotOut;
  } else {
    processedInput = normalized;
  }

  // Run OfflineAudioContext filter chain -> resample cleanly to 8000 Hz
  const targetDuration = Math.min(4.5, Math.max(0.25, (processedInput.length / inputRate) / playbackRate));
  const targetFrames = Math.ceil(targetDuration * VOICE_SAMPLE_RATE);
  const offline = new OfflineAudioContext(1, targetFrames, VOICE_SAMPLE_RATE);

  const srcBuffer = offline.createBuffer(1, processedInput.length, inputRate);
  srcBuffer.getChannelData(0).set(processedInput);

  const source = offline.createBufferSource();
  source.buffer = srcBuffer;
  source.playbackRate.value = playbackRate;

  let tail: AudioNode = source;

  const hp = offline.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = effect === 'radio' ? 380 : 95;
  tail.connect(hp);
  tail = hp;

  if (effect === 'radio') {
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2550;
    tail.connect(lp);

    const shaper = offline.createWaveShaper();
    shaper.curve = makeDistortionCurve(28);
    lp.connect(shaper);
    tail = shaper;
  } else if (effect === 'deep') {
    const lowShelf = offline.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 280;
    lowShelf.gain.value = 7;
    tail.connect(lowShelf);
    tail = lowShelf;
  } else if (effect === 'high') {
    const highShelf = offline.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 1200;
    highShelf.gain.value = 5;
    tail.connect(highShelf);
    tail = highShelf;
  }

  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 6;
  tail.connect(comp);
  comp.connect(offline.destination);

  source.start(0);

  // Add authentic F1 pit-radio roger-beep chirp at end of radio transmission
  if (effect === 'radio' && targetDuration > 0.28) {
    const beepOsc = offline.createOscillator();
    const beepGain = offline.createGain();
    beepOsc.type = 'sine';
    beepOsc.frequency.value = 1480;
    const tEnd = Math.max(0.05, targetDuration - 0.09);
    beepGain.gain.setValueAtTime(0.001, tEnd);
    beepGain.gain.exponentialRampToValueAtTime(0.24, tEnd + 0.015);
    beepGain.gain.exponentialRampToValueAtTime(0.001, tEnd + 0.08);
    beepOsc.connect(beepGain);
    beepGain.connect(offline.destination);
    beepOsc.start(tEnd);
    beepOsc.stop(tEnd + 0.085);
  }

  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

export function playAudioSamples(samples: Float32Array, sampleRate = VOICE_SAMPLE_RATE): void {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const buf = ctx.createBuffer(1, samples.length, sampleRate);
  buf.getChannelData(0).set(samples);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.onended = () => {
    void ctx.close();
  };
  src.start();
}

export interface MicRecorderSession {
  stop: () => Promise<{ samples: Float32Array; sampleRate: number }>;
  cancel: () => void;
}

export async function startMicCapture(): Promise<MicRecorderSession> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Trình duyệt không hỗ trợ truy cập Micro.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const chunks: Float32Array[] = [];
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(2048, 1, 1);

  processor.onaudioprocess = (ev) => {
    const ch = ev.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(ch));
  };

  source.connect(processor);
  processor.connect(ctx.destination);

  const cleanup = () => {
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };

  return {
    stop: async () => {
      cleanup();
      const inputRate = ctx.sampleRate;
      void ctx.close();
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      // Trim to max 4 seconds so Bluetooth packet burst stays snappy
      const maxSamples = inputRate * 4;
      const trimmed = merged.length > maxSamples ? merged.subarray(0, maxSamples) : merged;
      const downsampled = resampleLinear(trimmed, inputRate, 16000);
      return { samples: downsampled, sampleRate: 16000 };
    },
    cancel: () => {
      cleanup();
      void ctx.close();
    },
  };
}
