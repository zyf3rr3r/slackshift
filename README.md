# SLACKSHIFT

An Android rope-and-pulley arcade puzzle game built with React Native, Expo, Skia, and Reanimated.

- **Download & Preview:** [zyf3rr3r.github.io/slackshift](https://zyf3rr3r.github.io/slackshift/)
- **Android APK Releases:** [github.com/zyf3rr3r/slackshift/releases](https://github.com/zyf3rr3r/slackshift/releases)

## How It Works
Three hanging weights (`A`, `B`, `C`) share a single fixed `300`-unit rope. Pulling one weight down raises the others proportionally. Align all three inside their target zones before each gate closes. Runs start calm (`5.4s` gates) and speed up with every clear down to `1.75s`, with a quick untimed lesson on your first play.

## Repository Structure
- `App.tsx`, `src/engine/`, `src/render/`, `src/runtime/`, `src/services/`, `src/ui/`, `src/theme/`: Android application source
- `site/` & root `index.html`: Static APK download site & interactive browser rope demo
- `firestore.rules`: Cloud Firestore security rules for optional global standings
- `docs/`: Architecture notes and Firebase / release keystore setup (`docs/FIREBASE_LEADERBOARD_SETUP.md`)

## Development
```bash
npm install
npm run typecheck
npm run lint
npm run test:ci
npm run apk:release
```
