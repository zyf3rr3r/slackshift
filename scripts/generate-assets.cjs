/**
 * Generates 100% original offline audio (PCM WAV) and vector-rasterized app icon,
 * Android adaptive icon foreground, and splash artwork for SLACKSHIFT Native.
 * Pure Node.js + zlib, zero external dependencies.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'assets', 'audio');
const ASSETS_DIR = path.join(ROOT, 'assets');

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// 1. Procedural WAV synthesis: D-major / B-minor Horological Workshop Suite
// ---------------------------------------------------------------------------
const SAMPLE_RATE = 44100;
const BGM_SAMPLE_RATE = 22050;

function writeWav(filePath, samples, sampleRate = SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

function normalizePeak(samples, targetPeak) {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs <= 1e-6) return samples;
  const gain = targetPeak / maxAbs;
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= gain;
  }
  return samples;
}

function synthWorkshopChime(
  notes,
  {
    noteDur = 0.16,
    step = 0.052,
    targetPeak = 0.88,
    glide = 0.995,
    decayExp = 1.65,
    clickLevel = 0.12,
    sparkle = 0.18,
  },
) {
  const totalDur = step * (notes.length - 1) + noteDur + 0.04;
  const samples = new Float32Array(Math.ceil(totalDur * SAMPLE_RATE));

  if (clickLevel > 0) {
    const clickLen = Math.floor(0.014 * SAMPLE_RATE);
    for (let i = 0; i < clickLen; i++) {
      const f = 1350 * Math.pow(0.6, i / clickLen);
      const env = Math.pow(1 - i / clickLen, 2.2) * clickLevel;
      samples[i] += Math.sin((2 * Math.PI * f * i) / SAMPLE_RATE) * env;
    }
  }

  notes.forEach((freq, idx) => {
    const startIdx = Math.floor(idx * step * SAMPLE_RATE);
    const len = Math.floor(noteDur * SAMPLE_RATE);
    let phase = 0;

    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const frac = i / len;
      const f = freq * (1 - (1 - glide) * frac);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;

      const tone =
        Math.sin(phase) * 0.68 +
        Math.sin(phase * 2) * 0.22 +
        Math.sin(phase * 3) * (sparkle * (1 - frac * 0.65));

      const attack = Math.min(1, t / 0.005);
      const decay = Math.pow(1 - frac, decayExp);
      const env = attack * decay;
      const outIdx = startIdx + i;
      if (outIdx < samples.length) {
        samples[outIdx] += tone * env;
      }
    }
  });

  return normalizePeak(samples, targetPeak);
}

function synthRopeTick() {
  const dur = 0.048;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  let seed = 0x51a0541f;
  let y1 = 0;
  let y2 = 0;
  const omega = (2 * Math.PI * 1040) / SAMPLE_RATE;
  const r = 0.89;
  const b0 = 1 - r;
  const a1 = -2 * r * Math.cos(omega);
  const a2 = r * r;

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const frac = i / len;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = (seed / 4294967296) * 2 - 1;
    const bp = b0 * noise - a1 * y1 - a2 * y2;
    y2 = y1;
    y1 = bp;
    const wood = Math.sin(2 * Math.PI * 1174.66 * t * (1 - 0.18 * frac)) * Math.pow(1 - frac, 2.4);
    const secondClick =
      t >= 0.016
        ? Math.sin(2 * Math.PI * 1480 * (t - 0.016)) * Math.pow(1 - (t - 0.016) / (dur - 0.016), 2.5) * 0.45
        : 0;
    samples[i] = bp * (1 - frac) * 0.55 + wood * 0.75 + secondClick;
  }
  return normalizePeak(samples, 0.9);
}

function synthButtonTap() {
  const dur = 0.055;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const frac = i / len;
    const f = 540 * Math.pow(0.68, frac);
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const env = Math.min(1, i / (0.002 * SAMPLE_RATE)) * Math.pow(1 - frac, 2.5);
    samples[i] = (Math.sin(phase) * 0.75 + Math.sin(phase * 2.4) * 0.25) * env;
  }
  return normalizePeak(samples, 0.82);
}

function synthUrgentTick() {
  const dur = 0.075;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const frac = i / len;
    const env = Math.min(1, t / 0.002) * Math.pow(1 - frac, 2.8);
    const bell =
      Math.sin(2 * Math.PI * 1174.66 * t) * 0.6 +
      Math.sin(2 * Math.PI * 1760.0 * t) * 0.25 +
      Math.sin(2 * Math.PI * 587.33 * t) * 0.35;
    samples[i] = bell * env;
  }
  return normalizePeak(samples, 0.85);
}

function synthMissThud() {
  const dur = 0.29;
  const len = Math.floor(dur * SAMPLE_RATE);
  const samples = new Float32Array(len);
  const notes = [
    { start: 0, dur: 0.14, f0: 220, f1: 165 },
    { start: 0.095, dur: 0.19, f0: 164.81, f1: 128 },
  ];
  for (const n of notes) {
    const startIdx = Math.floor(n.start * SAMPLE_RATE);
    const nLen = Math.floor(n.dur * SAMPLE_RATE);
    let phase = 0;
    for (let i = 0; i < nLen; i++) {
      const frac = i / nLen;
      const f = n.f0 + (n.f1 - n.f0) * frac;
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      const tone = Math.sin(phase) * 0.55 + Math.sin(phase * 2) * 0.32 + Math.sin(phase * 3) * 0.13;
      const env = Math.min(1, i / (0.006 * SAMPLE_RATE)) * Math.pow(1 - frac, 1.5);
      const out = startIdx + i;
      if (out < samples.length) samples[out] += tone * env;
    }
  }
  return normalizePeak(samples, 0.88);
}

function synthWorkshopBgmLoop() {
  // 8 bars at 100 BPM (32 beats = 19.200s) wrapped seamlessly in a circular buffer
  const totalBeats = 32;
  const secPerBeat = 0.6;
  const totalSec = totalBeats * secPerBeat;
  const totalSamples = Math.round(totalSec * BGM_SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);

  const addWrappedTone = (startSec, durSec, freq, amp, timbre) => {
    const startIdx = Math.floor(startSec * BGM_SAMPLE_RATE);
    const len = Math.floor(durSec * BGM_SAMPLE_RATE);
    for (let i = 0; i < len; i++) {
      const t = i / BGM_SAMPLE_RATE;
      const frac = i / len;
      const attack = Math.min(1, t / 0.012);
      const decay = Math.pow(1 - frac, timbre === 'bass' ? 1.35 : 2.1);
      const w = 2 * Math.PI * freq * t;
      let raw;
      if (timbre === 'bass') {
        raw = Math.sin(w) * 0.54 + Math.sin(w * 2) * 0.34 + Math.sin(w * 3) * 0.12;
      } else if (timbre === 'celesta') {
        raw = Math.sin(w) * 0.68 + Math.sin(w * 2) * 0.22 + Math.sin(w * 4) * 0.08;
      } else {
        raw = Math.sin(w) * 0.72 + Math.sin(w * 2) * 0.2 + Math.sin(w * 3) * 0.08;
      }
      const idx = (startIdx + i) % totalSamples;
      samples[idx] += raw * attack * decay * amp;
    }
  };

  // Progression (2 bars per chord = 8 beats each): Dmaj7 -> Bm7 -> Gmaj7 -> A6/A7
  const chords = [
    { bass: 146.83, arp: [293.66, 369.99, 440.0, 554.37, 440.0, 369.99, 440.0, 554.37] }, // Dmaj7
    { bass: 123.47, arp: [246.94, 293.66, 369.99, 440.0, 369.99, 293.66, 369.99, 440.0] }, // Bm7
    { bass: 98.0, arp: [196.0, 246.94, 293.66, 369.99, 293.66, 246.94, 293.66, 369.99] }, // Gmaj7
    { bass: 110.0, arp: [220.0, 293.66, 329.63, 440.0, 277.18, 329.63, 392.0, 440.0] }, // A6sus4 -> A7
  ];

  for (let bar = 0; bar < 8; bar++) {
    const chord = chords[Math.floor(bar / 2)];
    const barStart = bar * 2.4;

    // Warm felt bass on beats 1 and 3
    addWrappedTone(barStart, 0.78, chord.bass, 0.34, 'bass');
    addWrappedTone(barStart + 1.2, 0.65, chord.bass * 1.5, 0.22, 'bass');

    // Eighth-note marimba arpeggio (8 notes per bar)
    for (let step = 0; step < 8; step++) {
      const noteFreq = chord.arp[step];
      const amp = step % 2 === 0 ? 0.24 : 0.17;
      addWrappedTone(barStart + step * 0.3, 0.44, noteFreq, amp, 'marimba');

      // Subtle horological offbeat woodblock tick on "&" eighth notes
      if (step % 2 === 1) {
        addWrappedTone(barStart + step * 0.3, 0.04, 1480, 0.06, 'celesta');
      }
    }
  }

  // Gentle upper celesta melody in bars 5-8 for harmonic lift
  const melody = [
    { sec: 9.6, dur: 0.7, freq: 587.33 }, // D5
    { sec: 10.5, dur: 0.65, freq: 739.99 }, // F#5
    { sec: 11.4, dur: 0.8, freq: 880.0 }, // A5
    { sec: 12.6, dur: 0.7, freq: 987.77 }, // B5
    { sec: 13.5, dur: 0.75, freq: 880.0 }, // A5
    { sec: 14.4, dur: 0.7, freq: 739.99 }, // F#5
    { sec: 15.6, dur: 0.75, freq: 659.25 }, // E5
    { sec: 16.8, dur: 0.8, freq: 587.33 }, // D5
    { sec: 18.0, dur: 1.0, freq: 659.25 }, // E5 resolving back to Dmaj7
  ];
  for (const m of melody) {
    addWrappedTone(m.sec, m.dur, m.freq, 0.18, 'celesta');
  }

  return normalizePeak(samples, 0.68);
}

writeWav(
  path.join(AUDIO_DIR, 'start.wav'),
  synthWorkshopChime([587.33, 880.0], { noteDur: 0.16, step: 0.055, targetPeak: 0.88, clickLevel: 0.14 }),
);
writeWav(
  path.join(AUDIO_DIR, 'align.wav'),
  synthWorkshopChime([739.99], { noteDur: 0.135, step: 0, targetPeak: 0.85, sparkle: 0.28 }),
);
writeWav(
  path.join(AUDIO_DIR, 'clear.wav'),
  synthWorkshopChime([587.33, 739.99, 880.0], { noteDur: 0.18, step: 0.048, targetPeak: 0.88 }),
);
writeWav(
  path.join(AUDIO_DIR, 'perfect.wav'),
  synthWorkshopChime([587.33, 739.99, 880.0, 1174.66], {
    noteDur: 0.21,
    step: 0.046,
    targetPeak: 0.92,
    sparkle: 0.26,
  }),
);
writeWav(path.join(AUDIO_DIR, 'miss.wav'), synthMissThud());
writeWav(path.join(AUDIO_DIR, 'rope-tick.wav'), synthRopeTick());
writeWav(path.join(AUDIO_DIR, 'button.wav'), synthButtonTap());
writeWav(path.join(AUDIO_DIR, 'tick-urgent.wav'), synthUrgentTick());
writeWav(
  path.join(AUDIO_DIR, 'game-over.wav'),
  synthWorkshopChime([440.0, 369.99, 293.66], {
    noteDur: 0.24,
    step: 0.11,
    targetPeak: 0.86,
    decayExp: 1.4,
    sparkle: 0.1,
  }),
);
writeWav(
  path.join(AUDIO_DIR, 'new-best.wav'),
  synthWorkshopChime([587.33, 739.99, 880.0, 987.77, 1174.66], {
    noteDur: 0.25,
    step: 0.068,
    targetPeak: 0.92,
    sparkle: 0.28,
  }),
);
writeWav(path.join(AUDIO_DIR, 'bgm-loop.wav'), synthWorkshopBgmLoop(), BGM_SAMPLE_RATE);

// ---------------------------------------------------------------------------
// 2. Minimal crisp RGBA PNG encoder + Workshop Pulley/Weights Icon Renderer
// ---------------------------------------------------------------------------
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 6 });
  const out = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, out);
}

function hex(str) {
  const n = parseInt(str.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blendPixel(buf, width, height, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width || y >= height || a <= 0) return;
  const idx = (y * width + x) * 4;
  const sa = Math.max(0, Math.min(1, a));
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function fillShape(buf, size, sdf, colorFn, bounds) {
  const x0 = Math.max(0, Math.floor(bounds.x0));
  const y0 = Math.max(0, Math.floor(bounds.y0));
  const x1 = Math.min(size - 1, Math.ceil(bounds.x1));
  const y1 = Math.min(size - 1, Math.ceil(bounds.y1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      if (d < 1.0) {
        const cov = Math.max(0, Math.min(1, 0.5 - d));
        const [r, g, b, a = 1] = colorFn(x + 0.5, y + 0.5, d);
        blendPixel(buf, size, size, x, y, r, g, b, a * cov);
      }
    }
  }
}

function lerpColor(c0, c1, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    c0[0] + (c1[0] - c0[0]) * k,
    c0[1] + (c1[1] - c0[1]) * k,
    c0[2] + (c1[2] - c0[2]) * k,
  ];
}

function renderArtwork(size, { transparentBg = false, scale = 1.0 }) {
  const buf = Buffer.alloc(size * size * 4);
  const bgTop = hex('#faf7ee');
  const bgBot = hex('#e5e3d6');
  const laneCol = hex('#d9d7c9');
  const metal0 = hex('#e9d8b1');
  const metal1 = hex('#a4895e');
  const metal2 = hex('#746246');
  const ropeCol = hex('#95846a');
  const fiberCol = hex('#e8d9b6');
  const w0 = hex('#a6c0ac');
  const w1 = hex('#719780');
  const w2 = hex('#416753');
  const accentCol = hex('#426b55');

  if (!transparentBg) {
    for (let y = 0; y < size; y++) {
      const t = y / size;
      const [r, g, b] = lerpColor(bgTop, bgBot, t);
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        buf[idx] = Math.round(r);
        buf[idx + 1] = Math.round(g);
        buf[idx + 2] = Math.round(b);
        buf[idx + 3] = 255;
      }
    }
  }

  // Transform helper: map logical 512x512 artwork centered with scale
  const S = (size / 512) * scale;
  const OX = (size - 512 * S) / 2;
  const OY = (size - 512 * S) / 2;
  const tx = (v) => OX + v * S;
  const ty = (v) => OY + v * S;

  const lanes = [126, 256, 386];
  const bobYs = [258, 362, 304];

  // Recessed lanes
  for (const lx of lanes) {
    const cx = tx(lx);
    const cy = ty(302);
    const hw = 44 * S;
    const hh = 148 * S;
    fillShape(
      buf,
      size,
      (x, y) => sdRoundRect(x, y, cx, cy, hw, hh, 22 * S),
      () => [...laneCol, 0.92],
      { x0: cx - hw - 2, y0: cy - hh - 2, x1: cx + hw + 2, y1: cy + hh + 2 },
    );
  }

  // Top brass beam (shadow + body)
  const bx = tx(256);
  const by = ty(142);
  const bhw = 192 * S;
  const bhh = 24 * S;
  fillShape(
    buf,
    size,
    (x, y) => sdRoundRect(x, y, bx, by + 6 * S, bhw, bhh, 18 * S),
    () => [...metal2, 1],
    { x0: bx - bhw - 2, y0: by - bhh, x1: bx + bhw + 2, y1: by + bhh + 10 * S },
  );
  fillShape(
    buf,
    size,
    (x, y) => sdRoundRect(x, y, bx, by, bhw, bhh * 0.88, 16 * S),
    (_x, y) => {
      const t = (y - (by - bhh)) / (2 * bhh);
      return [...lerpColor(metal0, metal1, t), 1];
    },
    { x0: bx - bhw - 2, y0: by - bhh - 2, x1: bx + bhw + 2, y1: by + bhh + 2 },
  );

  // Horizontal rope linking pulleys
  const hRopeY = ty(136);
  fillShape(
    buf,
    size,
    (x, y) => sdRoundRect(x, y, tx(256), hRopeY, 132 * S, 6.5 * S, 4 * S),
    (x) => {
      const stripe = Math.sin(x / (4.2 * S)) > 0.35;
      return [...(stripe ? fiberCol : ropeCol), 1];
    },
    { x0: tx(120), y0: hRopeY - 10 * S, x1: tx(392), y1: hRopeY + 10 * S },
  );

  // Vertical ropes + beveled sage weights + brass pulleys
  for (let i = 0; i < 3; i++) {
    const cx = tx(lanes[i]);
    const topY = ty(150);
    const botY = ty(bobYs[i] - 32);

    // Rope
    fillShape(
      buf,
      size,
      (x, y) => sdRoundRect(x, y, cx, (topY + botY) / 2, 6 * S, (botY - topY) / 2, 3 * S),
      (_x, y) => {
        const stripe = Math.sin(y / (4.4 * S)) > 0.35;
        return [...(stripe ? fiberCol : ropeCol), 1];
      },
      { x0: cx - 9 * S, y0: topY - 2, x1: cx + 9 * S, y1: botY + 2 },
    );

    // Weight drop shadow
    const wy = ty(bobYs[i]);
    const whw = 39 * S;
    const whh = 31 * S;
    fillShape(
      buf,
      size,
      (x, y) => sdRoundRect(x, y, cx, wy + 7 * S, whw, whh, 15 * S),
      () => [25, 38, 32, 0.22],
      { x0: cx - whw - 4, y0: wy - whh, x1: cx + whw + 4, y1: wy + whh + 12 * S },
    );

    // Weight beveled body
    fillShape(
      buf,
      size,
      (x, y) => sdRoundRect(x, y, cx, wy, whw, whh, 15 * S),
      (x, y) => {
        const t = ((x - (cx - whw)) / (2 * whw)) * 0.4 + ((y - (wy - whh)) / (2 * whh)) * 0.6;
        const c = t < 0.42 ? lerpColor(w0, w1, t / 0.42) : lerpColor(w1, w2, (t - 0.42) / 0.58);
        return [...c, 1];
      },
      { x0: cx - whw - 2, y0: wy - whh - 2, x1: cx + whw + 2, y1: wy + whh + 2 },
    );

    // Specular highlight strip on top of weight
    fillShape(
      buf,
      size,
      (x, y) => sdRoundRect(x, y, cx, wy - whh + 10 * S, whw - 11 * S, 4 * S, 3 * S),
      () => [255, 255, 255, 0.24],
      { x0: cx - whw, y0: wy - whh, x1: cx + whw, y1: wy },
    );

    // Brass eyelet at top of weight
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - (wy - whh + 2 * S)) - 6 * S,
      () => [...metal2, 1],
      { x0: cx - 10 * S, y0: wy - whh - 8 * S, x1: cx + 10 * S, y1: wy - whh + 12 * S },
    );

    // Highlight ring on middle weight (aligned motif)
    if (i === 1) {
      fillShape(
        buf,
        size,
        (x, y) => Math.abs(sdRoundRect(x, y, cx, wy, whw + 7 * S, whh + 7 * S, 20 * S)) - 2.6 * S,
        () => [...accentCol, 0.92],
        { x0: cx - whw - 14 * S, y0: wy - whh - 14 * S, x1: cx + whw + 14 * S, y1: wy + whh + 14 * S },
      );
    }

    // Pulley wheel
    const py = ty(146);
    const pr = 34 * S;
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - (py + 4 * S)) - (pr + 3 * S),
      () => [20, 20, 18, 0.24],
      { x0: cx - pr - 8, y0: py - pr - 4, x1: cx + pr + 8, y1: py + pr + 12 },
    );
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - py) - (pr + 3 * S),
      () => [...metal2, 1],
      { x0: cx - pr - 6, y0: py - pr - 6, x1: cx + pr + 6, y1: py + pr + 6 },
    );
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - py) - pr,
      (x, y) => {
        const t = ((x - (cx - pr)) + (y - (py - pr))) / (4 * pr);
        const c = t < 0.5 ? lerpColor(metal0, metal1, t * 2) : lerpColor(metal1, metal2, (t - 0.5) * 2);
        return [...c, 1];
      },
      { x0: cx - pr - 2, y0: py - pr - 2, x1: cx + pr + 2, y1: py + pr + 2 },
    );
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - py) - pr * 0.72,
      () => [...metal1, 1],
      { x0: cx - pr, y0: py - pr, x1: cx + pr, y1: py + pr },
    );
    // 5 spokes
    for (let k = 0; k < 5; k++) {
      const ang = (k * Math.PI * 2) / 5 + i * 0.35;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      fillShape(
        buf,
        size,
        (x, y) => {
          const rx = (x - cx) * cos + (y - py) * sin;
          const ry = -(x - cx) * sin + (y - py) * cos;
          return sdRoundRect(rx, ry, 0, -pr * 0.36, 4.2 * S, pr * 0.26, 2 * S);
        },
        () => [...metal2, 1],
        { x0: cx - pr, y0: py - pr, x1: cx + pr, y1: py + pr },
      );
    }
    // Center hub
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - cx, y - py) - pr * 0.24,
      () => [...metal2, 1],
      { x0: cx - pr * 0.3, y0: py - pr * 0.3, x1: cx + pr * 0.3, y1: py + pr * 0.3 },
    );
    fillShape(
      buf,
      size,
      (x, y) => Math.hypot(x - (cx - 1.5 * S), y - (py - 1.5 * S)) - pr * 0.09,
      () => [...metal0, 1],
      { x0: cx - pr * 0.2, y0: py - pr * 0.2, x1: cx + pr * 0.2, y1: py + pr * 0.2 },
    );
  }

  return buf;
}

writePng(path.join(ASSETS_DIR, 'icon.png'), 1024, 1024, renderArtwork(1024, { transparentBg: false, scale: 0.94 }));
writePng(path.join(ASSETS_DIR, 'adaptive-icon-foreground.png'), 1024, 1024, renderArtwork(1024, { transparentBg: true, scale: 0.66 }));
writePng(path.join(ASSETS_DIR, 'splash-icon.png'), 1024, 1024, renderArtwork(1024, { transparentBg: true, scale: 0.72 }));

console.log('Generated audio WAVs and PNG icons/splash in assets/');
