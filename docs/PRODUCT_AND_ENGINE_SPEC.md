# SLACKSHIFT Native — Product, engine and design specification

**Product:** SLACKSHIFT / Everything is connected.  
**Reference:** approved SLACKSHIFT 2.0 — The Craft Update, supplied verbatim in `reference/slackshift-2.html` with actual screenshot.  
**Target:** standalone Android APK, offline after install; maintainable native React Native project suitable for future iOS support. Working product name; not trademark-cleared. Native version is a new port, not evidence of originality clearance.

## 1. Outcomes and scope
Preserve the interaction the owner liked: three coupled hanging weights share fixed rope length. Drag any lane vertically or drag either transfer strip horizontally to align all three with their respective zones when the countdown expires. The user previously achieved 72 deliveries, three misses, score 1799 in one 3:30 Normal run in Arcade Lab 03. This is one qualitative playtest, not a measured market forecast. The approved visual update (HTML 2.0) is the reference for parity. Do not change the difficulty ceiling or add novel mechanics in this milestone; log such opportunities for later experimental playtests.

Required screens: interactive home, mode selector, gameplay, three-step tutorial, pause, results, themes, settings, local records, reset confirmation. Android system back and lifecycle handling. No server, ads, account, tracking, purchases or network dependency. Native signed preview APK plus documented release AAB process. No publishing without owner approval.

## 2. Exact gameplay contract (derived from source)
All units are logical, never dp or pixels. Lengths are floating-point numbers. Keep full precision; round only for display. Initial lengths [100,100,100], sum 300, each in [40,160]. Mode Normal, Expert or Practice; initial score/clears/misses/combo/elapsed zero, three lives. Practice never consumes lives. New run uses a generated uint32 seed; expose seed injection for tests, not required in UI. Keep game RNG separate from particle/audio randomness.

Pair transfer is signed and conservative. For pair i,j with lengths a,b, given delta:
```
d = clamp(delta, max(40-a,b-160), min(160-a,b-40))
len[i] += d; len[j] -= d; return d
```
A direct bob drag uses exactly the asymmetric redistribution order in original (do not substitute a fairer allocator):
```
delta = clamp(target,40,160) - len[i]
j=(i+1)%3; k=(i+2)%3
d=movePair(i,j,delta/2)
d+=movePair(i,k,delta-d)
movePair(i,j,delta-d)
```
Return consumed rope amount for feedback if needed. Validate finite input and valid distinct indices at native boundaries. No rounding of state. Expected error in sums <1e-8 under stress; use tolerant comparisons in tests without altering game band rules.

Reference board W=360,H=510; lanes x=[67,180,293], bobY=91+2.02*length. Map touch points into logical coordinates via measured canvas rect and same aspect-fit transform used by rendering; subtract letterbox offsets. Select nearest lane on pointer down (not just bob hit). Store touch-to-bob offset so touching anywhere does not teleport the bob. Drag target=(localY-offset-91)/2.02. If optional strips enabled and logical y>=445: choose pair A/B if x<180 else B/C, transfer (currentX-lastX)*0.9. One active pointer, ignore secondary fingers; cancel on end, cancel, blur, pause, system back or orientation/size change. Do not reset pointer mid-run except intentional cancellation. Board updates should feel direct, not delayed by decorative spring animation. Native accessibility alternative: incremental pair +/- buttons or adjustable controls with explicit labels (equivalent conservation, same timer, no scoring advantage). Home demo uses same moveBob rule, initial [77,125,98], board 360x240 and y=64+0.85*length; demo does not count toward records.

### Deterministic targets and timing
Reference LCG: seed=(Math.imul(seed,1664525)+1013904223)>>>0; next=seed/4294967296. Range is linear interpolation. For each gate, difficulty `d=(mode==='expert'?3:0)+min(12,floor(clears/3))`. Begin target [100,100,100]; perform `2+floor(d/2)` operations: choose j=floor(rand()*3), k=(j+1)%3, movePair(target,j,k,lerp(-52-2*d,52+2*d,rand())). If every target is within strictly <12 of the current length, apply movePair(target,0,1,target[0]<105?35:-35). Preserve PRNG draw order. Band=max(6,21-1.05*d), period=max(1.75,4.35-0.18*d). Start at full period, gate increments. All three absolute errors <= band at deadline is success. No early clear, no snapping, no scoring from touching a zone. `quality=clamp(1-max(errors)/band,0,1)`.

