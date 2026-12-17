// POZOR: optimalizace R8 potřebuje pravidlo
//   -keep @interface expo.modules.** { *; }
// v extraProguardRules (expo-build-properties v app.json). Bez něj se
// produkční build 3.2.1 vůbec nespustil: R8 usoudil, že anotaci
// expo.modules.kotlin.records.Field nikdo nevytváří (vzniká jen reflexí),
// čtení PropertyDescriptor.fieldAnnotation nahradil nullem a převod
// parametrů expo-sqlite (OpenDatabaseOptions) spadl na NullPointerException.
// Databáze se neotevřela a aplikace visela na úvodním kolečku.
// V debug buildu se chyba neprojeví, ověřovat jen na release buildu.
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
