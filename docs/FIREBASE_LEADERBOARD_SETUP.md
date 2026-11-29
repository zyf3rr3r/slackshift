# SLACKSHIFT Global Leaderboard & Release Security Setup

SLACKSHIFT uses **Firebase Anonymous Auth REST** and **Cloud Firestore REST** over `fetch` (0 KB of native Firebase SDK bloat) with `expo-secure-store` (Android Keystore) for session tokens. Core gameplay remains 100% offline-capable.

## 1. Enable Anonymous Authentication
1. Open [Firebase Console](https://console.firebase.google.com/) for your project (`slackshift`).
2. Go to **Build -> Authentication -> Sign-in method**.
3. Enable **Anonymous** and click **Save**.
4. Under **Authentication -> Settings -> User actions**, keep protections active and configure Identity Toolkit rate limits in Google Cloud Quotas to mitigate anonymous signup flooding.

## 2. Create Firestore Database & Publish Hardened Rules
1. Go to **Build -> Firestore Database -> Create database** (Production mode, nearest region).
2. Open the **Rules** tab, paste the full contents of [`firestore.rules`](../firestore.rules), and click **Publish**.
3. Do not use Firestore Test Mode (`allow read, write: if true`). Keep `firestore.rules` as the source of truth (enforces `request.auth.uid == uid`, `request.time` timestamps, 10s write cooldowns, handle-rename stat locking, query limit <= 50, and explicit catch-all deny).

## 3. Restrict API Key & Enable App Check (Google Cloud + Firebase Console)
1. Open **Google Cloud Console -> APIs & Services -> Credentials** and select your Firebase Web API key (`EXPO_PUBLIC_FIREBASE_API_KEY`).
2. Restrict **API restrictions** exclusively to:
   - **Identity Toolkit API**
   - **Token Service API**
   - **Cloud Firestore API**
3. Set daily read/write/signup quota caps and billing/budget alerts in Google Cloud.
4. In **Firebase Console -> Build -> App Check**, register Android Play Integrity (`com.yourstudio.slackshift` or your finalized application ID) and enforce App Check on Authentication and Cloud Firestore once ready.

## 4. Environment Variables (`.env`, gitignored)
Copy `.env.example` to `.env` and set your Firebase Web App credentials:
```env
EXPO_PUBLIC_FIREBASE_PROJECT_ID=slackshift
EXPO_PUBLIC_FIREBASE_API_KEY=your-web-api-key
```

## 5. Private Android Release Signing Keystore (Required for Public Release / Play Store)
Never distribute `debug.keystore` APKs publicly. Generate a dedicated upload keystore **outside** the repository:
```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -storetype PKCS12 `
  -keystore "$env:USERPROFILE\slackshift-upload.keystore" `
  -alias slackshift-upload -keyalg RSA -keysize 4096 -validity 10000
```
Set these environment variables (or put them in local gitignored `.env`) before running `npm run apk:release` or `npm run aab:production`:
```env
SLACKSHIFT_UPLOAD_STORE_FILE=C:/Users/you/slackshift-upload.keystore
SLACKSHIFT_UPLOAD_STORE_PASSWORD=your-strong-store-password
SLACKSHIFT_UPLOAD_KEY_ALIAS=slackshift-upload
SLACKSHIFT_UPLOAD_KEY_PASSWORD=your-strong-key-password
```
