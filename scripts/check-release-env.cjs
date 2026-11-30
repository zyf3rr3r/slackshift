const fs = require('fs');
const path = require('path');

function loadDotEnvIfPresent(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/);
  for (const raw of lines) {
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

const root = path.resolve(__dirname, '..');
loadDotEnvIfPresent(path.join(root, '.env'));

const requireSigning = process.argv.includes('--require-signing');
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

if (requireSigning) {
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
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

console.log(
  requireSigning
    ? 'Release environment and signing keystore verified.'
    : 'Firebase environment variables verified.',
);
