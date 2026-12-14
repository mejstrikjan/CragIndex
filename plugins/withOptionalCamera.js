const { withAndroidManifest } = require('expo/config-plugins');

// Oprávnění CAMERA samo o sobě znamená, že Google Play aplikaci skryje všem
// zařízením bez zadního fotoaparátu: z oprávnění si odvodí, že aplikace
// fotoaparát i automatické ostření vyžaduje. S verzí 3.2.0 tak ubylo 446
// podporovaných modelů (tablety, Chromebooky, auta).
//
// Aplikace přitom fotoaparát potřebuje jen k focení a ke čtení QR kódu;
// fotku jde vybrat z galerie a kód přítele opsat. Výslovné required="false"
// odvozený požadavek ruší.
const OPTIONAL_FEATURES = ['android.hardware.camera', 'android.hardware.camera.autofocus'];

function applyOptionalCamera(manifest) {
  const features = (manifest['uses-feature'] ?? []).filter(
    (item) => !OPTIONAL_FEATURES.includes(item.$?.['android:name'])
  );
  for (const name of OPTIONAL_FEATURES) {
    features.push({ $: { 'android:name': name, 'android:required': 'false' } });
  }
  manifest['uses-feature'] = features;
  return manifest;
}

module.exports = function withOptionalCamera(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults.manifest = applyOptionalCamera(cfg.modResults.manifest);
    return cfg;
  });
};

module.exports.applyOptionalCamera = applyOptionalCamera;
