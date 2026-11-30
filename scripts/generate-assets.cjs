/**
 * Generates offline audio (via scripts/generate-audio.py) and vector-rasterized app icon,
 * Android adaptive icon foreground, and splash artwork for SLACKSHIFT Native.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'assets');

fs.mkdirSync(ASSETS_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// 1. Acoustic-modeled SFX & Dual BGM synthesis (Python + NumPy)
// ---------------------------------------------------------------------------
const audioGen = spawnSync('python', [path.join(__dirname, 'generate-audio.py')], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (audioGen.error || audioGen.status !== 0) {
  console.error('Failed to generate audio assets:', audioGen.error?.message ?? `exit ${audioGen.status}`);
  process.exit(audioGen.status ?? 1);
}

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
