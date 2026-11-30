"""
Generates handcrafted acoustic-modeled audio assets (Stereo WAV) for SLACKSHIFT.

Pure NumPy + Python stdlib (wave):
- Extended fractional-delay Karplus-Strong nylon guitar & upright bass
- Modal rosewood marimba & steel kalimba with mallet/nail strike transients
- Felt Rhodes electric piano with decaying FM bell tine
- Organic felt kick, wooden rim/clave, brushed shaker, and pulley/latch foley
- Circular-wrapped stereo room reverb for seamless click-free BGM looping
"""
from __future__ import annotations

import math
import os
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "assets" / "audio"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

SFX_SR = 44100
BGM_SR = 32000


def write_stereo_wav(path: Path, stereo: np.ndarray, sr: int) -> None:
    """Write a (2, N) float array in [-1, 1] as 16-bit Stereo PCM WAV."""
    if stereo.shape[0] != 2:
        raise ValueError(f"Expected shape (2, N), got {stereo.shape}")
    clipped = np.clip(stereo, -0.9999, 0.9999)
    interleaved = np.empty(clipped.shape[1] * 2, dtype=np.int16)
    interleaved[0::2] = np.round(clipped[0] * 32767.0).astype(np.int16)
    interleaved[1::2] = np.round(clipped[1] * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(interleaved.tobytes())


def normalize_stereo(stereo: np.ndarray, target_peak: float = 0.88) -> np.ndarray:
    peak = float(np.max(np.abs(stereo)))
    if peak <= 1e-6:
        return stereo
    return stereo * (target_peak / peak)


def pan_gains(pan: float) -> tuple[float, float]:
    """Constant-power stereo pan in [-1.0 (L), +1.0 (R)]."""
    p = max(-1.0, min(1.0, pan))
    angle = (p + 1.0) * (math.pi * 0.25)
    return math.cos(angle), math.sin(angle)


def add_mono_event(
    buf: np.ndarray,
    mono: np.ndarray,
    start_sec: float,
    gain: float,
    pan: float,
    sr: int,
    wrap: bool = False,
) -> None:
    """Mix a mono event into a (2, N) stereo buffer, optionally wrapping circularly."""
    if gain <= 0.0 or mono.size == 0:
        return
    n_total = buf.shape[1]
    start_idx = int(round(start_sec * sr))
    gl, gr = pan_gains(pan)
    left = mono * (gain * gl)
    right = mono * (gain * gr)

    if wrap:
        start_idx %= n_total
        idx = (start_idx + np.arange(mono.size)) % n_total
        # If event is shorter than buffer (typical), contiguous slice or 2 slices is exact & faster
        if start_idx + mono.size <= n_total:
            buf[0, start_idx : start_idx + mono.size] += left
            buf[1, start_idx : start_idx + mono.size] += right
        else:
            first = n_total - start_idx
            buf[0, start_idx:] += left[:first]
            buf[1, start_idx:] += right[:first]
            rem = mono.size - first
            if rem <= n_total:
                buf[0, :rem] += left[first:]
                buf[1, :rem] += right[first:]
            else:
                np.add.at(buf[0], idx, left)
                np.add.at(buf[1], idx, right)
    else:
        if start_idx >= n_total or start_idx + mono.size <= 0:
            return
        src_start = max(0, -start_idx)
        dst_start = max(0, start_idx)
        count = min(mono.size - src_start, n_total - dst_start)
        if count > 0:
            buf[0, dst_start : dst_start + count] += left[src_start : src_start + count]
            buf[1, dst_start : dst_start + count] += right[src_start : src_start + count]


def fft_bandpass(x: np.ndarray, lo_hz: float, hi_hz: float, sr: int) -> np.ndarray:
    """Smooth cosine-tapered FFT bandpass filter for sculpted foley & noise transients."""
    n = x.size
    if n == 0:
        return x
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    spec = np.fft.rfft(x)
    mask = np.ones_like(freqs)
    if lo_hz > 0.0:
        lo_slope = np.clip((freqs - lo_hz * 0.5) / max(1.0, lo_hz), 0.0, 1.0)
        mask *= 0.5 - 0.5 * np.cos(math.pi * lo_slope)
    if hi_hz > 0.0 and hi_hz < sr * 0.49:
        hi_slope = np.clip((hi_hz * 1.4 - freqs) / max(1.0, hi_hz * 0.6), 0.0, 1.0)
        mask *= 0.5 - 0.5 * np.cos(math.pi * hi_slope)
    return np.fft.irfft(spec * mask, n=n).astype(np.float64)


def body_resonate(mono: np.ndarray, modes: list[tuple[float, float, float]], sr: int, dry: float = 0.72) -> np.ndarray:
    """Convolve a dry signal with a short multi-mode hollow wood/soundbox impulse response."""
    ir_len = min(mono.size, int(0.055 * sr))
    if ir_len < 16:
        return mono
    t = np.arange(ir_len, dtype=np.float64) / sr
    ir = np.zeros(ir_len, dtype=np.float64)
    ir[0] = dry
    for freq, bw_decay, weight in modes:
        ir += weight * np.exp(-bw_decay * t) * np.sin(2.0 * math.pi * freq * t)
    n_fft = 1 << (mono.size + ir_len - 1).bit_length()
    out = np.fft.irfft(np.fft.rfft(mono, n=n_fft) * np.fft.rfft(ir, n=n_fft), n=n_fft)
    return out[: mono.size]


def synth_karplus_string(
    freq: float,
    dur: float,
    sr: int,
    rng: np.random.Generator,
    *,
    brightness: float = 0.62,
    loss: float = 0.9965,
    pick_pos: float = 0.24,
    softness_hz: float = 4200.0,
    wood_modes: list[tuple[float, float, float]] | None = None,
    tail_fade: float = 0.045,
) -> np.ndarray:
    """
    Vectorized fractional-delay Extended Karplus-Strong physical string model.
    Uses block recurrence of length int(period) so pitch & decay are sample-accurate and fast.
    """
    n_out = max(1, int(round(dur * sr)))
    # 2-point weighted average lowpass y = (1-b)*x[n] + b*x[n-1] adds ~b samples group delay at DC
    b = max(0.08, min(0.5, 0.5 * (1.0 - brightness * 0.55)))
    exact_delay = max(4.0, (sr / freq) - b)
    d_int = int(math.floor(exact_delay))
    frac = exact_delay - d_int

    buf_len = n_out + d_int + 4
    y = np.zeros(buf_len, dtype=np.float64)

    # Exciter burst: pink-ish noise shaped by finger/pick softness + pick-position comb notch
    raw_exc = rng.standard_normal(d_int + 2)
    raw_exc = fft_bandpass(raw_exc, 55.0, min(softness_hz, sr * 0.45), sr)
    comb_shift = max(1, int(round(d_int * max(0.06, min(0.45, pick_pos)))))
    if comb_shift < d_int:
        raw_exc[comb_shift:] -= 0.72 * raw_exc[:-comb_shift]
    peak = float(np.max(np.abs(raw_exc)))
    if peak > 1e-8:
        raw_exc *= 0.85 / peak
    y[2 : d_int + 4] = raw_exc

    # Exact block-by-block fractional delay + one-zero string damping loop
    # At step w = 2 + d_int .. buf_len: reads from [w - d_int - 1 : w] which is strictly already computed!
    pos = d_int + 4
    while pos < buf_len:
        step = min(d_int - 1, buf_len - pos)
        src0 = pos - d_int
        a = y[src0 : src0 + step]
        a_prev = y[src0 - 1 : src0 - 1 + step]
        a_prev2 = y[src0 - 2 : src0 - 2 + step]
        interp = (1.0 - frac) * a + frac * a_prev
        interp_prev = (1.0 - frac) * a_prev + frac * a_prev2
        y[pos : pos + step] = loss * ((1.0 - b) * interp + b * interp_prev)
        pos += step

    dry = y[2 : 2 + n_out]
    if wood_modes:
        dry = body_resonate(dry, wood_modes, sr, dry=0.74)

    # Smooth finger release / anti-click tail
    fade_len = min(n_out, max(16, int(tail_fade * sr)))
    if fade_len > 0:
        dry[-fade_len:] *= np.linspace(1.0, 0.0, fade_len) ** 1.4
    attack_len = min(n_out, max(8, int(0.0025 * sr)))
    dry[:attack_len] *= np.linspace(0.0, 1.0, attack_len)
    return dry


def synth_nylon_guitar(freq: float, dur: float, sr: int, rng: np.random.Generator, brightness: float = 0.68) -> np.ndarray:
    wood = [(112.0, 75.0, 0.09), (228.0, 95.0, 0.07), (430.0, 125.0, 0.04)]
    plucked = synth_karplus_string(
        freq,
        dur,
        sr,
        rng,
        brightness=brightness,
        loss=0.9974,
        pick_pos=0.19,
        softness_hz=6400.0,
        wood_modes=wood,
    )
    # Subtle flesh-and-nail string brush at pluck onset for tactile realism
    brush_n = min(plucked.size, int(0.016 * sr))
    t_b = np.arange(brush_n, dtype=np.float64) / sr
    brush = fft_bandpass(rng.standard_normal(brush_n), 1800.0, 6800.0, sr) * np.exp(-280.0 * t_b) * 0.085
    plucked[:brush_n] += brush
    return plucked


def synth_upright_bass(freq: float, dur: float, sr: int, rng: np.random.Generator) -> np.ndarray:
    wood = [(78.0, 58.0, 0.14), (165.0, 82.0, 0.09)]
    sig = synth_karplus_string(
        freq,
        dur,
        sr,
        rng,
        brightness=0.28,
        loss=0.9942,
        pick_pos=0.31,
        softness_hz=920.0,
        wood_modes=wood,
        tail_fade=0.055,
    )
    # Warm sub fundamental bloom anchored under finger pluck
    n = sig.size
    t = np.arange(n, dtype=np.float64) / sr
    sub = np.sin(2.0 * math.pi * freq * t) * np.exp(-3.6 * t) * np.minimum(1.0, t / 0.012) * 0.28
    # Soft finger-board thumb thump at onset
    thump = np.sin(2.0 * math.pi * (freq * 1.45) * t) * np.exp(-95.0 * t) * 0.18
    return sig + sub + thump


def synth_marimba(freq: float, dur: float, sr: int, rng: np.random.Generator) -> np.ndarray:
    """Rosewood marimba: yarn-mallet thud + inharmonic 1.0 : 3.98 : 9.15 wooden bar modes."""
    n = max(1, int(round(dur * sr)))
    t = np.arange(n, dtype=np.float64) / sr

    # Yarn mallet contact transient
    strike_n = min(n, int(0.022 * sr))
    mallet_noise = fft_bandpass(rng.standard_normal(strike_n), 280.0, 1800.0, sr)
    mallet_env = np.exp(-t[:strike_n] * 210.0)
    strike = np.zeros(n, dtype=np.float64)
    strike[:strike_n] = mallet_noise * mallet_env * 0.22

    # Inharmonic tuned bar partials
    pitch_scale = math.sqrt(max(0.5, freq / 261.63))
    m1 = np.sin(2.0 * math.pi * freq * t) * np.exp(-4.6 * pitch_scale * t) * 0.78
    m2 = np.sin(2.0 * math.pi * (freq * 3.98) * t + 0.3) * np.exp(-19.5 * pitch_scale * t) * 0.24
    m3 = np.sin(2.0 * math.pi * (freq * 9.15) * t + 1.1) * np.exp(-62.0 * t) * 0.06

    out = (m1 + m2 + m3 + strike) * np.minimum(1.0, t / 0.0035)
    fade_len = min(n, max(16, int(0.03 * sr)))
    out[-fade_len:] *= np.linspace(1.0, 0.0, fade_len)
    return out


def synth_kalimba(freq: float, dur: float, sr: int, rng: np.random.Generator) -> np.ndarray:
    """Thumb piano tine: crisp nail flick + steel tine modes [1.0, 2.91, 5.42]."""
    n = max(1, int(round(dur * sr)))
    t = np.arange(n, dtype=np.float64) / sr

    flick_n = min(n, int(0.012 * sr))
    flick = fft_bandpass(rng.standard_normal(flick_n), 1400.0, 6200.0, sr) * np.exp(-t[:flick_n] * 340.0)
    tine = (
        np.sin(2.0 * math.pi * freq * t) * np.exp(-3.8 * t) * 0.72
        + np.sin(2.0 * math.pi * (freq * 2.91) * t + 0.4) * np.exp(-15.0 * t) * 0.26
        + np.sin(2.0 * math.pi * (freq * 5.42) * t + 0.9) * np.exp(-34.0 * t) * 0.09
    )
    out = tine * np.minimum(1.0, t / 0.0018)
    out[:flick_n] += flick * 0.28
    wood = [(190.0, 90.0, 0.08), (380.0, 120.0, 0.05)]
    out = body_resonate(out, wood, sr, dry=0.82)
    fade_len = min(n, max(16, int(0.03 * sr)))
    out[-fade_len:] *= np.linspace(1.0, 0.0, fade_len)
    return out


def synth_felt_rhodes(freq: float, dur: float, sr: int, rng: np.random.Generator, tine_amount: float = 0.38) -> np.ndarray:
    """Warm Rhodes EP: wool-felt attack + decaying FM tine + warm fundamental."""
    n = max(1, int(round(dur * sr)))
    t = np.arange(n, dtype=np.float64) / sr

    mod_idx = tine_amount * np.exp(-26.0 * t)
    carrier = np.sin(2.0 * math.pi * freq * t + mod_idx * np.sin(2.0 * math.pi * (freq * 7.0) * t))
    warm = np.sin(2.0 * math.pi * freq * t) * 0.65 + np.sin(2.0 * math.pi * (freq * 2.0) * t) * 0.14
    bell = carrier * np.exp(-9.0 * t) * 0.28

    felt_n = min(n, int(0.018 * sr))
    felt = fft_bandpass(rng.standard_normal(felt_n), 180.0, 1100.0, sr) * np.exp(-t[:felt_n] * 180.0) * 0.12

    env = np.minimum(1.0, t / 0.009) * np.exp(-1.55 * t)
    out = (warm + bell) * env
    out[:felt_n] += felt
    fade_len = min(n, max(24, int(0.055 * sr)))
    out[-fade_len:] *= np.linspace(1.0, 0.0, fade_len) ** 1.3
    return out


def synth_felt_kick(sr: int, rng: np.random.Generator) -> np.ndarray:
    dur = 0.22
    n = int(dur * sr)
    t = np.arange(n, dtype=np.float64) / sr
    freq_t = 48.0 + 68.0 * np.exp(-42.0 * t)
    phase = 2.0 * math.pi * np.cumsum(freq_t) / sr
    body = np.sin(phase) * np.exp(-14.5 * t) * 0.85
    beater_n = min(n, int(0.015 * sr))
    beater = fft_bandpass(rng.standard_normal(beater_n), 220.0, 1400.0, sr) * np.exp(-t[:beater_n] * 260.0) * 0.24
    out = body
    out[:beater_n] += beater
    fade = min(n, int(0.025 * sr))
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


def synth_rim_clave(sr: int, rng: np.random.Generator, pitch_mul: float = 1.0) -> np.ndarray:
    dur = 0.068
    n = int(dur * sr)
    t = np.arange(n, dtype=np.float64) / sr
    modes = (
        np.sin(2.0 * math.pi * (460.0 * pitch_mul) * t) * np.exp(-85.0 * t) * 0.35
        + np.sin(2.0 * math.pi * (915.0 * pitch_mul) * t) * np.exp(-115.0 * t) * 0.55
        + np.sin(2.0 * math.pi * (1740.0 * pitch_mul) * t) * np.exp(-155.0 * t) * 0.38
    )
    snap_n = min(n, int(0.008 * sr))
    snap = fft_bandpass(rng.standard_normal(snap_n), 900.0, 3800.0, sr) * np.exp(-t[:snap_n] * 420.0) * 0.32
    out = modes * np.minimum(1.0, t / 0.001)
    out[:snap_n] += snap
    out[-64:] *= np.linspace(1.0, 0.0, 64)
    return out


def synth_brushed_shaker(sr: int, rng: np.random.Generator, accent: float = 1.0) -> np.ndarray:
    dur = 0.048 + 0.018 * accent
    n = int(dur * sr)
    t = np.arange(n, dtype=np.float64) / sr
    noise = fft_bandpass(rng.standard_normal(n), 3200.0, min(9600.0, sr * 0.45), sr)
    peak_t = 0.012
    env = np.where(t < peak_t, t / peak_t, np.exp(-(t - peak_t) / (0.014 + 0.008 * accent)))
    out = noise * env * (0.28 + 0.14 * accent)
    out[-64:] *= np.linspace(1.0, 0.0, 64)
    return out


def apply_stereo_room_reverb(
    stereo: np.ndarray,
    sr: int,
    *,
    wet: float = 0.18,
    rt_scale: float = 1.0,
    wrap: bool = False,
) -> np.ndarray:
    """
    Studio room reverb using asymmetric L/R early reflections + prime-length feedback comb
    delays. Vectorized in period blocks and modulo-wrapped for BGM loops so loop boundaries
    have zero clicks or level drops.
    """
    n = stereo.shape[1]
    dry_l = stereo[0]
    dry_r = stereo[1]
    wet_out = np.zeros_like(stereo)

    # Asymmetric early reflections (first reflections off side walls & workbench)
    early_l = [(0.0073, 0.36), (0.0131, 0.24), (0.0217, 0.16)]
    early_r = [(0.0091, 0.34), (0.0157, 0.22), (0.0243, 0.15)]
    for ch, src, taps in ((0, dry_l, early_l), (1, dry_r, early_r)):
        for d_sec, g in taps:
            d = int(round(d_sec * sr))
            if wrap:
                wet_out[ch] += np.roll(src, d) * g
            elif d < n:
                wet_out[ch, d:] += src[: n - d] * g

    # 4 decorrelated damped comb tanks per channel using vectorized chunk processing
    comb_specs = (
        (0, 0.0297, 0.56 * rt_scale),
        (0, 0.0371, 0.52 * rt_scale),
        (1, 0.0319, 0.55 * rt_scale),
        (1, 0.0413, 0.50 * rt_scale),
    )
    for ch, d_sec, fb in comb_specs:
        d = max(32, int(round(d_sec * sr)))
        fb_clamped = min(0.68, max(0.25, fb))
        src = dry_l * 0.7 + dry_r * 0.3 if ch == 0 else dry_r * 0.7 + dry_l * 0.3
        tank = np.zeros(n, dtype=np.float64)
        # 2 passes over circular buffer converges feedback tail seamlessly at wrap point
        passes = 2 if wrap else 1
        for p in range(passes):
            for start in range(0, n, d):
                end = min(n, start + d)
                count = end - start
                if start >= d:
                    prev = tank[start - d : end - d]
                elif p == 0 and not wrap:
                    prev = np.zeros(count, dtype=np.float64)
                else:
                    idx = (np.arange(start, end) - d) % n
                    prev = tank[idx]
                # Simple high-frequency room air damping (0.72 * prev + 0.28 * prev_shifted)
                prev_d = np.empty_like(prev)
                prev_d[0] = prev[0]
                if count > 1:
                    prev_d[1:] = prev[:-1]
                damped = 0.72 * prev + 0.28 * prev_d
                tank[start:end] = src[start:end] + fb_clamped * damped
        wet_out[ch] += (tank - src) * 0.24

    return stereo * (1.0 - wet * 0.22) + wet_out * wet


def master_track(
    stereo: np.ndarray,
    sr: int,
    target_peak: float = 0.88,
    warmth_drive: float = 1.15,
    end_fade_sec: float = 0.0,
) -> np.ndarray:
    """Gentle 24 Hz sub-rumble filter + subtle analog soft clipping + peak normalization."""
    n = stereo.shape[1]
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    hp = np.clip((freqs - 18.0) / 18.0, 0.0, 1.0)
    hp_mask = 0.5 - 0.5 * np.cos(math.pi * hp)
    out = np.empty_like(stereo)
    for ch in (0, 1):
        out[ch] = np.fft.irfft(np.fft.rfft(stereo[ch]) * hp_mask, n=n)

    # Gentle analog saturation
    peak = float(np.max(np.abs(out)))
    if peak > 1e-6:
        out = out / peak
        out = np.tanh(out * warmth_drive) / math.tanh(warmth_drive)

    out = normalize_stereo(out, target_peak=target_peak)

    if end_fade_sec > 0.0:
        fade_n = min(n // 2, max(16, int(round(end_fade_sec * sr))))
        taper = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fade_n)))
        out[0, -fade_n:] *= taper
        out[1, -fade_n:] *= taper
        # 2ms anti-click lead-in for non-looping SFX
        lead_n = min(n // 4, max(8, int(round(0.002 * sr))))
        out[0, :lead_n] *= np.linspace(0.0, 1.0, lead_n)
        out[1, :lead_n] *= np.linspace(0.0, 1.0, lead_n)

    return out


# ===========================================================================
# BGM Track 1: Calm Sunlit Acoustic Workshop (Main Menu, F major / Dm9, 76 BPM)
# ===========================================================================
def synth_bgm_menu() -> np.ndarray:
    rng = np.random.default_rng(104729)
    bpm = 76.0
    beat = 60.0 / bpm
    bar_sec = beat * 4.0
    total_bars = 8
    total_sec = total_bars * bar_sec  # ~25.263s
    n_samples = int(round(total_sec * BGM_SR))
    mix = np.zeros((2, n_samples), dtype=np.float64)

    # Fmaj7 -> Dm9 -> Bbmaj7 -> C6sus4 (2 bars each phase, second half varies voicing)
    # Frequencies in Hz
    chords = [
        # Bar 1: Fmaj9
        {"bass": 87.31, "bass5": 130.81, "gtr": [174.61, 220.0, 261.63, 329.63, 392.0], "pad": [261.63, 329.63, 349.23, 392.0]},
        # Bar 2: F6 / A
        {"bass": 110.0, "bass5": 87.31, "gtr": [174.61, 220.0, 293.66, 349.23, 440.0], "pad": [220.0, 293.66, 349.23, 440.0]},
        # Bar 3: Dm9
        {"bass": 73.42, "bass5": 110.0, "gtr": [146.83, 220.0, 261.63, 329.63, 349.23], "pad": [220.0, 261.63, 329.63, 349.23]},
        # Bar 4: Dm7 -> G7sus/D gentle color
        {"bass": 73.42, "bass5": 98.0, "gtr": [146.83, 196.0, 261.63, 293.66, 349.23], "pad": [196.0, 261.63, 293.66, 349.23]},
        # Bar 5: Bbmaj7
        {"bass": 116.54, "bass5": 87.31, "gtr": [174.61, 220.0, 293.66, 349.23, 440.0], "pad": [233.08, 293.66, 349.23, 440.0]},
        # Bar 6: Gm9
        {"bass": 98.0, "bass5": 146.83, "gtr": [196.0, 233.08, 293.66, 349.23, 440.0], "pad": [233.08, 293.66, 349.23, 440.0]},
        # Bar 7: C9sus4
        {"bass": 130.81, "bass5": 98.0, "gtr": [174.61, 233.08, 293.66, 349.23, 392.0], "pad": [233.08, 293.66, 349.23, 392.0]},
        # Bar 8: C13 -> C7(b9#5) soft turnaround to Fmaj7
        {"bass": 130.81, "bass5": 116.54, "gtr": [196.0, 220.0, 261.63, 329.63, 440.0], "pad": [220.0, 233.08, 293.66, 329.63]},
    ]

    kick = synth_felt_kick(BGM_SR, rng)
    rim = synth_rim_clave(BGM_SR, rng, pitch_mul=0.92)

    for bar in range(total_bars):
        ch = chords[bar]
        t0 = bar * bar_sec

        # Warm felt Rhodes chord swell (beats 1 & beat 3 soft push)
        for p_idx, p_freq in enumerate(ch["pad"]):
            pan = -0.38 + p_idx * 0.25
            rh = synth_felt_rhodes(p_freq, bar_sec * 0.94, BGM_SR, rng, tine_amount=0.22)
            jitter = rng.uniform(-0.004, 0.008)
            add_mono_event(mix, rh, t0 + 0.02 * p_idx + jitter, 0.145, pan, BGM_SR, wrap=True)

        # Walking upright pizzicato bass (human phrasing with space)
        b1 = synth_upright_bass(ch["bass"], beat * 1.4, BGM_SR, rng)
        add_mono_event(mix, b1, t0 + rng.uniform(-0.003, 0.004), 0.56, -0.06, BGM_SR, wrap=True)

        b2 = synth_upright_bass(ch["bass5"], beat * 0.95, BGM_SR, rng)
        add_mono_event(mix, b2, t0 + beat * 2.5 + rng.uniform(-0.004, 0.005), 0.41, -0.08, BGM_SR, wrap=True)

        if bar % 2 == 1:
            b3 = synth_upright_bass(ch["bass"] * 1.12246, beat * 0.6, BGM_SR, rng)
            add_mono_event(mix, b3, t0 + beat * 3.5 + rng.uniform(-0.003, 0.004), 0.34, -0.04, BGM_SR, wrap=True)

        # Fingerpicked nylon guitar pattern with breathing rests
        pick_pattern = [
            (0.00, 0, 0.28),
            (0.50, 2, 0.22),
            (1.00, 3, 0.25),
            (1.50, 1, 0.19),
            (2.25, 4, 0.26),
            (2.75, 2, 0.21),
            (3.25, 3, 0.23),
        ]
        for b_off, str_idx, g_amp in pick_pattern:
            if b_off == 3.25 and bar in (3, 7):
                # Open breath on beat 4 of phrase endings
                continue
            g_freq = ch["gtr"][str_idx]
            g_note = synth_nylon_guitar(g_freq, 1.35, BGM_SR, rng, brightness=0.58)
            pan = -0.28 if str_idx % 2 == 0 else 0.22
            human = rng.uniform(-0.005, 0.006)
            add_mono_event(mix, g_note, t0 + b_off * beat + human, g_amp * rng.uniform(0.92, 1.06), pan, BGM_SR, wrap=True)

        # Gentle acoustic pocket percussion entering gradually (soft kick always sparse, brush in bars 4-7)
        add_mono_event(mix, kick, t0 + 0.003, 0.22, 0.0, BGM_SR, wrap=True)
        add_mono_event(mix, kick, t0 + beat * 2.5 + 0.005, 0.15, 0.0, BGM_SR, wrap=True)
        if bar >= 2:
            add_mono_event(mix, rim, t0 + beat * 3.0 + rng.uniform(-0.003, 0.004), 0.085, 0.36, BGM_SR, wrap=True)
        if bar >= 4:
            for e_step in range(8):
                accent = 1.0 if e_step % 2 == 0 else 0.45
                sh = synth_brushed_shaker(BGM_SR, rng, accent=accent)
                swing = 0.026 if e_step % 2 == 1 else 0.0
                add_mono_event(mix, sh, t0 + e_step * (beat * 0.5) + swing + rng.uniform(-0.003, 0.003), 0.095 * accent, 0.42, BGM_SR, wrap=True)

    # Acoustic fingerpicked nylon lead + gentle high-octave echoes across bars 0-7
    melody = [
        # Bar 1 beat 1.5 soft opening answer
        (0.00 * bar_sec + beat * 1.5, 659.25, 1.30, "guitar", 0.24),
        (0.00 * bar_sec + beat * 2.25, 587.33, 1.15, "guitar", 0.21),
        (0.00 * bar_sec + beat * 3.0, 523.25, 1.50, "guitar", 0.25),
        # Phrase B (bars 3-4)
        (2.0 * bar_sec + beat * 0.5, 698.46, 1.25, "guitar", 0.25),
        (2.0 * bar_sec + beat * 1.25, 659.25, 1.00, "guitar", 0.21),
        (2.0 * bar_sec + beat * 2.0, 587.33, 1.40, "guitar", 0.26),
        (3.0 * bar_sec + beat * 1.0, 523.25, 1.15, "kalimba", 0.16),
        (3.0 * bar_sec + beat * 2.0, 440.00, 1.55, "guitar", 0.24),
        # Phrase C (bars 5-8)
        (4.0 * bar_sec + beat * 0.75, 587.33, 1.10, "guitar", 0.24),
        (4.0 * bar_sec + beat * 1.5, 659.25, 1.05, "guitar", 0.23),
        (4.0 * bar_sec + beat * 2.5, 698.46, 1.45, "guitar", 0.27),
        (5.0 * bar_sec + beat * 1.5, 783.99, 1.35, "guitar", 0.25),
        (5.0 * bar_sec + beat * 2.75, 698.46, 1.15, "kalimba", 0.15),
        (6.0 * bar_sec + beat * 1.0, 659.25, 1.35, "guitar", 0.25),
        (6.0 * bar_sec + beat * 2.5, 587.33, 1.20, "guitar", 0.21),
        (7.0 * bar_sec + beat * 1.5, 523.25, 1.30, "guitar", 0.22),
        (7.0 * bar_sec + beat * 2.75, 587.33, 1.15, "kalimba", 0.14),
    ]
    for sec, freq, dur, inst, amp in melody:
        note = (
            synth_nylon_guitar(freq, dur, BGM_SR, rng, brightness=0.72)
            if inst == "guitar"
            else synth_kalimba(freq, dur, BGM_SR, rng)
        )
        add_mono_event(mix, note, sec + rng.uniform(-0.004, 0.004), amp, 0.14, BGM_SR, wrap=True)

    verbed = apply_stereo_room_reverb(mix, BGM_SR, wet=0.23, rt_scale=1.08, wrap=True)
    return master_track(verbed, BGM_SR, target_peak=0.84, warmth_drive=1.12)


# ===========================================================================
# BGM Track 2: Focused Kinetic Puzzle Groove (Gameplay, G Dorian, 118 BPM)
# ===========================================================================
def synth_bgm_play() -> np.ndarray:
    rng = np.random.default_rng(209715)
    bpm = 118.0
    beat = 60.0 / bpm
    sixteenth = beat / 4.0
    bar_sec = beat * 4.0
    total_bars = 16
    total_sec = total_bars * bar_sec  # ~32.542s
    n_samples = int(round(total_sec * BGM_SR))
    mix = np.zeros((2, n_samples), dtype=np.float64)

    def swing_offset(step_16: int) -> float:
        # Subtle 56% 16th-note swing pocket
        return sixteenth * 0.24 if (step_16 % 2 == 1) else 0.0

    # A section (bars 0-7, 12-15): Gm9 -> C13 -> Ebmaj7 -> D7alt
    # B section (bars 8-11): Cm9 -> F13 -> Bbmaj7 -> A7sus4/D
    chord_a = [
        {"bass": [98.0, 146.83, 116.54], "voicing": [293.66, 349.23, 392.0, 440.0], "arp": [293.66, 349.23, 440.0, 466.16]},
        {"bass": [130.81, 98.0, 146.83], "voicing": [293.66, 329.63, 392.0, 440.0], "arp": [261.63, 329.63, 392.0, 440.0]},
        {"bass": [155.56, 116.54, 130.81], "voicing": [293.66, 349.23, 392.0, 466.16], "arp": [311.13, 392.0, 466.16, 587.33]},
        {"bass": [146.83, 110.0, 130.81], "voicing": [261.63, 329.63, 392.0, 440.0], "arp": [293.66, 349.23, 392.0, 523.25]},
    ]
    chord_b = [
        {"bass": [130.81, 98.0, 116.54], "voicing": [293.66, 311.13, 349.23, 466.16], "arp": [261.63, 311.13, 392.0, 587.33]},
        {"bass": [87.31, 130.81, 116.54], "voicing": [293.66, 329.63, 392.0, 440.0], "arp": [261.63, 349.23, 440.0, 523.25]},
        {"bass": [116.54, 87.31, 98.0], "voicing": [261.63, 293.66, 349.23, 440.0], "arp": [233.08, 293.66, 349.23, 440.0]},
        {"bass": [110.0, 146.83, 164.81], "voicing": [261.63, 293.66, 329.63, 440.0], "arp": [220.0, 293.66, 329.63, 440.0]},
    ]

    kick = synth_felt_kick(BGM_SR, rng)
    rim_lo = synth_rim_clave(BGM_SR, rng, pitch_mul=0.95)
    rim_hi = synth_rim_clave(BGM_SR, rng, pitch_mul=1.18)

    for bar in range(total_bars):
        in_b = 8 <= bar < 12
        ch = chord_b[bar - 8] if in_b else chord_a[bar % 4]
        t0 = bar * bar_sec

        # Strong immediate Bar-1 acoustic kick + rim groove (so pressing Play feels alive right away!)
        kick_steps = [0, 6, 10] if bar % 2 == 0 else [0, 3, 6, 10, 14]
        for st in kick_steps:
            amp = 0.44 if st == 0 else 0.32
            add_mono_event(mix, kick, t0 + st * sixteenth + swing_offset(st), amp, 0.0, BGM_SR, wrap=True)

        # Wooden rim backbeat on 2 and 4 + crisp 16th ghost note
        add_mono_event(mix, rim_lo, t0 + 4 * sixteenth, 0.22, 0.24, BGM_SR, wrap=True)
        add_mono_event(mix, rim_lo, t0 + 12 * sixteenth, 0.24, 0.24, BGM_SR, wrap=True)
        if bar % 2 == 1:
            add_mono_event(mix, rim_hi, t0 + 14 * sixteenth + swing_offset(14), 0.13, -0.26, BGM_SR, wrap=True)

        # Brushed shaker: light on bars 0-3, fuller forward motion on bars 4-15
        shaker_step = 2 if bar < 4 else 1
        for st in range(0, 16, shaker_step):
            is_down = (st % 4 == 0)
            accent = 0.85 if is_down else (0.55 if st % 2 == 0 else 0.3)
            sh = synth_brushed_shaker(BGM_SR, rng, accent=accent)
            add_mono_event(
                mix,
                sh,
                t0 + st * sixteenth + swing_offset(st) + rng.uniform(-0.002, 0.002),
                (0.08 if bar < 4 else 0.115) * accent,
                -0.36 if st % 4 < 2 else 0.38,
                BGM_SR,
                wrap=True,
            )

        # Syncopated upright bass pocket
        bass_hits = [
            (0, ch["bass"][0], 0.56, 0.55),
            (3, ch["bass"][1], 0.34, 0.38),
            (6, ch["bass"][0], 0.48, 0.52),
            (10, ch["bass"][2], 0.44, 0.45),
            (13, ch["bass"][1], 0.36, 0.36),
        ]
        for st, bf, dur_s, amp in bass_hits:
            b_note = synth_upright_bass(bf, dur_s, BGM_SR, rng)
            add_mono_event(
                mix,
                b_note,
                t0 + st * sixteenth + swing_offset(st) + rng.uniform(-0.002, 0.002),
                amp,
                -0.05,
                BGM_SR,
                wrap=True,
            )

        # Rosewood marimba syncopated rhythmic motif (varies cleanly between bars)
        marimba_pattern = (
            [(0, 0, 0.25), (3, 1, 0.20), (6, 2, 0.23), (9, 3, 0.22), (12, 1, 0.20), (14, 2, 0.21)]
            if not in_b
            else [(0, 3, 0.24), (2, 2, 0.18), (5, 1, 0.21), (8, 0, 0.22), (11, 2, 0.21), (14, 3, 0.23)]
        )
        for st, arp_idx, amp in marimba_pattern:
            mf = ch["arp"][arp_idx]
            m_note = synth_marimba(mf, 0.38, BGM_SR, rng)
            pan = -0.32 + (arp_idx * 0.21)
            add_mono_event(
                mix,
                m_note,
                t0 + st * sixteenth + swing_offset(st) + rng.uniform(-0.003, 0.003),
                amp * rng.uniform(0.94, 1.07),
                pan,
                BGM_SR,
                wrap=True,
            )

        # Offbeat nylon guitar rhythmic stabs & warm chord glue (entering from bar 4, and light chop in bar 0-3)
        stab_steps = [4, 11] if bar < 4 else [4, 7, 11, 14]
        for st in stab_steps:
            for v_idx, vf in enumerate(ch["voicing"][1:]):
                g_note = synth_nylon_guitar(vf, 0.42 if st == 4 else 0.28, BGM_SR, rng, brightness=0.66)
                pan = 0.18 + v_idx * 0.12
                add_mono_event(
                    mix,
                    g_note,
                    t0 + st * sixteenth + swing_offset(st) + v_idx * 0.011,
                    0.125 if bar < 4 else 0.145,
                    pan,
                    BGM_SR,
                    wrap=True,
                )

        # Warm Rhodes pad stab on bar downbeat of phrase beginnings
        if bar % 2 == 0:
            for p_idx, pf in enumerate(ch["voicing"][:3]):
                rh = synth_felt_rhodes(pf, bar_sec * 1.25, BGM_SR, rng, tine_amount=0.32)
                add_mono_event(mix, rh, t0 + 0.012 * p_idx, 0.105 if not in_b else 0.125, -0.3 + p_idx * 0.3, BGM_SR, wrap=True)

        # Catchy Kalimba hook (bars 2-3, 6-7, B-section bars 8-11, and final build bars 14-15)
        hook_notes: list[tuple[int, float, float]] = []
        if bar in (0, 1):
            hook_notes = [(0, 587.33, 0.14), (6, 698.46, 0.15), (10, 783.99, 0.17)] if bar == 0 else [(2, 880.0, 0.15), (6, 783.99, 0.16), (12, 698.46, 0.15)]
        elif bar in (2, 6, 14):
            hook_notes = [(0, 783.99, 0.19), (3, 698.46, 0.16), (6, 587.33, 0.18), (10, 698.46, 0.17), (14, 783.99, 0.19)]
        elif bar in (3, 7, 15):
            hook_notes = [(0, 880.00, 0.20), (4, 783.99, 0.17), (8, 698.46, 0.18), (12, 659.25, 0.17)]
        elif bar == 8:
            hook_notes = [(0, 932.33, 0.19), (4, 783.99, 0.16), (8, 698.46, 0.17), (12, 587.33, 0.16)]
        elif bar == 9:
            hook_notes = [(0, 698.46, 0.18), (3, 783.99, 0.17), (8, 880.00, 0.20), (12, 932.33, 0.19)]
        elif bar == 10:
            hook_notes = [(0, 1046.50, 0.21), (4, 932.33, 0.18), (8, 880.00, 0.18), (12, 783.99, 0.17)]
        elif bar == 11:
            hook_notes = [(0, 880.00, 0.20), (4, 783.99, 0.17), (8, 698.46, 0.18), (12, 659.25, 0.19)]

        for st, kf, amp in hook_notes:
            kn = synth_kalimba(kf, 0.55, BGM_SR, rng)
            add_mono_event(mix, kn, t0 + st * sixteenth + swing_offset(st), amp, -0.15, BGM_SR, wrap=True)

    verbed = apply_stereo_room_reverb(mix, BGM_SR, wet=0.17, rt_scale=0.92, wrap=True)
    return master_track(verbed, BGM_SR, target_peak=0.86, warmth_drive=1.18)


# ===========================================================================
# 10 Tactile Acoustic & Mechanical Foley SFX (Stereo 44100 Hz)
# ===========================================================================
def synth_sfx_start() -> np.ndarray:
    rng = np.random.default_rng(11)
    mix = np.zeros((2, int(0.76 * SFX_SR)), dtype=np.float64)
    # Crisply sprung brass latch click + ascending fifth nylon/marimba chord
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=1.35), 0.0, 0.42, -0.1, SFX_SR)
    add_mono_event(mix, synth_nylon_guitar(392.0, 0.56, SFX_SR, rng, brightness=0.74), 0.014, 0.58, -0.18, SFX_SR)
    add_mono_event(mix, synth_marimba(587.33, 0.44, SFX_SR, rng), 0.055, 0.54, 0.16, SFX_SR)
    add_mono_event(mix, synth_kalimba(783.99, 0.46, SFX_SR, rng), 0.095, 0.34, 0.22, SFX_SR)
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.14), SFX_SR, target_peak=0.88, end_fade_sec=0.06)


