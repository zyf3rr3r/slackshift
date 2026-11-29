# Handoff: M0–M4 SLACKSHIFT Native Implementation & Preview APK

- **Task ID:** M0–M4 unified native build (single-agent execution after Codex transport outage)
- **Owner:** Antigravity
- **Branch:** `feat/slackshift-native`
- **Base SHA:** `0c4a840` (`docs: establish Slackshift native baseline`)
- **Implementation SHA:** `fed2b5b` (`feat: implement SLACKSHIFT Native Expo + Skia app with full parity suite`), followed by Windows CMake plugin + final handoff commit on `feat/slackshift-native`

## Scope & Architecture
Implemented the complete offline Android-first React Native + Expo + TypeScript + Skia port of `reference/slackshift-2.html` (`SHA-256: bbbbf21ce57d1f92c8709907ccdc0da9338fa6e372ff58dbe4633bea89fcdf7f`) as documented in [ADR-0001](../ADR-0001-architecture.md):

- **Pure Engine (`src/engine/`):** `types.ts`, `constants.ts`, `rng.ts`, `transfers.ts`, `gates.ts`, `coordinates.ts`, `game.ts` (zero RN imports; exact `movePair` / asymmetric 3-step `moveBob`, uint32 LCG, gate difficulty/band/period, `<12` target fallback, scoring/combo cap, practice mode, `dt <= 0.05s` clamp, tutorial rules, and shared aspect-fit viewport mapping).
- **Runtime & Render Contract (`src/runtime/`):** `render-contract.ts` (`BoardRenderSnapshot`, `DemoRenderSnapshot`, `Particle`), `particles.ts` (bounded visual-only burst particles separated from game RNG).
- **Services (`src/services/`):** `storage.ts` (versioned `AsyncStorage` JSON under `slackshift.native.v1`, serialized write queue, corrupt/partial recovery, crash checkpoint folding once per run, reset records without clearing settings), `audio.ts` (bundled offline PCM WAV players via `expo-audio`, throttled `ropeTick` at 105ms, microphone permission disabled), `haptics.ts` (`expo-haptics` edge-triggered feedback).
- **Skia Renderer & Palettes (`src/render/`, `src/theme/`):** `BoardCanvas.tsx`, `DemoCanvas.tsx`, `skia-helpers.ts`, `palettes.ts` (`workshop`, `titanium`, `porcelain`, `crystal` with WCAG AA contrast verified), `tokens.ts`.
- **Native UI & Shell (`src/ui/`, `App.tsx`):** `HomeScreen.tsx`, `HomeDemo.tsx`, `GameScreen.tsx`, `InteractiveBoard.tsx`, `Modals.tsx` (Pause, Results, Lesson Complete, Settings including accessible `+/-` step buttons, Materials, Records with copy/share/reset confirmation), `Button.tsx` (48dp targets), `ModalShell.tsx`, `App.tsx` (`AppState` background pause + checkpoint, Android `BackHandler`, monotonic `requestAnimationFrame` clock).
- **Assets & Tooling:** Original generated PCM WAV audio in `assets/audio/*.wav`, original icon/adaptive foreground/splash PNGs in `assets/`, Maestro smoke flow in `.maestro/smoke-flow.yaml`, Windows Ninja `MAX_PATH` plugin in `plugins/withWindowsCmakePath.js`.

## Installed Stack & Verified Versions
- `expo`: `~58.1.0`
- `react`: `19.3.0`
- `react-native`: `0.88.1`
- `@shopify/react-native-skia`: `2.14.0`
- `react-native-reanimated`: `4.7.1`
- `react-native-gesture-handler`: `~3.3.0`
- `react-native-worklets`: `0.13.0`
- `react-native-safe-area-context`: `~5.11.1`
- `@react-native-async-storage/async-storage`: `2.2.0`
- `expo-audio`: `~58.0.12`
- `expo-haptics`: `~58.0.8`
- `expo-clipboard`: `~58.0.4`
- `expo-splash-screen`: `~58.0.15`
- `expo-asset`: `~58.0.21`
- `typescript`: `~6.0.3`

## Verification & Observed Results

| Check | Command | Outcome |
|---|---|---|
| TypeScript strict check | `npm run typecheck` | **PASSED** (0 errors) |
| ESLint | `npm run lint` | **PASSED** (0 errors, 0 warnings) |
| Jest parity & stress suite | `npm run test:ci` | **PASSED** (4/4 suites, 26/26 tests: 189 reference fixtures, 15-gate HTML comparison, 12,000-move stress invariants, storage resilience, WCAG AA contrast) |
| Expo diagnostics | `npx expo-doctor` | **PASSED** (20/20 checks passed) |
| Android release APK | `.\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a" --no-daemon` | **PASSED** (`BUILD SUCCESSFUL in 5m 53s`, 580 tasks executed) |
| AndroidManifest permission audit | `Get-Content android\app\src\main\AndroidManifest.xml` | **VERIFIED** (`RECORD_AUDIO`, `CAMERA`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` explicitly marked `tools:node="remove"`) |

### APK Artifact Details
- **Gradle output:** `android/app/build/outputs/apk/release/app-release.apk`
- **Preview copy (gitignored `dist/`):** `dist/slackshift-preview.apk`
- **Size:** `62.9 MB` (`65,955,348` bytes)
- **SHA-256:** `616ca9fe0d055a36a9171b1b41e39acc0195e14357a72c9027711afe4f74ca29`
- **Signing note:** Signed with the local Android debug keystore (`signingConfigs.debug` per Expo CNG release template) for internal sideloading preview (`adb install -r`). **Not production-signed:** before Play Store submission, configure an owner-held release keystore and build an AAB (`.\gradlew.bat bundleRelease` or `eas build --platform android --profile production`).

## Not Run (Requires Device / Emulator)
- **NOT RUN:** Physical Android phone sideload & offline airplane-mode playtest (no ADB device connected: `adb devices` returned empty).
- **NOT RUN:** Maestro E2E `.maestro/smoke-flow.yaml` and emulator screenshots (no Android AVD configured on host).
- **NOT RUN:** Real-device frame-time profiling (Perfetto p50/p95) and audio/haptics physical inspection.

## Next Action for Product Owner
1. Connect an Android phone with USB debugging enabled (or start an AVD) and sideload:
   `adb install -r C:\Projects\slackshift\dist\slackshift-preview.apk`
2. Playtest Normal, Expert, Practice, Tutorial, all 4 material finishes, pause/back/background resume, records copy/share/reset, and airplane-mode offline launch.
3. Merge `feat/slackshift-native` to `main` once satisfied.
