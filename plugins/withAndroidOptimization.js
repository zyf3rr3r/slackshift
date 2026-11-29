const {
  withAndroidManifest,
  withAppBuildGradle,
  withGradleProperties,
} = require('expo/config-plugins');

function upsertGradleProperty(properties, key, value) {
  const index = properties.findIndex((item) => item.type === 'property' && item.key === key);
  const entry = { type: 'property', key, value: String(value) };
  if (index >= 0) {
    properties[index] = entry;
  } else {
    properties.push(entry);
  }
}

const RELEASE_SIGNING_BLOCK = `        release {
            def storePath = System.getenv("SLACKSHIFT_UPLOAD_STORE_FILE") ?: findProperty("SLACKSHIFT_UPLOAD_STORE_FILE")
            if (storePath) {
                storeFile file(storePath)
                storePassword System.getenv("SLACKSHIFT_UPLOAD_STORE_PASSWORD") ?: findProperty("SLACKSHIFT_UPLOAD_STORE_PASSWORD")
                keyAlias System.getenv("SLACKSHIFT_UPLOAD_KEY_ALIAS") ?: findProperty("SLACKSHIFT_UPLOAD_KEY_ALIAS")
                keyPassword System.getenv("SLACKSHIFT_UPLOAD_KEY_PASSWORD") ?: findProperty("SLACKSHIFT_UPLOAD_KEY_PASSWORD")
            }
        }`;

const RELEASE_GUARD_LINES = `            def allowDebugSigning = (findProperty('slackshift.allowDebugSigning') ?: 'false').toBoolean()
            if (signingConfigs.release.storeFile != null && signingConfigs.release.storeFile.exists()) {
                signingConfig signingConfigs.release
            } else if (allowDebugSigning) {
                signingConfig signingConfigs.debug
            } else {
                throw new GradleException("Missing release keystore. Set SLACKSHIFT_UPLOAD_STORE_FILE / STORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD or pass -Pslackshift.allowDebugSigning=true for internal preview builds.")
            }`;

/**
 * Configures compact Android release builds (arm64-v8a, resource shrinking,
 * compressed jniLibs for preview APK, disabled unused GIF/WebP decoders),
 * disables insecure Android auto-backup, enforces non-debug release signing
 * unless explicitly opted into preview debug signing, and prevents Windows
 * Ninja MAX_PATH CMake object-path failures.
 */
module.exports = function withAndroidOptimization(config) {
  config = withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$['android:allowBackup'] = 'false';
    }
    return mod;
  });

  config = withGradleProperties(config, (mod) => {
    const props = mod.modResults;
    upsertGradleProperty(props, 'reactNativeArchitectures', 'arm64-v8a');
    upsertGradleProperty(props, 'android.enableMinifyInReleaseBuilds', 'true');
    upsertGradleProperty(props, 'android.enableShrinkResourcesInReleaseBuilds', 'true');
    upsertGradleProperty(props, 'expo.gif.enabled', 'false');
    upsertGradleProperty(props, 'expo.webp.enabled', 'false');
    upsertGradleProperty(props, 'expo.useLegacyPackaging', 'true');
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;

    if (!contents.includes('SLACKSHIFT_UPLOAD_STORE_FILE')) {
      contents = contents.replace(
        /(signingConfigs\s*\{\s*\n\s*debug\s*\{[\s\S]*?\n\s*\})/,
        `$1\n${RELEASE_SIGNING_BLOCK}`,
      );
      contents = contents.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)(?:\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*)?signingConfig\s+signingConfigs\.debug/,
        `$1${RELEASE_GUARD_LINES}`,
      );
    }

    if (process.platform === 'win32') {
      if (!contents.includes('CMAKE_OBJECT_PATH_MAX')) {
        contents = contents.replace(
          /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL",[^\n]+\n)/,
          `$1        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=240"\n            }\n        }\n`,
        );
      }
      if (!contents.includes('buildStagingDirectory')) {
        contents = contents.replace(
          /(defaultConfig\s*\{[\s\S]*?\n    \})/,
          `$1\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory = file("C:/s")\n        }\n    }`,
        );
      }
    }

    mod.modResults.contents = contents;
    return mod;
  });

  return config;
};