def synth_sfx_rope_tick() -> np.ndarray:
    """Organic wooden pulley pawl click + brief hemp fiber brush (warm, tactile, non-beepy)."""
    rng = np.random.default_rng(22)
    n = int(0.054 * SFX_SR)
    t = np.arange(n, dtype=np.float64) / SFX_SR
    pawl = (
        np.sin(2.0 * math.pi * 520.0 * t) * np.exp(-175.0 * t) * 0.48
        + np.sin(2.0 * math.pi * 1120.0 * t) * np.exp(-240.0 * t) * 0.38
    )
    rope_brush = fft_bandpass(rng.standard_normal(n), 450.0, 2600.0, SFX_SR) * np.exp(-140.0 * t) * 0.34
    mono = (pawl + rope_brush) * np.minimum(1.0, t / 0.0012)
    mono = body_resonate(mono, [(240.0, 140.0, 0.12), (480.0, 180.0, 0.07)], SFX_SR, dry=0.8)
    mix = np.zeros((2, n), dtype=np.float64)
    add_mono_event(mix, mono, 0.0, 1.0, 0.0, SFX_SR)
    verbed = apply_stereo_room_reverb(mix, SFX_SR, wet=0.08, rt_scale=0.6)
    return master_track(verbed, SFX_SR, target_peak=0.84, end_fade_sec=0.010)


