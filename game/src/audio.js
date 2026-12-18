// audio.js — tiny WebAudio synth for Thorn & Tide. No audio files: every sound is a few
// oscillators / filtered noise shaped with envelopes. Created lazily on first user gesture.

let ctx = null;
let muted = false;

export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.16, slide = 0, delay = 0 } = {}) {
  const ac = ensure(); if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}

function noise(dur, { gain = 0.12, freq = 1200, delay = 0 } = {}) {
  const ac = ensure(); if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const filter = ac.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.8;
  const g = ac.createGain(); g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  draw()   { noise(0.14, { gain: 0.07, freq: 2400 }); tone(660, 0.08, { type: 'triangle', gain: 0.05 }); },
  select() { tone(880, 0.06, { type: 'triangle', gain: 0.06 }); },
  play()   { noise(0.1, { gain: 0.1, freq: 900 }); tone(196, 0.16, { type: 'triangle', gain: 0.14, slide: 60 }); },
  spell()  { tone(523, 0.22, { type: 'sine', gain: 0.1, slide: 420 }); tone(784, 0.26, { gain: 0.07, slide: 300, delay: 0.05 }); },
  hit()    { noise(0.12, { gain: 0.16, freq: 500 }); tone(120, 0.14, { type: 'square', gain: 0.08, slide: -50 }); },
  heroHit(){ noise(0.22, { gain: 0.2, freq: 320 }); tone(82, 0.3, { type: 'sawtooth', gain: 0.1, slide: -30 }); },
  heal()   { tone(587, 0.3, { gain: 0.09 }); tone(880, 0.36, { gain: 0.08, delay: 0.09 }); },
  chain(n) { const base = 523 * Math.pow(1.122, Math.min(n, 6)); tone(base, 0.16, { type: 'triangle', gain: 0.1 }); tone(base * 1.5, 0.2, { type: 'triangle', gain: 0.08, delay: 0.05 }); },
  death()  { tone(330, 0.3, { type: 'triangle', gain: 0.1, slide: -200 }); noise(0.2, { gain: 0.06, freq: 700 }); },
  turn()   { tone(392, 0.12, { type: 'triangle', gain: 0.07 }); tone(587, 0.14, { type: 'triangle', gain: 0.07, delay: 0.08 }); },
  win()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.42, { type: 'triangle', gain: 0.12, delay: i * 0.13 })); },
  lose()   { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.45, { type: 'triangle', gain: 0.11, delay: i * 0.16 })); },
};
