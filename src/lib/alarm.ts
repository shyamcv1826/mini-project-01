import type { AlarmTone } from './preferences.ts';

/**
 * Gentle repeating clinical alarm synthesized via the Web Audio API.
 * Avoids external MP3 dependencies that can fail to load in sandboxed or offline browsers.
 */

let audioCtx: AudioContext | null = null;
let repeatTimer: number | null = null;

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

function playSingleChimePattern(tone: AlarmTone = 'calm'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;
  const notes =
    tone === 'pulse'
      ? [
          { freq: 660, offset: 0, duration: 0.16, type: 'triangle' as OscillatorType, peak: 0.2 },
          { freq: 660, offset: 0.24, duration: 0.16, type: 'triangle' as OscillatorType, peak: 0.2 },
          { freq: 880, offset: 0.48, duration: 0.28, type: 'triangle' as OscillatorType, peak: 0.2 },
        ]
      : tone === 'bell'
        ? [
            { freq: 783.99, offset: 0, duration: 0.52, type: 'sine' as OscillatorType, peak: 0.22 },
            { freq: 1046.5, offset: 0.22, duration: 0.58, type: 'sine' as OscillatorType, peak: 0.16 },
          ]
        : [
            { freq: 523.25, offset: 0, duration: 0.28, type: 'sine' as OscillatorType, peak: 0.18 },
            { freq: 659.25, offset: 0.22, duration: 0.28, type: 'sine' as OscillatorType, peak: 0.18 },
            { freq: 783.99, offset: 0.44, duration: 0.42, type: 'sine' as OscillatorType, peak: 0.18 },
          ];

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

export function playTonePreview(tone: AlarmTone): void {
  unlockAudioContext();
  playSingleChimePattern(tone);
}

export function startAlarmSound(tone: AlarmTone = 'calm'): void {
  stopAlarmSound();
  playSingleChimePattern(tone);
  repeatTimer = window.setInterval(() => {
    playSingleChimePattern(tone);
  }, 3200);
}

export function stopAlarmSound(): void {
  if (repeatTimer !== null) {
    window.clearInterval(repeatTimer);
    repeatTimer = null;
  }
}

export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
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