def synth_sfx_button() -> np.ndarray:
    """Clean mechanical hardwood keycap press (~46ms)."""
    rng = np.random.default_rng(33)
    n = int(0.048 * SFX_SR)
    t = np.arange(n, dtype=np.float64) / SFX_SR
    thock = (
        np.sin(2.0 * math.pi * 340.0 * t * np.exp(-12.0 * t)) * np.exp(-160.0 * t) * 0.56
        + np.sin(2.0 * math.pi * 880.0 * t) * np.exp(-280.0 * t) * 0.34
    )
    tap_noise = fft_bandpass(rng.standard_normal(n), 700.0, 3400.0, SFX_SR) * np.exp(-320.0 * t) * 0.26
    mono = (thock + tap_noise) * np.minimum(1.0, t / 0.0008)
    mix = np.zeros((2, n), dtype=np.float64)
    add_mono_event(mix, mono, 0.0, 1.0, 0.0, SFX_SR)
    verbed = apply_stereo_room_reverb(mix, SFX_SR, wet=0.07, rt_scale=0.55)
    return master_track(verbed, SFX_SR, target_peak=0.82, end_fade_sec=0.010)


def synth_sfx_align() -> np.ndarray:
    """Wood detent lock-in + sweet single kalimba harmonic."""
    rng = np.random.default_rng(44)
    mix = np.zeros((2, int(0.34 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=1.15), 0.0, 0.36, -0.08, SFX_SR)
    add_mono_event(mix, synth_kalimba(783.99, 0.28, SFX_SR, rng), 0.004, 0.72, 0.08, SFX_SR)
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.14), SFX_SR, target_peak=0.86, end_fade_sec=0.05)


