const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const MODES = {
  'apk:preview': {
    requireSigning: false,
    gradleArgs: [
      'assembleRelease',
      '-PreactNativeArchitectures=arm64-v8a',
      '-Pexpo.useLegacyPackaging=true',
      '-Pslackshift.allowDebugSigning=true',
      '--no-daemon',
    ],
  },
  'apk:release': {
    requireSigning: true,
    gradleArgs: [
      'assembleRelease',
      '-PreactNativeArchitectures=arm64-v8a',
      '-Pexpo.useLegacyPackaging=true',
      '--no-daemon',
    ],
  },
  'aab:production': {
    requireSigning: true,
    gradleArgs: [
      'bundleRelease',
      '-Pexpo.useLegacyPackaging=false',
      '--no-daemon',
    ],
  },
};

const mode = process.argv[2];
const spec = MODES[mode];
if (!spec) {
  console.error(`Usage: node scripts/build-android.cjs <${Object.keys(MODES).join('|')}>`);
  process.exit(1);
}

const root = path.resolve(__dirname, '..');
loadDotEnv(path.join(root, '.env'));

const requiredEnv = ['EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'EXPO_PUBLIC_FIREBASE_API_KEY'];
const signingEnv = [
  'SLACKSHIFT_UPLOAD_STORE_FILE',
  'SLACKSHIFT_UPLOAD_STORE_PASSWORD',
  'SLACKSHIFT_UPLOAD_KEY_ALIAS',
  'SLACKSHIFT_UPLOAD_KEY_PASSWORD',
];

const missing = [];
for (const key of requiredEnv) {
  if (!process.env[key] || !String(process.env[key]).trim()) {
    missing.push(key);
  }
}

if (spec.requireSigning) {
  for (const key of signingEnv) {
    const val = process.env[key] ? String(process.env[key]).trim() : '';
    if (!val || val === 'YOUR_PASSWORD') {
      missing.push(key);
    }
  }
  const storePath = process.env.SLACKSHIFT_UPLOAD_STORE_FILE;
  if (storePath && !fs.existsSync(path.resolve(root, storePath))) {
    console.error(`Missing release keystore file at: ${path.resolve(root, storePath)}`);
    process.exit(1);
  }
}

if (missing.length > 0) {
  console.error(`Missing or placeholder environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

if (process.platform === 'win32') {
  if (!process.env.JAVA_HOME) {
    const studioJbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
    if (fs.existsSync(studioJbr)) {
      process.env.JAVA_HOME = studioJbr;
    }
  }
  if (!process.env.ANDROID_HOME && process.env.LOCALAPPDATA) {
    const sdkDir = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk');
    if (fs.existsSync(sdkDir)) {
      process.env.ANDROID_HOME = sdkDir;
      process.env.ANDROID_SDK_ROOT = sdkDir;
    }
  }
}

const androidDir = path.join(root, 'android');
const result =
  process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'gradlew.bat', ...spec.gradleArgs], {
        cwd: androidDir,
        env: process.env,
        stdio: 'inherit',
      })
    : spawnSync('./gradlew', spec.gradleArgs, {
        cwd: androidDir,
        env: process.env,
        stdio: 'inherit',
      });

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
