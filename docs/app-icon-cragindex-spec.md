# CragIndex – specifikace nové ikony (PNG) + prompty pro generátory

Tento dokument slouží jako zadání pro úpravu / regeneraci ikony tak, aby odpovídala barevnému schématu aplikace (viz `src/theme/colors.ts`).

## Cíl

- Zachovat **stejný font a UI styl aplikace** (ikona font neobsahuje → cílem je **jen barevná shoda**).
- Zachovat **motiv lezení / skalní věže + stromy** (současná ikona je krajina se siluetami).
- Přeladit barevnost z “oranžový sunset” do **CragIndex palety**.

## Paleta (light theme – primární)

- **Background**: `#FAF9F7`
- **Surface Dark** (tmavá silueta): `#2D3A3A`
- **Primary** (hlavní zelená): `#3B7A57`
- **Primary Dark**: `#2D5F43`
- **Primary Soft** (světlá zelená): `#E8F5ED`
- **Accent** (oranžová): `#E07B39` (použít jen jemně / minimálně)

## Doporučený vzhled ikony

- **Kompozice**: Rounded square, uprostřed siluety skal + pár stromů (podobně jako současná ikona).
- **Silueta skal/stromů**: 1–2 vrstvy v odstínech `#2D3A3A` (případně lehce světlejší pro druhou vrstvu).
- **Pozadí**: vertikální gradient:
  - nahoře: `#2D5F43`
  - dole: `#3B7A57`
  - volitelně jemný přechod přes `#E8F5ED` těsně nad horizontem (mlha / glow), ale bez “sunset” oranžové dominance
- **Text**: žádný.
- **Styl**: čistý “flat / vector-like”, bez fotorealismu, bez šumu.

## Výstupní soubory v projektu (Expo)

V `app.json` se používá:

- `assets/icon.png` (hlavní ikona)
- `assets/android-icon-foreground.png` (adaptive icon foreground – typicky průhledné pozadí)
- `assets/android-icon-background.png` (adaptive icon background – plná barva / jednoduchý gradient)
- `assets/android-icon-monochrome.png` (monochrome pro Android)
- `assets/favicon.png`
- `assets/splash-icon.png`

Pozn.: Pokud budeš generovat jen jednu novou ikonu, začni `assets/icon.png`. Pak dle potřeby dovyrob adaptive icony.

## Prompt pro generátory (1:1 ikonový PNG, bez textu)

### Univerzální prompt (DALL·E / Midjourney / SDXL)

```
App icon, rounded square with smooth corners, minimalist flat vector style.
Silhouette of climbing crag rock towers and a few pine trees in very dark gray-green (#2D3A3A).
Background is a clean vertical gradient from dark forest green (#2D5F43) at the top to medium green (#3B7A57) at the bottom.
Optional subtle mist/glow near the horizon using very light green (#E8F5ED), but no orange sunset look.
High contrast, crisp shapes, no text, no watermark, no noise, not photorealistic.
```

### Midjourney (doporučené parametry)

```
App icon, rounded square, minimalist flat vector style, silhouette of climbing rock towers and pine trees in #2D3A3A,
background gradient #2D5F43 -> #3B7A57, subtle #E8F5ED mist, no text, high contrast, clean shapes
--ar 1:1 --style raw --v 6 --s 200
```

### SDXL (negativní prompt)

**Prompt**: použij univerzální prompt výše.

**Negative prompt**:

```
text, letters, watermark, logo text, photorealistic, grain, noise, blurry, low contrast, complex background, people, face
```

## Rychlé “acceptance” checklist

- [ ] Ikona nemá žádný text
- [ ] Převládají zelené tóny `#2D5F43` / `#3B7A57`
- [ ] Siluety jsou v `#2D3A3A` (ne černá s oranžovým závojem)
- [ ] Vypadá dobře i v malém (48×48)
- [ ] Nevypadá jako fotka (flat / vector-like)