def synth_sfx_clear() -> np.ndarray:
    """Crisp latch release + warm rosewood marimba & nylon guitar triad."""
    rng = np.random.default_rng(55)
    mix = np.zeros((2, int(0.64 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=1.08), 0.0, 0.34, 0.0, SFX_SR)
    notes = [(0.005, 587.33, -0.18), (0.045, 739.99, 0.04), (0.085, 880.00, 0.20)]
    for sec, f, pan in notes:
        add_mono_event(mix, synth_marimba(f, 0.38, SFX_SR, rng), sec, 0.56, pan, SFX_SR)
        add_mono_event(mix, synth_nylon_guitar(f * 0.5, 0.44, SFX_SR, rng, brightness=0.72), sec + 0.004, 0.28, -pan, SFX_SR)
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.16), SFX_SR, target_peak=0.88, end_fade_sec=0.06)


def synth_sfx_perfect() -> np.ndarray:
    """Crisp clear chord + shimmering upper kalimba/Rhodes harmonic bloom."""
    rng = np.random.default_rng(66)
    mix = np.zeros((2, int(0.78 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=1.22), 0.0, 0.32, 0.0, SFX_SR)
    arp = [(0.005, 587.33, -0.25), (0.042, 739.99, -0.05), (0.079, 880.00, 0.14), (0.116, 1174.66, 0.30)]
    for idx, (sec, f, pan) in enumerate(arp):
        add_mono_event(mix, synth_marimba(f, 0.42, SFX_SR, rng), sec, 0.48, pan, SFX_SR)
        add_mono_event(mix, synth_kalimba(f, 0.48, SFX_SR, rng), sec + 0.006, 0.42 if idx < 3 else 0.56, -pan * 0.6, SFX_SR)
    add_mono_event(mix, synth_felt_rhodes(1174.66, 0.48, SFX_SR, rng, tine_amount=0.45), 0.12, 0.22, 0.0, SFX_SR)
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.18), SFX_SR, target_peak=0.90, end_fade_sec=0.07)


