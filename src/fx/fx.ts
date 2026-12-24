/**
 * Effects: the small sounds and flourishes that make cabling feel physical.
 *
 * ONE switch governs all of it (top bar, Settings, command palette). Sounds are
 * synthesised with WebAudio rather than shipped as files: nothing to download, nothing
 * to cache for offline use, and no CSP `media-src` to open up.
 *
 * Visual effects key off `<html data-fx="on">` in CSS and `motionOn()` in code. The
 * reduced-motion preference (OS or Settings) always wins for MOTION, but leaves sound
 * alone — they are different needs.
 */
import { useSyncExternalStore } from 'react';

export type FxSound =
  | 'pick'
  | 'snap'
  | 'plug'
  | 'unplug'
  | 'place'
  | 'reject'
  | 'remove'
  | 'toggle';

const KEY = 'nexmap.effects';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

let enabled = read();

export function fxOn(): boolean {
  return enabled;
}

/** Mirror the preference onto <html> so CSS can gate every decorative animation. */
export function applyFx(): void {
  document.documentElement.dataset.fx = enabled ? 'on' : 'off';
}

export function setFx(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* private mode — the choice still holds for this session */
  }
  applyFx();
  for (const l of listeners) l();
  if (on) playFx('toggle');
}

export function useFx(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    fxOn,
    fxOn,
  );
}

/** Decorative motion allowed: effects on AND nobody asked for reduced motion. */
export function motionOn(): boolean {
  if (!enabled) return false;
  if (document.documentElement.dataset.reduceMotion === 'true') return false;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// ── Synth ───────────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
const MASTER = 0.22;

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  try {
    // Created on first use, which is always inside a user gesture (autoplay policy).
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null; // no audio device — effects stay visual
  }
}

/** A pitched blip: `from`→`to` Hz, `ms` long, starting `at` ms from now. */
function tone(
  ac: AudioContext,
  type: OscillatorType,
  from: number,
  to: number,
  ms: number,
  gain: number,
  at = 0,
): void {
  const t = ac.currentTime + at / 1000;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + ms / 1000);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * MASTER, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + ms / 1000 + 0.02);
}

/** A filtered noise tick — the plastic "tk" of a latch. */
function tick(ac: AudioContext, hz: number, ms: number, gain: number, at = 0): void {
  if (!noise) {
    noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.1), ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + at / 1000;
  const src = ac.createBufferSource();
  const f = ac.createBiquadFilter();
  const g = ac.createGain();
  src.buffer = noise;
  f.type = 'bandpass';
  f.frequency.value = hz;
  f.Q.value = 1.4;
  g.gain.setValueAtTime(gain * MASTER, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  src.connect(f).connect(g).connect(ac.destination);
  src.start(t);
  src.stop(t + ms / 1000 + 0.01);
}

export function playFx(sound: FxSound): void {
  if (!enabled) return;
  const ac = audio();
  if (!ac) return;
  switch (sound) {
    case 'pick':
      tick(ac, 2600, 22, 0.7);
      break;
    case 'snap':
      tone(ac, 'sine', 1250, 1500, 28, 0.22);
      break;
    case 'plug': // latch: contact, then the clip springing home over a soft thunk
      tick(ac, 1900, 26, 1.1);
      tick(ac, 3900, 34, 1.5, 42);
      tone(ac, 'sine', 210, 90, 85, 0.75, 38);
      break;
    case 'unplug':
      tick(ac, 3200, 24, 1.1);
      tone(ac, 'sine', 240, 420, 70, 0.4, 14);
      break;
    case 'place': // steel sliding onto rails
      tick(ac, 900, 70, 0.9);
      tone(ac, 'triangle', 130, 62, 130, 0.9, 30);
      break;
    case 'reject':
      tone(ac, 'triangle', 190, 140, 90, 0.7);
      tone(ac, 'triangle', 150, 105, 120, 0.7, 95);
      break;
    case 'remove':
      tone(ac, 'sine', 360, 150, 110, 0.45);
      break;
    case 'toggle':
      tone(ac, 'sine', 660, 660, 60, 0.3);
      tone(ac, 'sine', 990, 990, 90, 0.3, 65);
      break;
  }
}
