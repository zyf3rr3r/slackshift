# SLACKSHIFT Global Leaderboard — Firebase Firestore Setup

SLACKSHIFT uses **Firebase Anonymous Auth REST** and **Cloud Firestore REST** over `fetch` (0 KB of native Firebase SDK bloat). Core gameplay remains 100% offline-capable.

## 1. Enable Anonymous Authentication
1. Open [Firebase Console](https://console.firebase.google.com/) for your project (`slackshift`).
2. Go to **Build → Authentication → Sign-in method**.
3. Enable **Anonymous** and click **Save**.

## 2. Create Firestore Database & Publish Rules
1. Go to **Build → Firestore Database → Create database** (Production mode, nearest region).
2. Open the **Rules** tab, paste the full contents of [`firestore.rules`](../firestore.rules), and click **Publish**.

## 3. Environment Variables (`.env`, gitignored)
Copy `.env.example` to `.env` and set your Firebase Web App credentials:
```env
EXPO_PUBLIC_FIREBASE_PROJECT_ID=slackshift
EXPO_PUBLIC_FIREBASE_API_KEY=your-web-api-key
```
Rebuild the Android APK after modifying `.env` so Expo bundles the `EXPO_PUBLIC_*` values.
