# OpenClimb

Offline-first mobilní aplikace pro lezce (Expo / React Native).

## Požadavky

- Node.js + npm
- Android Studio (SDK, platform-tools)
- Java/JDK (pro Android build)
- (Linux) Udev pravidla pro adb dle distribuce

## Instalace

```bash
npm install
```

## Spuštění na debug zařízení (Android)

1. **Zapněte vývojářské možnosti** v telefonu a **USB debugging**.
2. Připojte telefon k PC přes USB.
3. Ověřte, že zařízení vidí adb:

```bash
adb devices
```

4. Spusťte appku na zařízení:

```bash
npm run android
```

Tohle použije `expo run:android` a nainstaluje debug build do zařízení.

### Tipy pro debugging

- **Reload / Dev menu**: zatřeste telefonem nebo použijte Android Studio “Show Developer Menu”.
- **Logy**:

```bash
adb logcat
```

## Sestavení Android App Bundle (.aab)

### Varianta A: Lokálně přes Gradle (android/)

```bash
cd android
./gradlew bundleRelease
```

Výstup najdete typicky v:

- `android/app/build/outputs/bundle/release/app-release.aab`

Poznámka: pro podepsaný release build je potřeba mít nastavené signing konfigurace (`keystore`) v Android projektu.

### Varianta B: EAS Build (pokud používáte Expo Application Services)

1. Nainstalujte EAS CLI:

```bash
npm i -g eas-cli
```

2. Spusťte build:

```bash
eas build -p android --profile production
```

Výsledek stáhnete z výstupu EAS (link v terminálu).
