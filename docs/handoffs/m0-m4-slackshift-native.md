# Handoff: SLACKSHIFT Native — M0–M5 Optimization, Smoothness & Global Leaderboard

- **Task ID:** M0–M4 native baseline + M5 size/performance/global leaderboard upgrade
- **Owner:** Antigravity
- **Branch:** `feat/slackshift-native`
- **Base SHA:** `0c4a840` (`docs: establish Slackshift native baseline`)
- **Prior Implementation SHAs:** `fed2b5b`, `44db1c1`

## Scope & Changes in This Pass
1. **Android APK Size Reduction (`62.90 MB` → `17.88 MB`, -71.6%):**
   - Created `plugins/withAndroidOptimization.js` (superseding `plugins/withWindowsCmakePath.js`) to configure `reactNativeArchitectures=arm64-v8a`, `android.enableMinifyInReleaseBuilds=true`, `android.enableShrinkResourcesInReleaseBuilds=true`, `expo.gif.enabled=false`, `expo.webp.enabled=false`, `expo.useLegacyPackaging=true`, and Windows CMake `-DCMAKE_OBJECT_PATH_MAX=240` + `C:/s` staging directory.
   - Added `apk:preview` and `aab:production` scripts in `package.json`.
2. **60/120 FPS UI-Thread Worklets & Skia SharedValue Pipeline:**
   - Added `'worklet';` directives to pure math helpers in `src/engine/` (`constants.ts`, `transfers.ts`, `coordinates.ts`, `gates.ts`) with zero React Native imports and identical fixture behavior.
   - Added `src/runtime/board-shared.ts` (`BoardSharedValues`, `DemoSharedValues`, `makeMutable` bridge).
   - Refactored `src/render/BoardCanvas.tsx`, `src/render/DemoCanvas.tsx`, and `src/render/skia-helpers.ts` to derive weight transforms, pulley rotations, braided rope dash phases, target zones, arrows, checkmarks, and transfer thumbs directly via `useDerivedValue` + `React.memo`.
   - Removed `.runOnJS(true)` from `Gesture.Pan()` in `src/ui/InteractiveBoard.tsx` and `src/ui/HomeDemo.tsx`, executing drags on the UI thread and notifying JS via `scheduleOnRN` only for throttled audio/haptics/alignment/sync.
   - Converted `GameScreen.tsx` countdown bar to Reanimated `Animated.View` + `useAnimatedStyle` and throttled `App.tsx` React HUD commits to discrete events and 0.1s timer boundaries.
3. **Firebase Firestore Global Leaderboard (Zero Native SDK Bloat):**
   - Created `firestore.rules` (public read, `request.auth.uid == docId` owner writes, handle regex, `score <= clears * 30`, monotonic personal-best updates) and `docs/FIREBASE_LEADERBOARD_SETUP.md`.
   - Created `src/services/leaderboard.ts` (Anonymous Auth REST + Firestore REST `runQuery`/`PATCH`, 8s timeout, `validateHandle`).
   - Upgraded `src/services/storage.ts` from schema `v1` → `v2` (lossless migration adding `profile`, `firebaseSession`, `pendingSubmissions`, `leaderboardCache`).
   - Created `src/ui/LeaderboardModal.tsx` (Workshop, Titanium, Porcelain, Crystal support, tabular columns, inline handle editor, mode tabs, `FlatList`, pinned rank footer, and Loading/Empty/Offline+Cached/Unconfigured states).
   - Wired Global button on `HomeScreen.tsx`, opt-in toggle in `SettingsModal`, and sync status + standings shortcut in `ResultsModal`.

## Verification & Observed Results

| Check | Command | Outcome |
|---|---|---|
| TypeScript strict check | `npm run typecheck` | **PASSED** (0 errors) |
| ESLint | `npm run lint` | **PASSED** (0 errors, 0 warnings) |
| Jest parity & leaderboard suite | `npm run test:ci` | **PASSED** (5/5 suites, 32/32 tests: all 189 reference fixtures, 15-gate HTML comparison, 12,000-move stress invariants, v1→v2 storage migration, Firebase REST/queue tests, 4-theme WCAG AA contrast) |
| Expo diagnostics | `$env:EXPO_NO_DOTENV="1"; npx expo-doctor` | **PASSED** (20/20 checks passed) |
| Android release APK | `.\gradlew.bat assembleRelease --no-daemon` | **PASSED** (`BUILD SUCCESSFUL in 6m 18s`, 569 tasks) |
| Hermes bundle env check | Verified `index.android.bundle` | **VERIFIED** (`AIzaSy...` API key + `firestore.googleapis.com` embedded) |

### Compact APK Artifact Details
- **Gradle output:** `android/app/build/outputs/apk/release/app-release.apk`
- **Preview copy (gitignored `dist/`):** `dist/slackshift-preview.apk`
- **Size:** `17.88 MB` (`18,753,448` bytes — down from `62.90 MB` / `65,955,348` bytes)
- **SHA-256:** `9f07d89eda9c9c69b37c845f3319253d3be9a33bf03a97f7c4737fe61b363f1f`
- **Signing note:** Signed with local Android debug keystore for preview sideloading (`adb install -r`). Production Play Store release requires an owner keystore + `npm run aab:production`.

## Not Run (Requires Physical Device / Live Firebase Rules)
- **NOT RUN:** Physical Android phone playtest, 60/120 FPS Perfetto frame-time measurement, and live Firebase Firestore read/write test against published `firestore.rules` (no ADB device connected on host).

## Owner Action Required Before Live Global Sync
1. Paste [`firestore.rules`](../../firestore.rules) into **Firebase Console → Firestore Database → Rules → Publish** (and verify Anonymous Auth is enabled under **Authentication → Sign-in method**).
2. Sideload `C:\Projects\slackshift\dist\slackshift-preview.apk` onto your Android phone via `adb install -r`.
