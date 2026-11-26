claud# CragIndex

Offline-first mobilní aplikace pro lezce (Expo / React Native).

Plánované featury a dluh: [docs/roadmap.md](docs/roadmap.md)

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

### Varianta B: EAS Build + automatický release do Google Play (doporučeno)

Jednorázové nastavení:

1. Nainstalujte závislosti (EAS CLI je už v devDependencies):

```bash
npm install
npx eas login
npx eas init   # propojí projekt s EAS (zapíše extra.eas.projectId do app.json)
```

2. V Google Play Console vytvořte **service account** s přístupem k aplikaci:
   - Google Cloud Console → IAM → Service Accounts → nový účet → vytvořit JSON klíč.
   - Play Console → *Users and permissions* → *Invite new user* → e-mail service accountu →
     oprávnění minimálně *Release to testing tracks* / *Release apps to production* pro CragIndex.
3. JSON klíč uložte do `credentials/google-play-service-account.json`
   (složka je v `.gitignore`, klíč nikdy necommitovat).
4. První verzi je potřeba do Play Console nahrát ručně — Google nepřijme `eas submit`,
   dokud daná aplikace nemá alespoň jeden release vytvořený přes web.
5. **Nahrajte `EXPO_PUBLIC_*` proměnné do EAS.** Lokální `.env` je v `.gitignore`,
   takže se do cloud buildu *nedostane* — na rozdíl od varianty A, kde ho Metro
   přečte z disku. Bez tohoto kroku se appka postaví, ale mapy v ní budou prázdné
   s hláškou „Chybí Mapy.com API klíč".

```bash
npx eas env:set --scope project --environment production \
  --name EXPO_PUBLIC_MAPY_API_KEY --type string --visibility sensitive \
  --value "$(grep '^EXPO_PUBLIC_MAPY_API_KEY=' .env | cut -d= -f2-)"
```

   Kontrola, co EAS pro `production` zná: `npx eas env:list --environment production`.
   Profil `production` nemá v `eas.json` `distribution`, což znamená `store`, a ten
   se mapuje právě na prostředí `production` — proměnné z jiného prostředí by se
   do buildu nedostaly.

Release pak znamená jediný příkaz:

```bash
npm run release:android
```

Co se stane:

- `versionCode` v `app.json` se automaticky zvýší (`autoIncrement`),
- EAS postaví podepsaný `.aab` v cloudu,
- hotový build se sám odešle do Google Play na track `alpha`, tedy closed testing (viz `eas.json` → `submit.production`).

Další příkazy:

```bash
npm run release:android:build    # jen build, bez odeslání
npm run release:android:submit   # odešle poslední hotový build do Play
npm run release:preview          # interní APK na testování mimo Play
```

Pozn.: `version` (`2.2.0`) v `app.json` i `package.json` zvyšujte ručně při změně marketingové verze —
automaticky se posouvá jen `versionCode`. Text „Co je nového“ pro Play `eas submit` neumí nastavit;
ten se vyplňuje v Play Console (nebo přes fastlane `supply`).

Track změníte v `eas.json` (`internal` → `alpha` / `beta` / `production`).