def synth_sfx_miss() -> np.ndarray:
    """Grounded weighted wood thud + short muted upright bass plunk (tactile & musical)."""
    rng = np.random.default_rng(77)
    mix = np.zeros((2, int(0.48 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_felt_kick(SFX_SR, rng), 0.0, 0.64, 0.0, SFX_SR)
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=0.68), 0.002, 0.34, 0.05, SFX_SR)
    add_mono_event(mix, synth_upright_bass(110.0, 0.22, SFX_SR, rng), 0.006, 0.40, -0.1, SFX_SR)
    add_mono_event(mix, synth_upright_bass(92.50, 0.28, SFX_SR, rng), 0.075, 0.38, 0.1, SFX_SR)
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.12), SFX_SR, target_peak=0.80, end_fade_sec=0.06)


def synth_sfx_urgent() -> np.ndarray:
    """Authentic mechanical watchmaker escapement double-tick (~60ms)."""
    rng = np.random.default_rng(88)
    n = int(0.062 * SFX_SR)
    t = np.arange(n, dtype=np.float64) / SFX_SR
    c1 = np.sin(2.0 * math.pi * 1680.0 * t) * np.exp(-380.0 * t) * 0.55
    t2 = np.maximum(0.0, t - 0.015)
    c2 = np.where(t >= 0.015, np.sin(2.0 * math.pi * 1240.0 * t2) * np.exp(-320.0 * t2) * 0.48, 0.0)
    snap = fft_bandpass(rng.standard_normal(n), 1500.0, 5800.0, SFX_SR) * (np.exp(-420.0 * t) + np.where(t >= 0.015, np.exp(-420.0 * t2) * 0.7, 0.0)) * 0.22
    mono = (c1 + c2 + snap) * np.minimum(1.0, t / 0.0008)
    mix = np.zeros((2, n), dtype=np.float64)
    add_mono_event(mix, mono, 0.0, 1.0, 0.05, SFX_SR)
    verbed = apply_stereo_room_reverb(mix, SFX_SR, wet=0.07, rt_scale=0.55)
    return master_track(verbed, SFX_SR, target_peak=0.84, end_fade_sec=0.010)


