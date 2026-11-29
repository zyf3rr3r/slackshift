# ADR-0001: SLACKSHIFT Native Architecture & Contracts

## Status
Accepted (2026-11-30)

## Context
SLACKSHIFT Native is an Android-first offline React Native + Expo + TypeScript port of the owner-approved HTML Craft Update (`reference/slackshift-2.html`, SHA-256 `bbbbf21ce57d1f92c8709907ccdc0da9338fa6e372ff58dbe4633bea89fcdf7f`). It must preserve exact rope physics, deterministic gate generation, scoring, tutorial behavior, and all four material palettes with zero WebView, network dependency, ads, or telemetry.

## Decisions

### 1. Stack & SDK Compatibility
- **Framework:** Expo SDK 58 (`~58.1.0`) managed/CNG workflow with React 19.3, React Native 0.88, TypeScript strict mode (`noUncheckedIndexedAccess`, `noImplicitReturns`).
- **Rendering:** `@shopify/react-native-skia` for the 360x510 gameplay board and 360x240 interactive home demo.
- **Gestures & Motion:** `react-native-gesture-handler` (`Gesture.Pan().maxPointers(1)`) + `react-native-reanimated` + `react-native-worklets` + `react-native-safe-area-context`.
- **Persistence & Feedback:** `@react-native-async-storage/async-storage`, `expo-audio` (bundled local PCM WAV assets, microphone permission explicitly disabled), `expo-haptics`, `expo-clipboard`.
- **Single Package Manager:** `npm` with a single `package-lock.json`; native modules installed via `npx expo install` for SDK alignment.

### 2. Navigation & App Shell
- Single-screen state-driven root shell in `App.tsx` (Home vs Game/Tutorial + accessible native `Modal` overlays for Pause, Results, Lesson Complete, Settings, Materials, Records, Reset Confirm).
- Avoids unnecessary navigation stack overhead, guarantees instant transitions, and handles Android hardware `BackHandler` deterministically (closes modals, pauses active gameplay, returns home from results).

### 3. Pure Engine & Single State Authority
- `src/engine/` contains zero React Native imports and is 100% deterministic:
  - `transfers.ts`: exact conservative `movePair` and asymmetric 3-step `moveBob` (`j=(i+1)%3`, `k=(i+2)%3`).
  - `rng.ts`: exact uint32 LCG `(Math.imul(seed, 1664525) + 1013904223) >>> 0`.
  - `gates.ts`: exact difficulty curve, PRNG draw order, near-target `<12` fallback, band & period caps.
  - `game.ts`: pure `stepGame(state, command) => { state, events }` state machine.
  - `coordinates.ts`: aspect-fit `computeBoardViewport` shared identically by Skia rendering and touch hit-testing.
- Rendering (`src/render/`) receives immutable `BoardRenderSnapshot` / `DemoRenderSnapshot` values and never mutates engine state.

### 4. Clock, Gestures, & Lifecycle
- Monotonic `requestAnimationFrame` + `performance.now()` clock active strictly when `status === 'playing'`, clamped to `dt <= 0.05s` per frame so frame drops never cause double gate evaluation.
- `AppState` transitions away from `'active'` immediately cancel active pointers, checkpoint active run stats, and pause gameplay so background time never penalizes the player.
- Single active pointer enforced via `Gesture.Pan().maxPointers(1).minDistance(0)` with stored touch-to-bob offset so touching any lane never teleports the weight.

### 5. Storage Versioning & Crash Recovery Policy
- Versioned JSON payload (`schemaVersion: 1`) stored under key `slackshift.native.v1` via serialized write queue (`SlackshiftStorage`).
- Corrupt or partially invalid payloads repair cleanly field-by-field and surface explicit storage notices.
- Active runs write a `pendingCheckpoint` on gate clear/miss and backgrounding. On cold launch after an abrupt process kill, any unmerged checkpoint is folded once into cumulative records and cleared (no mid-run resume without explicit owner approval, zero double-counting).
- Completed or abandoned runs commit exactly once per `runId`. Reset clears `records` only, preserving all user preferences.

### 6. Native Android Build (CNG)
- `android/` is generated via Continuous Native Generation (`npx expo prebuild --platform android`) and gitignored.
- Local Android release/preview builds use Android Studio's OpenJDK 21 (`jbr`) and Android SDK (`ANDROID_HOME`) via `.\gradlew.bat assembleRelease` (or EAS `--profile preview` with owner approval).
- Unneeded Android permissions (`RECORD_AUDIO`, `CAMERA`, location, external storage) are explicitly blocked in `app.json`.
