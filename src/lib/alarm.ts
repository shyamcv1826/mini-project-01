import type { AlarmTone } from './preferences.ts';

/**
 * Reliable repeating clinical alarm using Web Audio API with an embedded
 * PCM WAV data-URI <audio> fallback (zero external CDN dependencies).
 * Handles browser autoplay restrictions gracefully via first-gesture unlock.
 */

let audioCtx: AudioContext | null = null;
let repeatTimer: number | null = null;
let activePlayToken = 0;
let audioUnlocked = false;
let fallbackAudioEl: HTMLAudioElement | null = null;
const wavCache = new Map<AlarmTone, string>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function getToneNotes(tone: AlarmTone): Array<{ freq: number; offset: number; duration: number; type: OscillatorType; peak: number }> {
  if (tone === 'pulse') {
    return [
      { freq: 660, offset: 0, duration: 0.16, type: 'triangle', peak: 0.24 },
      { freq: 660, offset: 0.24, duration: 0.16, type: 'triangle', peak: 0.24 },
      { freq: 880, offset: 0.48, duration: 0.3, type: 'triangle', peak: 0.24 },
    ];
  }
  if (tone === 'bell') {
    return [
      { freq: 783.99, offset: 0, duration: 0.52, type: 'sine', peak: 0.25 },
      { freq: 1046.5, offset: 0.22, duration: 0.58, type: 'sine', peak: 0.18 },
    ];
  }
  return [
    { freq: 523.25, offset: 0, duration: 0.28, type: 'sine', peak: 0.22 },
    { freq: 659.25, offset: 0.22, duration: 0.28, type: 'sine', peak: 0.22 },
    { freq: 783.99, offset: 0.44, duration: 0.44, type: 'sine', peak: 0.22 },
  ];
}

/** Synthesizes a compact mono 16-bit PCM WAV chime as a base64 data URI (no CDN required). */
function getWavDataUri(tone: AlarmTone): string {
  const cached = wavCache.get(tone);
  if (cached) return cached;
  const sampleRate = 16000;
  const durationSec = 1.05;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const notes = getToneNotes(tone);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const n of notes) {
      const local = t - n.offset;
      if (local < 0 || local > n.duration) continue;
      const env =
        local < 0.03 ? local / 0.03 : Math.max(0, 1 - (local - 0.03) / Math.max(0.01, n.duration - 0.03));
      const phase = 2 * Math.PI * n.freq * local;
      const rawWave = n.type === 'triangle' ? (2 / Math.PI) * Math.asin(Math.sin(phase)) : Math.sin(phase);
      sample += rawWave * env * n.peak;
    }
    const clamped = Math.max(-0.98, Math.min(0.98, sample));
    view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const uri = `data:audio/wav;base64,${btoa(binary)}`;
  wavCache.set(tone, uri);
  return uri;
}

function playWavFallback(tone: AlarmTone): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    if (!fallbackAudioEl) {
      fallbackAudioEl = new Audio();
      fallbackAudioEl.preload = 'auto';
    }
    fallbackAudioEl.src = getWavDataUri(tone);
    fallbackAudioEl.currentTime = 0;
    void fallbackAudioEl.play().catch(() => {
      // Autoplay blocked until user interaction
    });
  } catch {
    // Ignore unsupported HTMLAudioElement errors
  }
}

async function ensureRunningAudioContext(): Promise<AudioContext | null> {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'running') {
    audioUnlocked = true;
    return ctx;
  }
  return null;
}

function scheduleChimeNotes(ctx: AudioContext, tone: AlarmTone): void {
  const now = ctx.currentTime;
  const notes = getToneNotes(tone);

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, now + n.offset);

    gain.gain.setValueAtTime(0.0001, now + n.offset);
    gain.gain.exponentialRampToValueAtTime(n.peak, now + n.offset + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + n.offset);
    osc.stop(now + n.offset + n.duration + 0.05);
  }
}

async function playSingleChimePattern(tone: AlarmTone = 'calm', expectedToken?: number): Promise<void> {
  const ctx = await ensureRunningAudioContext();
  if (expectedToken !== undefined && expectedToken !== activePlayToken) return;
  if (!ctx) {
    playWavFallback(tone);
    return;
  }
  try {
    scheduleChimeNotes(ctx, tone);
  } catch {
    playWavFallback(tone);
  }
}

export function isAlarmAudioUnlocked(): boolean {
  return audioUnlocked;
}

export function playTonePreview(tone: AlarmTone): void {
  unlockAudioContext();
  void playSingleChimePattern(tone);
}

export function startAlarmSound(tone: AlarmTone = 'calm'): void {
  stopAlarmSound();
  const token = ++activePlayToken;
  void playSingleChimePattern(tone, token);
  repeatTimer = window.setInterval(() => {
    void playSingleChimePattern(tone, token);
  }, 2800);
}

export function stopAlarmSound(): void {
  activePlayToken++;
  if (repeatTimer !== null) {
    window.clearInterval(repeatTimer);
    repeatTimer = null;
  }
  if (fallbackAudioEl) {
    try {
      fallbackAudioEl.pause();
      fallbackAudioEl.currentTime = 0;
    } catch {
      // Ignore pause errors
    }
  }
}

export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          audioUnlocked = ctx.state === 'running';
        })
        .catch(() => {});
    } else if (ctx.state === 'running') {
      audioUnlocked = true;
    }
  }
  // Prime audio element silently on first gesture for browsers restricting Web Audio autoplay
  if (typeof window !== 'undefined' && typeof Audio !== 'undefined' && !fallbackAudioEl) {
    try {
      fallbackAudioEl = new Audio();
      fallbackAudioEl.preload = 'auto';
    } catch {
      // Ignore
    }
  }
}

export function getLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalHHMM(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function getMinutesFromMidnight(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatCountdown(minutesUntil: number): string {
  if (minutesUntil <= 0) return 'due now';
  if (minutesUntil < 60) return `in ${minutesUntil} min`;
  const hrs = Math.floor(minutesUntil / 60);
  const mins = minutesUntil % 60;
  return mins > 0 ? `in ${hrs}h ${mins}m` : `in ${hrs}h`;
}