def synth_sfx_game_over() -> np.ndarray:
    """Gentle winding-down acoustic cadence (soft nylon + warm Rhodes settling chord)."""
    rng = np.random.default_rng(99)
    mix = np.zeros((2, int(1.25 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_felt_kick(SFX_SR, rng), 0.0, 0.42, 0.0, SFX_SR)
    cadence = [(0.02, 349.23, -0.2), (0.14, 329.63, 0.0), (0.26, 293.66, 0.18)]
    for sec, f, pan in cadence:
        add_mono_event(mix, synth_nylon_guitar(f, 0.72, SFX_SR, rng, brightness=0.48), sec, 0.46, pan, SFX_SR)
    # Warm Dm9 final landing chord
    for idx, f in enumerate((146.83, 220.0, 261.63, 329.63)):
        add_mono_event(
            mix,
            synth_felt_rhodes(f, 0.78, SFX_SR, rng, tine_amount=0.2),
            0.28 + idx * 0.018,
            0.26,
            -0.3 + idx * 0.2,
            SFX_SR,
        )
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.22), SFX_SR, target_peak=0.86, end_fade_sec=0.09)


def synth_sfx_new_best() -> np.ndarray:
    """Celebratory organic fanfare (swept nylon guitar + rosewood marimba + Rhodes maj9)."""
    rng = np.random.default_rng(111)
    mix = np.zeros((2, int(1.45 * SFX_SR)), dtype=np.float64)
    add_mono_event(mix, synth_rim_clave(SFX_SR, rng, pitch_mul=1.2), 0.0, 0.30, 0.0, SFX_SR)
    fanfare = [
        (0.01, 293.66, -0.35),
        (0.07, 440.00, -0.20),
        (0.13, 554.37, -0.05),
        (0.19, 659.25, 0.12),
        (0.26, 880.00, 0.28),
        (0.35, 1174.66, 0.0),
    ]
    for sec, f, pan in fanfare:
        add_mono_event(mix, synth_nylon_guitar(f, 0.72, SFX_SR, rng, brightness=0.74), sec, 0.32, pan, SFX_SR)
        add_mono_event(mix, synth_marimba(f, 0.54, SFX_SR, rng), sec + 0.006, 0.36, -pan * 0.7, SFX_SR)
        if f >= 554.0:
            add_mono_event(mix, synth_kalimba(f, 0.64, SFX_SR, rng), sec + 0.012, 0.26, pan * 0.5, SFX_SR)
    for idx, f in enumerate((293.66, 440.0, 554.37, 659.25)):
        add_mono_event(
            mix,
            synth_felt_rhodes(f, 0.88, SFX_SR, rng, tine_amount=0.35),
            0.34 + idx * 0.014,
            0.24,
            -0.3 + idx * 0.2,
            SFX_SR,
        )
    return master_track(apply_stereo_room_reverb(mix, SFX_SR, wet=0.22), SFX_SR, target_peak=0.90, end_fade_sec=0.10)


