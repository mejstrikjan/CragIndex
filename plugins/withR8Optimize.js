const { withAppBuildGradle } = require('expo/config-plugins');

// Šablona Expa používá proguard-android.txt, který obsahuje -dontoptimize.
// R8 pak jen zmenšuje a přejmenovává, ale neoptimalizuje, a Play Console
// hlásí „Optimisation isn't enabled“. Varianta -optimize ten zákaz nemá.
const LEGACY = 'getDefaultProguardFile("proguard-android.txt")';
const OPTIMIZED = 'getDefaultProguardFile("proguard-android-optimize.txt")';

function applyR8Optimize(contents) {
  if (contents.includes(OPTIMIZED)) {
    return contents;
  }
  if (!contents.includes(LEGACY)) {
    throw new Error(
      'withR8Optimize: v android/app/build.gradle chybí ' + LEGACY + ', šablona se změnila.'
    );
  }
  return contents.split(LEGACY).join(OPTIMIZED);
}

module.exports = function withR8Optimize(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = applyR8Optimize(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.applyR8Optimize = applyR8Optimize;
