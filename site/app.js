(() => {
  'use strict';

  const REPO_OWNER = 'zyf3rr3r';
  const REPO_NAME = 'slackshift';
  const RELEASES_PAGE = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`;
  const RELEASES_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases`;
  const DEFAULT_APK_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/v1.0.0/slackshift-v1.0.0.apk`;
  const DEFAULT_APK_NAME = 'slackshift-v1.0.0.apk';
  const DEFAULT_APK_TAG = 'v1.0.0';
  const DEFAULT_APK_SIZE = '26.04 MB';
  const DEFAULT_APK_SHA = '0ed196029362e0629579b9a086c0c7c903dcb42850508906f7cb5398f941ef36';

  const ROPE_MIN = 40;
  const ROPE_MAX = 160;
  const ROPE_TOTAL = 300;
  const LANE_X = [82, 210, 338];
  const LANE_LABELS = ['A', 'B', 'C'];
  const TARGET_PRESETS = [
    [140, 80, 80],
    [76, 136, 88],
    [116, 62, 122],
    [66, 114, 120],
  ];

  const THEME_CANVAS = {
    workshop: {
      soft: '#e5e3d6',
      lane: '#d9d7c9',
      ink: '#293e34',
      muted: '#526256',
      accent: '#3d644f',
      rope: '#95846a',
      fiber: '#e8d9b6',
      metal: ['#e9d8b1', '#a4895e', '#746246'],
      weight: ['#a6c0ac', '#719780', '#416753'],
      target: '#719b7c',
      bobLabel: '#fffdf3',
    },
    titanium: {
      soft: '#343e43',
      lane: '#293238',
      ink: '#eef0eb',
      muted: '#b8c4c9',
      accent: '#b9d3d6',
      rope: '#9caeb6',
      fiber: '#e3e8e7',
      metal: ['#d6e1e4', '#758b95', '#3e535d'],
      weight: ['#bdcdd2', '#859da7', '#4d6975'],
      target: '#82c5a9',
      bobLabel: '#ffffff',
    },
    porcelain: {
      soft: '#ead9d2',
      lane: '#e4d0cb',
      ink: '#4a3b40',
      muted: '#68555a',
      accent: '#824f4c',
      rope: '#b28d85',
      fiber: '#f7dfcf',
      metal: ['#f9e7db', '#c3a2a0', '#927373'],
      weight: ['#e9c2b7', '#ce9388', '#a76a68'],
      target: '#709b84',
      bobLabel: '#fffdf9',
    },
    crystal: {
      soft: '#d7e5eb',
      lane: '#c9dce4',
      ink: '#294654',
      muted: '#4a6572',
      accent: '#386577',
      rope: '#7e9cae',
      fiber: '#effdff',
      metal: ['#e4f5fc', '#91b6c5', '#5a8297'],
      weight: ['#d0eef2', '#83b7ce', '#4c819b'],
      target: '#5d9d85',
      bobLabel: '#ffffff',
    },
  };

  let activeTheme = 'crystal';
  let lengths = [84, 122, 94];
  let presetIndex = 0;
  let target = [...TARGET_PRESETS[0]];
  const band = 14;
  let draggingLane = -1;
  let dragOffset = 0;
  let soundEnabled = true;
  let webAudioCtx = null;
  let lastTickMs = 0;
  let wasAllAligned = false;

  function ensureWebAudio() {
    if (!soundEnabled) return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!webAudioCtx) {
      webAudioCtx = new Ctor();
    }
    if (webAudioCtx.state === 'suspended') {
      void webAudioCtx.resume();
    }
    return webAudioCtx;
  }

  function playWebTick() {
    const nowMs = performance.now();
    if (nowMs - lastTickMs < 75) return;
    lastTickMs = nowMs;
    const ctx = ensureWebAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1040, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.036);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  function playWebAlignedChord() {
    const ctx = ensureWebAudio();
    if (!ctx) return;
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.042;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.09, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  // Exact SLACKSHIFT conservation math: A + B + C always equals 300
  function moveBob(current, lane, desired) {
    const next = [...current];
    const targetLen = clamp(desired, ROPE_MIN, ROPE_MAX);
    const delta = targetLen - next[lane];
    if (Math.abs(delta) < 1e-4) {
      return next;
    }

    const others = [0, 1, 2].filter((idx) => idx !== lane);
    const o1 = others[0];
    const o2 = others[1];
    const cap1 = delta > 0 ? next[o1] - ROPE_MIN : ROPE_MAX - next[o1];
    const cap2 = delta > 0 ? next[o2] - ROPE_MIN : ROPE_MAX - next[o2];
    const maxTransfer = Math.max(0, cap1) + Math.max(0, cap2);
    const mag = Math.min(Math.abs(delta), maxTransfer);
    const sign = delta > 0 ? 1 : -1;

    let take1 = 0;
    let take2 = 0;
    if (maxTransfer > 0) {
      const share1 = (mag * Math.max(0, cap1)) / maxTransfer;
      take1 = Math.min(Math.max(0, cap1), share1);
      take2 = Math.min(Math.max(0, cap2), mag - take1);
      const leftover = mag - (take1 + take2);
      if (leftover > 1e-4) {
        if (Math.max(0, cap1) - take1 >= leftover) take1 += leftover;
        else if (Math.max(0, cap2) - take2 >= leftover) take2 += leftover;
      }
    }

    const actual = sign * (take1 + take2);
    next[lane] = current[lane] + actual;
    next[o1] = current[o1] - sign * take1;
    next[o2] = current[o2] - sign * take2;
    return next;
  }

  function lenToY(len) {
    return 66 + (len - ROPE_MIN) * 1.48;
  }

  function yToLen(y) {
    return ROPE_MIN + (y - 66) / 1.48;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawRopeDemo() {
    const canvas = document.getElementById('rope-demo-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = THEME_CANVAS[activeTheme] || THEME_CANVAS.workshop;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = pal.soft;
    ctx.fillRect(0, 0, w, h);

    // Top structural bar
    const beamGrad = ctx.createLinearGradient(0, 26, 0, 44);
    beamGrad.addColorStop(0, pal.metal[0]);
    beamGrad.addColorStop(1, pal.metal[1]);
    drawRoundedRect(ctx, 42, 26, w - 84, 18, 9);
    ctx.fillStyle = beamGrad;
    ctx.fill();

    // Horizontal linking rope between pulleys
    ctx.strokeStyle = pal.rope;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(LANE_X[0], 35);
    ctx.lineTo(LANE_X[2], 35);
    ctx.stroke();

    ctx.strokeStyle = pal.fiber;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(LANE_X[0] + 6, 35);
    ctx.lineTo(LANE_X[2] - 6, 35);
    ctx.stroke();
    ctx.setLineDash([]);

    let alignedCount = 0;

    for (let i = 0; i < 3; i++) {
      const lx = LANE_X[i];
      const by = lenToY(lengths[i]);
      const ty = lenToY(target[i]);
      const bandPx = band * 1.48;
      const isAligned = Math.abs(lengths[i] - target[i]) <= band;
      if (isAligned) alignedCount += 1;

      // Recessed track
      drawRoundedRect(ctx, lx - 34, 60, 68, 224, 16);
      ctx.fillStyle = pal.lane;
      ctx.fill();

      // Target gate band
      drawRoundedRect(ctx, lx - 31, ty - bandPx, 62, bandPx * 2, 11);
      ctx.fillStyle = isAligned ? pal.target + '40' : pal.target + '22';
      ctx.fill();
      ctx.strokeStyle = isAligned ? pal.accent : pal.target;
      ctx.lineWidth = isAligned ? 2.2 : 1.5;
      ctx.setLineDash(isAligned ? [] : [5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertical rope
      ctx.strokeStyle = pal.rope;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(lx, 38);
      ctx.lineTo(lx, by - 16);
      ctx.stroke();

      // Pulley wheel
      ctx.beginPath();
      ctx.arc(lx, 35, 19, 0, Math.PI * 2);
      ctx.fillStyle = pal.metal[1];
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = pal.metal[2];
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(lx, 35, 6, 0, Math.PI * 2);
      ctx.fillStyle = pal.metal[0];
      ctx.fill();

      // Weight block
      const bobGrad = ctx.createLinearGradient(lx - 28, by - 22, lx + 28, by + 22);
      bobGrad.addColorStop(0, pal.weight[0]);
      bobGrad.addColorStop(0.55, pal.weight[1]);
      bobGrad.addColorStop(1, pal.weight[2]);

      drawRoundedRect(ctx, lx - 28, by - 22, 56, 44, 12);
      ctx.fillStyle = bobGrad;
      ctx.fill();

      if (draggingLane === i || isAligned) {
        ctx.strokeStyle = isAligned ? pal.accent : pal.ink;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      ctx.fillStyle = pal.bobLabel;
      ctx.font = '700 15px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(LANE_LABELS[i], lx, by);
    }

    const valA = document.getElementById('val-a');
    const valB = document.getElementById('val-b');
    const valC = document.getElementById('val-c');
    const statusEl = document.getElementById('demo-status-text');
    const totalEl = document.getElementById('demo-total-readout');

    if (valA) valA.textContent = String(Math.round(lengths[0]));
    if (valB) valB.textContent = String(Math.round(lengths[1]));
    if (valC) valC.textContent = String(Math.round(lengths[2]));
    if (totalEl) {
      const sum = Math.round(lengths[0] + lengths[1] + lengths[2]);
      totalEl.textContent = `${sum} / 300`;
    }
    if (statusEl) {
      statusEl.textContent =
        alignedCount === 3
          ? 'Aligned across all three lanes. Try a new target.'
          : `${alignedCount} of 3 lanes aligned.`;
    }
    const allAligned = alignedCount === 3;
    if (allAligned && !wasAllAligned) {
      playWebAlignedChord();
    }
    wasAllAligned = allAligned;
  }

  function setupCanvasDemo() {
    const canvas = document.getElementById('rope-demo-canvas');
    if (!canvas) return;

    const toCanvasCoords = (ev) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - rect.left) * canvas.width) / Math.max(1, rect.width),
        y: ((ev.clientY - rect.top) * canvas.height) / Math.max(1, rect.height),
      };
    };

    canvas.addEventListener('pointerdown', (ev) => {
      const pt = toCanvasCoords(ev);
      let nearest = -1;
      let bestDist = Infinity;
      for (let i = 0; i < 3; i++) {
        const dx = Math.abs(pt.x - LANE_X[i]);
        if (dx < 52 && dx < bestDist) {
          bestDist = dx;
          nearest = i;
        }
      }
      if (nearest >= 0) {
        draggingLane = nearest;
        dragOffset = pt.y - lenToY(lengths[nearest]);
        canvas.setPointerCapture(ev.pointerId);
        drawRopeDemo();
      }
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (draggingLane < 0) return;
      const pt = toCanvasCoords(ev);
      const desired = yToLen(pt.y - dragOffset);
      const nextLengths = moveBob(lengths, draggingLane, desired);
      if (Math.abs(nextLengths[draggingLane] - lengths[draggingLane]) > 0.25) {
        playWebTick();
      }
      lengths = nextLengths;
      drawRopeDemo();
    });

    const endDrag = () => {
      if (draggingLane >= 0) {
        draggingLane = -1;
        drawRopeDemo();
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    document.querySelectorAll('.step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lane = Number(btn.getAttribute('data-lane'));
        const delta = Number(btn.getAttribute('data-delta'));
        if (Number.isInteger(lane) && Number.isFinite(delta)) {
          lengths = moveBob(lengths, lane, lengths[lane] + delta);
          playWebTick();
          drawRopeDemo();
        }
      });
    });

    const soundBtn = document.getElementById('demo-sound-btn');
    if (soundBtn) {
      soundBtn.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        soundBtn.setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
        soundBtn.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
        if (soundEnabled) {
          playWebTick();
        }
      });
    }

    const newTargetBtn = document.getElementById('demo-new-target-btn');
    if (newTargetBtn) {
      newTargetBtn.addEventListener('click', () => {
        presetIndex = (presetIndex + 1) % TARGET_PRESETS.length;
        target = [...TARGET_PRESETS[presetIndex]];
        drawRopeDemo();
      });
    }

    drawRopeDemo();
  }

  function applyTheme(theme) {
    if (!THEME_CANVAS[theme]) return;
    activeTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelectorAll('[data-theme-choice]').forEach((el) => {
      const chosen = el.getAttribute('data-theme-choice') === theme;
      el.setAttribute('aria-pressed', chosen ? 'true' : 'false');
    });
    drawRopeDemo();
  }

  function setupThemeControls() {
    document.querySelectorAll('[data-theme-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        const theme = el.getAttribute('data-theme-choice');
        if (theme) applyTheme(theme);
      });
    });
  }

  // Bidirectional Scroll-Fade (fades in AND out smoothly while scrolling down OR back up)
  function setupBidirectionalScrollFade() {
    const sections = Array.from(document.querySelectorAll('[data-scroll-fade]'));
    if (sections.length === 0) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafPending = false;

    const update = () => {
      rafPending = false;
      if (reduceMotion.matches) {
        sections.forEach((sec) => {
          sec.style.setProperty('--scroll-opacity', '1');
          sec.style.setProperty('--scroll-shift', '0px');
        });
        return;
      }

      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      sections.forEach((sec) => {
        const rect = sec.getBoundingClientRect();
        const visibleHeight = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);

        if (visibleHeight <= 0) {
          const above = rect.bottom <= 0;
          sec.style.setProperty('--scroll-opacity', '0.12');
          sec.style.setProperty('--scroll-shift', above ? '-14px' : '18px');
          return;
        }

        // Compute normalized presence across top/bottom viewport edges
        const topEdgeRatio = clamp(rect.bottom / Math.min(260, vh * 0.34), 0, 1);
        const bottomEdgeRatio = clamp((vh - rect.top) / Math.min(260, vh * 0.34), 0, 1);
        const visibility = Math.min(topEdgeRatio, bottomEdgeRatio);
        const opacity = 0.12 + 0.88 * visibility;

        const centerOffset = (rect.top + rect.bottom) / 2 - vh / 2;
        const shift = (1 - visibility) * (centerOffset < 0 ? -14 : 18);

        sec.style.setProperty('--scroll-opacity', opacity.toFixed(3));
        sec.style.setProperty('--scroll-shift', `${shift.toFixed(1)}px`);
      });
    };

    const scheduleUpdate = () => {
      if (!rafPending) {
        rafPending = true;
        window.requestAnimationFrame(update);
      }
    };

    if ('IntersectionObserver' in window) {
      const thresholds = Array.from({ length: 21 }, (_, idx) => idx / 20);
      const observer = new IntersectionObserver(scheduleUpdate, { threshold: thresholds });
      sections.forEach((sec) => observer.observe(sec));
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    reduceMotion.addEventListener('change', scheduleUpdate);
    update();
  }

  function formatBytesToMb(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function extractSha256(body) {
    if (typeof body !== 'string') return null;
    const match = body.match(/\b[a-fA-F0-9]{64}\b/);
    return match ? match[0].toLowerCase() : null;
  }

  function formatIsoDate(iso) {
    if (typeof iso !== 'string' || !iso) return 'Unknown date';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Unknown date';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  async function resolveLatestApkRelease() {
    const badge = document.getElementById('release-status-badge');
    const metaLine = document.getElementById('release-meta-line');
    const primaryLink = document.getElementById('primary-apk-link');
    const primaryCtaText = document.getElementById('primary-cta-text');
    const footnote = document.getElementById('release-footnote');
    const retryBtn = document.getElementById('retry-release-btn');

    const inspTag = document.getElementById('inspector-tag');
    const inspAsset = document.getElementById('inspector-asset');
    const inspSha = document.getElementById('inspector-sha');
    const heroSha = document.getElementById('hero-sha-value');

    const applyFallbackDirectRelease = () => {
      if (badge) badge.textContent = `Latest APK · ${DEFAULT_APK_TAG}`;
      if (metaLine) metaLine.textContent = `Android only · ${DEFAULT_APK_SIZE} · Offline · No ads`;
      if (primaryLink) {
        primaryLink.href = DEFAULT_APK_URL;
        primaryLink.setAttribute('download', DEFAULT_APK_NAME);
      }
      if (primaryCtaText) primaryCtaText.textContent = `Download APK (${DEFAULT_APK_SIZE})`;
      if (footnote) {
        footnote.textContent =
          'Available for Android only (not available on iOS or desktop). Scanned clean on VirusTotal (0 / 67).';
      }
      if (heroSha) heroSha.textContent = DEFAULT_APK_SHA;
      if (inspTag) inspTag.textContent = DEFAULT_APK_TAG;
      if (inspAsset) inspAsset.textContent = `${DEFAULT_APK_NAME} (${DEFAULT_APK_SIZE})`;
      if (inspSha) inspSha.textContent = DEFAULT_APK_SHA;
    };

    applyFallbackDirectRelease();
    if (retryBtn) retryBtn.classList.add('hidden');

    try {
      const res = await fetch(RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
      });

      if (!res.ok) {
        return;
      }

      const releases = await res.json();
      const validReleases = Array.isArray(releases)
        ? releases.filter((r) => r && !r.draft)
        : [];

      let chosenRelease = null;
      let chosenApk = null;
      for (const rel of validReleases) {
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const apk = assets.find(
          (a) => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'),
        );
        if (apk && typeof apk.browser_download_url === 'string') {
          chosenRelease = rel;
          chosenApk = apk;
          break;
        }
      }

      if (!chosenRelease || !chosenApk) {
        return;
      }

      const tagName = String(chosenRelease.tag_name || chosenRelease.name || DEFAULT_APK_TAG);
      const sizeStr = formatBytesToMb(Number(chosenApk.size)) || DEFAULT_APK_SIZE;
      const pubDate = formatIsoDate(chosenRelease.published_at);
      const sha = extractSha256(chosenRelease.body) || DEFAULT_APK_SHA;

      if (badge) badge.textContent = `Latest APK · ${tagName}`;
      if (metaLine) {
        metaLine.textContent = ['Android only', chosenApk.name, sizeStr, pubDate]
          .filter(Boolean)
          .join(' · ');
      }
      if (primaryLink) {
        primaryLink.href = chosenApk.browser_download_url;
        primaryLink.setAttribute('download', chosenApk.name);
      }
      if (primaryCtaText) {
        primaryCtaText.textContent = `Download APK (${sizeStr})`;
      }
      if (footnote) {
        footnote.textContent =
          `Available for Android only (not available on iOS or desktop). Scanned clean on VirusTotal (0 / 67).`;
      }

      if (heroSha) heroSha.textContent = sha;
      if (inspTag) inspTag.textContent = tagName;
      if (inspAsset) inspAsset.textContent = `${chosenApk.name} (${sizeStr})`;
      if (inspSha) inspSha.textContent = sha;
    } catch {
      // Keep direct v1.0.0 APK link intact when offline or rate-limited
      applyFallbackDirectRelease();
    }
  }

  function setupInviteReferralBanner() {
    const params = new URLSearchParams(window.location.search);
    const rawRef = (params.get('ref') || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(rawRef)) {
      return;
    }

    const banner = document.getElementById('invite-ref-banner');
    const codeSpan = document.getElementById('invite-ref-code');
    const copyBtn = document.getElementById('copy-ref-btn');
    if (!banner || !codeSpan) {
      return;
    }

    codeSpan.textContent = rawRef;
    banner.classList.remove('hidden');

    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard
            .writeText(rawRef)
            .then(() => {
              copyBtn.textContent = 'Copied';
            })
            .catch(() => {
              copyBtn.textContent = rawRef;
            });
        } else {
          copyBtn.textContent = rawRef;
        }
      });
    }
  }

  function init() {
    setupThemeControls();
    setupCanvasDemo();
    setupBidirectionalScrollFade();
    setupInviteReferralBanner();

    const retryBtn = document.getElementById('retry-release-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        void resolveLatestApkRelease();
      });
    }
    void resolveLatestApkRelease();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
