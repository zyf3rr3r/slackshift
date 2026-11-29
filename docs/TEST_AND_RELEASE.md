# Test, acceptance and Android delivery

## Evidence, not promises
Record test command, environment (OS, Node, Expo/RN versions, emulator/device, refresh rate, debug vs release), commit SHA, result, logs and evidence path. If not possible, mark NOT RUN and why. No APK claim unless a file/build URL and install result exist. Unit tests and emulator screenshots do not replace real-device testing. Agent must not weaken expected outputs or hardcode a fake test UI.

### Automated engine acceptance
- Consume all `reference/parity-fixtures.json` vectors (60 pair, 84 bob, 45 gate) in unit tests; compare within 1e-8 for floats and exact seeds. Verify reference SHA. Fixtures generated directly from JS functions in approved HTML with controlled starting states and seed; cover representative cases, not exhaustive proof. Create additional seeded sequence tests from actual reference for multi-gate evolution and scoring. Keep fixture generator reproducible or document extraction. Do not edit fixture expected data to accommodate port bugs.
- At least 10,000 randomized valid moves with fractional deltas, extreme overshoot, min/max endpoints; conservation, finite results, nonnegative lives, target sum and bound, deterministic seed sequence. Verify near-equal target fallback, fixed bands and exact thresholds for success/fail, Perfect strict threshold and combo cap. Test initial and max difficulty, practice no life loss, missed gate resets combo, third miss ends exactly once, no next gate after end. Exact deadline and dt clamp, no double scoring even at low frame rate, pauses, resumes, background/foreground, restart, system back, canceled pointer, multi-touch, render coordinate mapping including letterboxing and insets. No demo/tutorial stats. Corrupt storage/partial data, repeated commits, fast navigation, reset preserves prefs, per-mode best isolation, retries, longest, no negative active time. Test all tutorial transitions and accessible alternative controls.
- `npm ci` (once lockfile exists), `npx expo-doctor`, `npx expo install --check`, scripts `npm run typecheck`, `npm run lint`, `npm test -- --runInBand` if Jest chosen; use project-specific verified commands. CI should run deterministic tests on clean checkout. Do not blindly npm audit fix --force; triage real findings.

### Native E2E and visual QA
Maestro or equivalent: launch, home demo, choose each mode, tutorial (drag gestures using measured screen), game pause/resume/settings/back, retry and result, persistence after process restart, reset cancel/confirm, switch all four themes, toggle options, airplane mode. Prefer test IDs on native UI and actual canvas touch coordinates on fixed emulator. Test fixtures/debug hooks must not ship or bypass rules in preview APK. Save actual screenshots for Home/Game/Pause/Results/Settings/Themes/Tutorial in both default and dark themes at minimum; capture all themes, compact and large screens and enlarged fonts. Verify no clipping, target contrast, no accidental back/menu taps, finger offset and touch cancellation. Antigravity may use browser preview for web-compatible shell only if supported, but native Android proof requires emulator/ADB or actual device. Compare same seeded targets + scripted drags to HTML; manually assess look and feel, never assert it is identical solely from code.

### Performance and offline QA
Release or preview build, not Metro dev performance: target steady 60fps on a representative midrange Android phone, no visible rope lag; record frame timing p50/p95, missed frames, input-to-render if measurable, memory over 10–15 minute run, cold start, APK size, background/resume, battery/thermal observations. Aim p95 frame time <=16.7ms at 60Hz as an aspirational budget; report observed values and limitations. Profile with Android Studio/Perfetto or compatible tools; avoid per-frame React commits, unbounded particles, new gradients/paths unnecessarily, and leaked audio players. Measure before optimizing. Verify cold launch, gameplay, audio and storage in airplane mode with Metro stopped. No required network, ads, analytics SDK or unneeded permissions. Haptic and sound tests on real phone; test interruption, mute and independent toggles. Check no data upload, no unnecessary camera/location/mic permissions. Use Play Console requirements only after verification against current official rules.

## APK paths
Install Node LTS, Git, Android Studio (SDK Platform, build tools, platform-tools), compatible JDK for chosen SDK/Gradle; configure `ANDROID_HOME` and PATH per official Expo setup. Keep Windows project outside OneDrive and avoid mixing WSL and Windows node_modules. Use USB debugging and authorize your phone; no rooting. Check `node -v`, `npm -v`, `git --version`, `java -version`, `adb version`, `adb devices`. For native dev run `npx expo run:android` after SDK setup or use EAS development build with dev client, `npx expo start --dev-client`. A debug/dev build may need Metro; it is not the standalone acceptance APK.

Preferred internal APK (cloud, requires account/network and owner's upload approval): create Expo account/project and check `eas.json` with appropriate SDK. Example configuration (merge with existing, don't overwrite credentials):
```
{
  "build": {
    "development": {"developmentClient": true, "distribution": "internal"},
    "preview": {"distribution": "internal", "android": {"buildType": "apk"}},
    "production": {"android": {"buildType": "app-bundle"}}
  }
}
```
Use provisional reverse-DNS package ID e.g. `com.yourstudio.slackshift` until owner chooses final unique ID. Do not publish under provisional ID. Set app version and Android versionCode, portrait, adaptive icon, splash, correct SDK/target API. `npx eas-cli@latest login` then `npx eas-cli@latest build:configure`, inspect changes, `npx eas-cli@latest build --platform android --profile preview`. Prefer pinning verified EAS CLI version for repeatable CI. User handles login/credentials and any costs. Do not upload without permission. Download actual APK, verify hash and install via `adb install -r <path-to-apk>` (or device installer). Ensure signature compatible with prior install; never uninstall or wipe data without approval. Verify installed app cold launch offline. EAS production build outputs AAB, not directly sideloadable APK; build with `--profile production` only after explicit approval. Store signing keys securely; never commit them, backup under owner control.

Windows local alternative: Android Studio + generated native Android project (`npx expo prebuild --platform android` after commit, no `--clean` without approval), configure release signing separately per Android docs; `cd android; .\gradlew.bat assembleRelease` in PowerShell; verify actual signing/config and artifact at `android/app/build/outputs/apk/release/` (variant-dependent). Do not call a debug-signed release production-ready. `bundleRelease` for AAB. EAS `--local` is not a first choice on native Windows; consult current support for WSL. Never commit generated directories if using CNG unless ADR chooses that approach. Keep secrets external.

### Official docs to check at execution time
- https://docs.expo.dev/get-started/create-a-project/
- https://docs.expo.dev/get-started/set-up-your-environment/
- https://docs.expo.dev/guides/local-app-development/
- https://docs.expo.dev/build-reference/apk/
- https://docs.expo.dev/build-reference/local-builds/
- https://docs.expo.dev/versions/latest/
- https://docs.expo.dev/versions/latest/sdk/audio/
- https://docs.expo.dev/versions/latest/sdk/haptics/
- https://shopify.github.io/react-native-skia/docs/getting-started/installation/
- https://docs.swmansion.com/react-native-reanimated/
- https://docs.swmansion.com/react-native-gesture-handler/
- https://docs.maestro.dev/
- https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex
- https://antigravity.google/docs/rules/

## Release sign-off
Owner approves: parity with source, actual visual feel, physical touch/audio/haptics, offline standalone APK, no critical bugs, accessibility, records, build/install instructions, licensing and signing. Deliver Git SHA, version, build profile, dependency versions, test report, screenshots, known gaps, APK file/link and SHA256. If build blocked, deliver source and exact blocker and reproducible command; do not fabricate a file. Future mechanic experiments must be opt-in and separately tested, not silent changes to this release.