def main() -> None:
    obsolete = AUDIO_DIR / "bgm-loop.wav"
    if obsolete.exists():
        obsolete.unlink()

    outputs = [
        ("start.wav", synth_sfx_start(), SFX_SR),
        ("rope-tick.wav", synth_sfx_rope_tick(), SFX_SR),
        ("button.wav", synth_sfx_button(), SFX_SR),
        ("align.wav", synth_sfx_align(), SFX_SR),
        ("clear.wav", synth_sfx_clear(), SFX_SR),
        ("perfect.wav", synth_sfx_perfect(), SFX_SR),
        ("miss.wav", synth_sfx_miss(), SFX_SR),
        ("tick-urgent.wav", synth_sfx_urgent(), SFX_SR),
        ("game-over.wav", synth_sfx_game_over(), SFX_SR),
        ("new-best.wav", synth_sfx_new_best(), SFX_SR),
        ("bgm-menu.wav", synth_bgm_menu(), BGM_SR),
        ("bgm-play.wav", synth_bgm_play(), BGM_SR),
    ]

    for filename, buf, sr in outputs:
        out_path = AUDIO_DIR / filename
        write_stereo_wav(out_path, buf, sr)
        dur = buf.shape[1] / sr
        rms = float(np.sqrt(np.mean(buf * buf)))
        peak = float(np.max(np.abs(buf)))
        print(f"wrote {filename:<16} {sr}Hz stereo {dur:6.3f}s peak={peak:.3f} rms={rms:.3f}")


if __name__ == "__main__":
    main()
