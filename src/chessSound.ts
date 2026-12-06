/**
 * Tiny Web Audio sound effects for the chess extension.
 *
 * Lazily creates a single AudioContext the first time a sound is requested
 * (browsers require a user gesture before the context can play), and
 * synthesises short percussive blips with oscillator + gain envelopes so we
 * don't have to ship any audio assets.
 *
 * Categories:
 *  - move:       soft click (piece slid onto an empty square)
 *  - capture:    harder knock (piece taken)
 *  - check:      rising blip (king is under attack)
 *  - gameEnd:    soft chime (checkmate / stalemate)
 *
 * If `enabled` is false the helpers are no-ops, so callers can wire the
 * setting directly.
 */

type SoundKind = 'move' | 'capture' | 'check' | 'gameEnd';

let ctx: AudioContext | null = null;
let unlocked = false;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx) return ctx;
  const Ctor =
    (window.AudioContext as typeof AudioContext | undefined) ??
    ((window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext);
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

/**
 * Call from a user gesture (e.g. a board click) to unlock the AudioContext.
 * Safe to call repeatedly; subsequent calls are no-ops once unlocked.
 */
export function unlockChessAudio() {
  const c = getCtx();
  if (!c) return;
  if (c.state === 'suspended') {
    void c.resume();
  }
  unlocked = true;
}

function playBlip(
  kind: SoundKind,
  frequency: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
  detune = 0,
) {
  const c = getCtx();
  if (!c || !unlocked) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  if (detune) osc.detune.setValueAtTime(detune, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration);
}

export function playChessSound(kind: SoundKind, enabled: boolean) {
  if (!enabled) return;
  // Lazy-unlock on the first play call after a gesture has been observed.
  if (!unlocked) unlockChessAudio();
  if (!unlocked) return;
  switch (kind) {
    case 'move':
      // Soft wood-like click: a brief mid-frequency blip.
      playBlip('move', 520, 0.07, 0.18, 'square', 0);
      break;
    case 'capture':
      // Harder knock: low thump + noise-like square blip.
      playBlip('capture', 180, 0.12, 0.32, 'square', 0);
      playBlip('capture', 320, 0.05, 0.18, 'triangle', 6);
      break;
    case 'check':
      // Rising alert blip.
      const c = getCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.25);
      break;
    case 'gameEnd':
      // Two-note descending chime.
      playBlip('gameEnd', 660, 0.22, 0.2, 'sine', 0);
      setTimeout(() => playBlip('gameEnd', 440, 0.32, 0.18, 'sine', 0), 140);
      break;
  }
}
