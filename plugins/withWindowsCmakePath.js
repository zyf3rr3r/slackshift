const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Prevents Ninja MAX_PATH (260-char) CMake object path failures on Windows
 * when building React Native New Architecture codegen libraries.
 */
module.exports = function withWindowsCmakePath(config) {
  return withAppBuildGradle(config, (mod) => {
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
    mod.modResults.contents = contents;
    return mod;
  });
};
