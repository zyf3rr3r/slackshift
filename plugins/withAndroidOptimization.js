const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

function upsertGradleProperty(properties, key, value) {
  const index = properties.findIndex((item) => item.type === 'property' && item.key === key);
  const entry = { type: 'property', key, value: String(value) };
  if (index >= 0) {
    properties[index] = entry;
  } else {
    properties.push(entry);
  }
}

/**
 * Configures compact Android release builds (arm64-v8a, resource shrinking,
 * compressed jniLibs for preview APK, disabled unused GIF/WebP decoders)
 * and prevents Windows Ninja MAX_PATH CMake object-path failures.
 */
module.exports = function withAndroidOptimization(config) {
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
    if (process.platform !== 'win32') {
      return mod;
    }
    let contents = mod.modResults.contents;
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
    mod.modResults.contents = contents;
    return mod;
  });

  return config;
};