Success increments clears then combo, points `10+Math.round(quality*10)+Math.min(10,combo-1)`. Perfect feedback if quality > 0.85, otherwise Clear. Miss increments misses, resets combo, decrements lives except Practice. At zero lives end immediately and do not generate another gate. Otherwise next gate uses updated clears and same current rope lengths, resets timer to full period. Keep band/timer fixed through each gate. Examples: first perfect=20; second perfect=21; 11th perfect=30; exact-band hit first combo=10. Normal cap after 36 clears: d=12, band=8.4, period=2.19s. Expert max d=15, band=6, period=1.75s. Practice difficulty formula same as Normal.

Reference animation loop caps dt at 0.05 seconds; pause/background excluded, next gate timer resets (no carry-over). Preserve observable boundary behavior and no double gate evaluation; use explicit lifecycle clock and frame clamp consistent with baseline, document any native timer differences and ask before changing. Native runtime should use monotonic clock, no wall-clock jumps; do not punish background time or call/notification interruptions. Pause clears active gesture; resume resets clock baseline. Handle Android back during gameplay as pause, then navigate safely. Measure active time only during playing. On teardown checkpoint once, no duplicate commit; distinguish crash recovery policy (owner approval if resuming a run). Use serialized storage writes and versioned schema.

### Onboarding
Untimed, no record writes. Start [100,100,100], target [140,80,80], band 8. Lesson 1 succeeds when A aligned. Lesson 2 target [100,60,140], succeeds when C aligned. Lesson 3 target [65,150,85], all aligned. Preserve lengths across lessons, clear drag after advance, success click, completion offers Normal play or Home. No auto-play or mandatory repeat. Tutorial skip accessible via home.

### Records/settings
Separate best normal/expert/practice; runs, retries, active seconds, clears, misses, longest run. Count start once; count retry on explicit restart/retry, commit finished/abandoned run once, tutorial excluded. Reference stores totals on commit; add crash-resilient checkpoints without double counting. Settings defaults Workshop, sound on, haptics on, reduced-motion based on OS preference, high contrast off, strips on, Normal. Store theme/mode/settings and local records in versioned AsyncStorage JSON; validate invalid values, handle corrupt/unsupported storage gracefully. Records display clear/miss totals, longest run, best per mode, runs/retries, time, share/copy log. Reset with confirmation clears records only. HTML browser data is not automatically transferable to APK; any future import is opt-in and separate.

## 3. Architecture and platform decisions
Suggested structure (adapt only with ADR):
```
App.tsx / app/                 native navigation and composition (one approach)
src/engine/                    pure TS types, constants, RNG, transfers, gates, scoring, state machine
src/runtime/                   clock, gesture adapter, frame lifecycle, engine-render bridge
src/render/                    Skia board, material paths, ropes, pulleys, weights, target indicators
src/theme/                     typed palette tokens, contrast variants, theme previews
src/ui/                        Home, Game, Tutorial, Pause, Results, Settings, Records, Themes
src/services/                  storage, sound, haptics, platform lifecycle
assets/                        original bundled artwork, generated audio, icon/splash
__tests__/                     deterministic parity, invariants, lifecycle, storage, integration
.maestro/                      Android E2E flows
docs/                          ADRs, QA evidence, handoffs
reference/                     immutable HTML, screenshot, fixtures
```
Expo managed/CNG preferred, TypeScript strict, Hermes where supported, native Skia, Gesture Handler + Reanimated with SDK-compatible worklets; safe-area context. Keep pure engine independently testable, no RN imports. Proposed typed contract: `Mode`, `RopeLengths`, `Gate`, `RunState`, `EngineEvent`, `GameCommand`; public pure transfer, gate generation, run transition and tick functions. Codex defines API and records in ADR before renderer branch. Runtime adapter sends only state/effect events needed; Skia reads shared values; ensure no duplicate JS/UI state authority. If workletizing engine logic, use same tested implementation or test both against same fixture suite. Use React state for screens/HUD at sensible rate, not each animation frame. Prefer measured performance over assumptions. Expo Audio local bundled short original WAV/OGG effects and reusable players, preloaded, throttled rope sounds, distinct align/clear/perfect/miss; no microphone or background audio. Expo Haptics with graceful unsupported behavior; edge-triggered alignment not per-frame vibration. No secrets needed at runtime. No remote font/assets; system typography or explicitly licensed bundled font.

## 4. Art and interaction direction (Antigravity)
Design language: physical precision instrument / hand-crafted kinetic toy, not generic dashboard. Workshop default: warm ivory (#F2EEE4), paper (#FAF7EE), forest ink (#293E34), sage accent (#426B55), braided brass-toned rope (#95846A), brushed brass wheel (#E9D8B1/#A4895E/#746246), sage weights (#A6C0AC/#719780/#416753). Source contains exact Titanium, Porcelain and Crystal palettes; port all four, freely selectable, equivalent visibility and no gameplay differences. Extend design tokens for type, spacing, elevation and contrast rather than hardcoding per-screen. Use restrained material shading, crisp paths, braided rope with traveling fibers, rotating pulley spokes driven by rope displacement, bevel and soft shadow, recessed lanes, visible centerlines, directional arrows and aligned check marks. Distinguish target and bob shapes without color. Avoid overuse of pill badges, glassmorphism, neon, heavy text, ornamental gradients; shading of materials is encouraged. No web UI copied into native blindly. Keep original identity `slackshift.` and tagline. Make custom vector icon, adaptive foreground/background and splash, no downloaded copyrighted imagery. Illustrative pulley system need not be physically accurate; don't claim real rigid-body physics.

Home: interactive demo prominently displayed, clearly labeled Play, mode choice, Learn, Themes, Settings, Records. Compact and reachable with one hand; no mandatory tutorial. Game: safe top HUD for score, best, life marks or clears, pause, gate number and count-down bar plus numeric seconds. Clear low-time indication not reliant solely on color. Main field fills available height with proportionate width, responsive aspect fit or deliberate adaptive layout with consistent transform. Bottom optional pair strips; no browser chrome. Feedback: touch highlight, smooth rope motion, directional target arrows, checks, concise clear/perfect or missed alignment, no visual obstruction or forced waiting. Keep the timer, targets and active touch unobscured. Results: score, successful deliveries, accuracy, duration, misses, best, Try again, Home; quick retry. Pause: resume, settings, restart, home. Settings: independent audio/haptics/reduced motion/contrast/strips controls. All themes include readable contrast and accessibility labels. Reduce motion removes nonessential particles/pulley animation without changing game rules. Respect safe areas, cutouts, navigation bars and font scaling; portrait preferred, tablet responsive; 44–48 dp minimum interactive targets (prefer Android 48dp). Test 320x568, 360x640, 393x740, 412x915 logical dp where emulator permits, large font, all themes, gesture navigation. No color-only cues, no rapid flashes. Native status/navigation bar handling must not hide controls.

## 5. Phased delivery
M0: inspect reference, document SDK compatibility and ADR, establish clean reproducible scaffold and build. M1: pure engine + parity fixtures + baseline runtime/native input; no visual polish claims. M2: rendering/UI/themes/audio/haptics/tutorial/records; parallel work only after contract. M3: integration and independent cross-review, fix defects, measure Android release performance. M4: preview APK installed on actual device, owner comparison with HTML; release candidate only when gates pass. M5 (later, separate approvals): difficulty ceiling/variety experiments, originality/name clearance, store listing and production release. No commercial success or novelty guarantee. See `TEST_AND_RELEASE.md`.
