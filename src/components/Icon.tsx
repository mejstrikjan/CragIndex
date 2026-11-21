import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { useAppTheme } from '../theme';

/**
 * Ikony skládané z Views (okraje, rádiusy, rotace).
 *
 * Projekt nemá react-native-svg ani @expo/vector-icons a přidání svg by
 * znamenalo nový native build, takže se ikony kreslí geometricky. Výhoda je,
 * že dědí barvu z tématu a škálují se jedním rozměrem.
 */
export type IconName =
  | 'routes'
  | 'logbook'
  | 'map'
  | 'catalog'
  | 'profile'
  | 'chart'
  | 'history'
  | 'upload'
  | 'bell'
  | 'eye'
  | 'settings'
  | 'info'
  | 'sun'
  | 'moon'
  | 'sync'
  | 'lock'
  | 'chevron'
  | 'check'
  | 'plus'
  | 'search'
  | 'filter'
  | 'star'
  | 'pin'
  | 'trash'
  | 'bolt'
  | 'boulder'
  | 'building'
  | 'target'
  | 'ban'
  | 'flash'
  | 'dot'
  | 'link'
  | 'close'
  | 'pencil'
  | 'comment'
  | 'download'
  | 'warning'
  | 'image'
  | 'cloud'
  | 'mail';

interface IconProps {
  name: IconName;
  /** Šířka i výška krabice ikony. Kresba se jí přizpůsobí. */
  size?: number;
  /** Barva kresby. Výchozí je barva textu z tématu. */
  color?: string;
  style?: ViewStyle;
}

export function Icon({ name, size = 24, color, style }: IconProps) {
  const { colors } = useAppTheme();
  const tint = color ?? colors.text;
  const box: ViewStyle = { width: size, height: size };

  return (
    // Ikona je vždy dekorace: kresba je z prázdných Views, které by čtečka
    // ohlásila jako řadu bezejmenných uzlů. Význam nese popisek tlačítka,
    // ve kterém ikona sedí (accessibilityLabel), ne ikona sama.
    <View
      style={[styles.box, box, style]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {renderGlyph(name, size, tint)}
    </View>
  );
}

function renderGlyph(name: IconName, size: number, color: string) {
  // Tahy se odvozují od velikosti, aby ikona v 16px i 32px držela proporce.
  const stroke = Math.max(1.5, Math.round(size / 12));
  const unit = size / 24;
  const u = (value: number) => value * unit;

  switch (name) {
    // Dva horské vrcholy, hlavní je vpravo a vyšší.
    case 'routes':
      return (
        <>
          <View
            style={[
              styles.absolute,
              triangle(u(11), u(9), color),
              { left: u(1), bottom: u(4) },
            ]}
          />
          <View
            style={[
              styles.absolute,
              triangle(u(15), u(14), color),
              { right: u(1), bottom: u(4) },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { left: u(1), right: u(1), bottom: u(3), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Otevřená kniha: dvě stránky oddělené hřbetem.
    case 'logbook':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                left: u(3),
                top: u(4),
                width: u(8),
                height: u(16),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(2),
                borderBottomLeftRadius: u(2),
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                right: u(3),
                top: u(4),
                width: u(8),
                height: u(16),
                borderWidth: stroke,
                borderColor: color,
                borderTopRightRadius: u(2),
                borderBottomRightRadius: u(2),
              },
            ]}
          />
        </>
      );

    // Kapka s dírou uprostřed.
    case 'map':
    case 'pin':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(2),
                left: u(5),
                width: u(14),
                height: u(14),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(7),
                borderTopRightRadius: u(7),
                borderBottomLeftRadius: u(7),
                borderBottomRightRadius: 0,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                top: u(7),
                left: u(10),
                width: u(4),
                height: u(4),
                borderRadius: u(2),
                backgroundColor: color,
              },
            ]}
          />
        </>
      );

    // Mřížka 2x2 pro katalog.
    case 'catalog':
      return (
        <>
          {[
            { top: u(3), left: u(3) },
            { top: u(3), right: u(3) },
            { bottom: u(3), left: u(3) },
            { bottom: u(3), right: u(3) },
          ].map((position, index) => (
            <View
              key={index}
              style={[
                styles.absolute,
                position,
                {
                  width: u(8),
                  height: u(8),
                  borderWidth: stroke,
                  borderColor: color,
                  borderRadius: u(2),
                },
              ]}
            />
          ))}
        </>
      );

    // Hlava a ramena.
    case 'profile':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                width: u(9),
                height: u(9),
                borderRadius: u(4.5),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(2),
                width: u(16),
                height: u(9),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(8),
                borderTopRightRadius: u(8),
                borderBottomWidth: 0,
              },
            ]}
          />
        </>
      );

    // Sloupcový graf, zleva rostoucí.
    case 'chart':
      return (
        <>
          {[u(6), u(11), u(16)].map((height, index) => (
            <View
              key={index}
              style={[
                styles.absolute,
                {
                  bottom: u(3),
                  left: u(4) + index * u(6),
                  width: u(4),
                  height,
                  borderRadius: u(1),
                  backgroundColor: color,
                },
              ]}
            />
          ))}
        </>
      );

    // Hodiny s ručičkami.
    case 'history':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(18),
                height: u(18),
                borderRadius: u(9),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(7), width: stroke, height: u(6), borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(11.5), left: u(12), width: u(4), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Šipka nahoru nad podstavou.
    case 'upload':
      return (
        <>
          <View style={[styles.absolute, triangle(u(10), u(6), color), { top: u(3) }]} />
          <View
            style={[
              styles.absolute,
              { top: u(8), width: stroke, height: u(8), borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { bottom: u(3), left: u(4), right: u(4), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Zvonek: kopule, okraj a srdce.
    case 'bell':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                width: u(13),
                height: u(12),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(6.5),
                borderTopRightRadius: u(6.5),
                borderBottomWidth: 0,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(15), left: u(3), right: u(3), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(3),
                width: u(5),
                height: u(3),
                borderBottomLeftRadius: u(2.5),
                borderBottomRightRadius: u(2.5),
                backgroundColor: color,
              },
            ]}
          />
        </>
      );

    // Oko: čočka a zornice.
    case 'eye':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(20),
                height: u(12),
                borderWidth: stroke,
                borderColor: color,
                borderRadius: u(6),
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { width: u(6), height: u(6), borderRadius: u(3), backgroundColor: color },
            ]}
          />
        </>
      );

    // Tři tahátka. Čitelnější než ozubené kolo kreslené z Views.
    case 'settings':
      return (
        <>
          {[u(5), u(11.5), u(18)].map((top, index) => (
            <React.Fragment key={index}>
              <View
                style={[
                  styles.absolute,
                  { top, left: u(3), right: u(3), height: stroke, borderRadius: stroke, backgroundColor: color },
                ]}
              />
              <View
                style={[
                  styles.absolute,
                  {
                    top: top - u(2) + stroke / 2,
                    left: index === 1 ? u(13) : u(6),
                    width: u(5),
                    height: u(5),
                    borderRadius: u(2.5),
                    borderWidth: stroke,
                    borderColor: color,
                    backgroundColor: 'transparent',
                  },
                ]}
              />
            </React.Fragment>
          ))}
        </>
      );

    // Kolečko s vykřičníkem naopak: tečka nahoře, tah pod ní.
    case 'info':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(18), height: u(18), borderRadius: u(9), borderWidth: stroke, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(6), width: stroke * 1.4, height: stroke * 1.4, borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(10), width: stroke, height: u(7), borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Slunce s osmi paprsky.
    case 'sun':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(10), height: u(10), borderRadius: u(5), borderWidth: stroke, borderColor: color },
            ]}
          />
          {[0, 45, 90, 135].map((angle) => (
            <View
              key={angle}
              style={[
                styles.absolute,
                {
                  width: u(22),
                  height: stroke,
                  transform: [{ rotate: `${angle}deg` }],
                },
              ]}
            >
              <View style={[styles.rayLeft, { width: u(3), height: stroke, borderRadius: stroke, backgroundColor: color }]} />
              <View style={[styles.rayRight, { width: u(3), height: stroke, borderRadius: stroke, backgroundColor: color }]} />
            </View>
          ))}
        </>
      );

    // Srpek: plný kruh překrytý druhým v barvě pozadí není možný bez znalosti
    // pozadí, takže se kreslí jako prstenec s výřezem posunutým doprava.
    case 'moon':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(17),
                height: u(17),
                borderRadius: u(8.5),
                borderWidth: stroke,
                borderColor: color,
                borderRightColor: 'transparent',
                borderTopColor: color,
                transform: [{ rotate: '-35deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                left: u(4),
                width: u(11),
                height: u(17),
                borderRadius: u(8.5),
                borderWidth: stroke,
                borderColor: 'transparent',
                borderLeftColor: color,
                transform: [{ rotate: '-35deg' }],
              },
            ]}
          />
        </>
      );

    // Kruh s výřezem a hrotem šipky.
    case 'sync':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(17),
                height: u(17),
                borderRadius: u(8.5),
                borderWidth: stroke,
                borderColor: color,
                borderTopColor: 'transparent',
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              triangle(u(6), u(5), color),
              { top: u(1.5), right: u(2), transform: [{ rotate: '135deg' }] },
            ]}
          />
        </>
      );

    // Visací zámek.
    case 'lock':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                width: u(10),
                height: u(8),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(5),
                borderTopRightRadius: u(5),
                borderBottomWidth: 0,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(3),
                width: u(16),
                height: u(11),
                borderRadius: u(2.5),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
        </>
      );

    // Šipka doprava ze dvou tahů. Rotací volající udělá i ostatní směry.
    case 'chevron':
      return (
        <View
          style={[
            styles.absolute,
            {
              width: u(9),
              height: u(9),
              borderTopWidth: stroke,
              borderRightWidth: stroke,
              borderColor: color,
              transform: [{ rotate: '45deg' }],
            },
          ]}
        />
      );

    // Fajfka.
    case 'check':
      return (
        <View
          style={[
            styles.absolute,
            {
              top: u(5),
              width: u(14),
              height: u(8),
              borderLeftWidth: stroke,
              borderBottomWidth: stroke,
              borderColor: color,
              transform: [{ rotate: '-45deg' }],
            },
          ]}
        />
      );

    // Plus.
    case 'plus':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(16), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { width: stroke, height: u(16), borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Lupa.
    case 'search':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                left: u(3),
                width: u(13),
                height: u(13),
                borderRadius: u(6.5),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(3.5),
                right: u(3.5),
                width: u(7),
                height: stroke,
                borderRadius: stroke,
                backgroundColor: color,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
        </>
      );

    // Nálevka z trojúhelníku a stopky.
    case 'filter':
      return (
        <>
          <View
            style={[
              styles.absolute,
              triangle(u(18), u(9), color),
              { top: u(4), transform: [{ rotate: '180deg' }] },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(13), width: stroke * 1.6, height: u(7), borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Hvězda složená ze tří rotovaných trojúhelníků.
    case 'star':
      return (
        <>
          {[0, 120, 240].map((angle) => (
            <View
              key={angle}
              style={[
                styles.absolute,
                triangle(u(18), u(16), color),
                { transform: [{ rotate: `${angle}deg` }] },
              ]}
            />
          ))}
        </>
      );

    // Koš s víkem.
    case 'trash':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { top: u(4), left: u(3), right: u(3), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(2), width: u(8), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                top: u(6.5),
                width: u(14),
                height: u(14),
                borderWidth: stroke,
                borderColor: color,
                borderTopWidth: 0,
                borderBottomLeftRadius: u(3),
                borderBottomRightRadius: u(3),
              },
            ]}
          />
        </>
      );

    // Nýt s oky: kroužek a plotna. Značí sportovní cesty.
    case 'bolt':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                width: u(8),
                height: u(8),
                borderRadius: u(4),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(3),
                width: u(14),
                height: u(9),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(2),
                borderTopRightRadius: u(2),
                borderBottomLeftRadius: u(5),
                borderBottomRightRadius: u(5),
              },
            ]}
          />
        </>
      );

    // Balvan: kopule na zemi.
    case 'boulder':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                bottom: u(6),
                width: u(18),
                height: u(11),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(8),
                borderTopRightRadius: u(9),
                borderBottomWidth: 0,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { bottom: u(4), left: u(2), right: u(2), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Budova s okny pro lezení na stěně.
    case 'building':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(16),
                height: u(19),
                borderWidth: stroke,
                borderColor: color,
                borderTopLeftRadius: u(2),
                borderTopRightRadius: u(2),
              },
            ]}
          />
          {[
            { top: u(6), left: u(7) },
            { top: u(6), right: u(7) },
            { top: u(12), left: u(7) },
            { top: u(12), right: u(7) },
          ].map((position, index) => (
            <View
              key={index}
              style={[
                styles.absolute,
                position,
                { width: u(3), height: u(3), backgroundColor: color },
              ]}
            />
          ))}
        </>
      );

    // Terč: dva soustředné kruhy a střed.
    case 'target':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(18), height: u(18), borderRadius: u(9), borderWidth: stroke, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { width: u(9), height: u(9), borderRadius: u(4.5), borderWidth: stroke, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { width: u(3), height: u(3), borderRadius: u(1.5), backgroundColor: color },
            ]}
          />
        </>
      );

    // Přeškrtnutý kruh pro retired.
    case 'ban':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(18), height: u(18), borderRadius: u(9), borderWidth: stroke, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                width: u(18),
                height: stroke,
                borderRadius: stroke,
                backgroundColor: color,
                transform: [{ rotate: '-45deg' }],
              },
            ]}
          />
        </>
      );

    // Blesk ze dvou proti sobě posunutých trojúhelníků.
    case 'flash':
      return (
        <>
          <View
            style={[
              styles.absolute,
              triangle(u(10), u(11), color),
              { top: u(2), left: u(5), transform: [{ rotate: '180deg' }] },
            ]}
          />
          <View
            style={[
              styles.absolute,
              triangle(u(10), u(11), color),
              { bottom: u(2), right: u(5) },
            ]}
          />
        </>
      );

    // Plný kotouč pro redpoint.
    case 'dot':
      return (
        <View
          style={[
            styles.absolute,
            { width: u(12), height: u(12), borderRadius: u(6), backgroundColor: color },
          ]}
        />
      );

    // Dva spojené kroužky: lano přes kruh, tedy top rope.
    case 'link':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                left: u(2),
                width: u(12),
                height: u(12),
                borderRadius: u(6),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                right: u(2),
                width: u(12),
                height: u(12),
                borderRadius: u(6),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
        </>
      );

    // Kříž.
    case 'close':
      return (
        <>
          {[45, -45].map((angle) => (
            <View
              key={angle}
              style={[
                styles.absolute,
                {
                  width: u(16),
                  height: stroke,
                  borderRadius: stroke,
                  backgroundColor: color,
                  transform: [{ rotate: `${angle}deg` }],
                },
              ]}
            />
          ))}
        </>
      );

    // Tužka: tělo a hrot.
    case 'pencil':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(3),
                right: u(4),
                width: u(5),
                height: u(14),
                borderWidth: stroke,
                borderColor: color,
                borderRadius: u(1),
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              triangle(u(5), u(4), color),
              { bottom: u(3), left: u(4), transform: [{ rotate: '225deg' }] },
            ]}
          />
        </>
      );

    // Bublina s ocáskem.
    case 'comment':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(4),
                width: u(18),
                height: u(13),
                borderRadius: u(3),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              triangle(u(5), u(4), color),
              { bottom: u(3), left: u(7), transform: [{ rotate: '180deg' }] },
            ]}
          />
        </>
      );

    // Šipka dolů nad podstavou.
    // Obálka: rámeček a zavřená chlopeň ze dvou šikmých tahů.
    case 'mail':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                left: u(2),
                right: u(2),
                top: u(5),
                height: u(14),
                borderWidth: stroke,
                borderColor: color,
                borderRadius: u(2),
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                left: u(3.2),
                top: u(7.4),
                width: u(11),
                height: stroke,
                backgroundColor: color,
                borderRadius: stroke,
                transform: [{ rotate: '34deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                right: u(3.2),
                top: u(7.4),
                width: u(11),
                height: stroke,
                backgroundColor: color,
                borderRadius: stroke,
                transform: [{ rotate: '-34deg' }],
              },
            ]}
          />
        </>
      );

    case 'download':
      return (
        <>
          <View
            style={[
              styles.absolute,
              triangle(u(10), u(6), color),
              { top: u(8), transform: [{ rotate: '180deg' }] },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(3), width: stroke, height: u(8), borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { bottom: u(3), left: u(4), right: u(4), height: stroke, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Vykřičník v kruhu. Zrcadlí 'info', jen s tečkou dole.
    case 'warning':
      return (
        <>
          <View
            style={[
              styles.absolute,
              { width: u(18), height: u(18), borderRadius: u(9), borderWidth: stroke, borderColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { top: u(6), width: stroke, height: u(7), borderRadius: stroke, backgroundColor: color },
            ]}
          />
          <View
            style={[
              styles.absolute,
              { bottom: u(6), width: stroke * 1.4, height: stroke * 1.4, borderRadius: stroke, backgroundColor: color },
            ]}
          />
        </>
      );

    // Fotka: rám, slunce a kopec.
    case 'image':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                width: u(19),
                height: u(15),
                borderRadius: u(2),
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                top: u(7),
                left: u(7),
                width: u(3),
                height: u(3),
                borderRadius: u(1.5),
                backgroundColor: color,
              },
            ]}
          />
          <View
            style={[styles.absolute, triangle(u(9), u(5), color), { bottom: u(5.5), right: u(4) }]}
          />
        </>
      );

    // Obláček pro stav zveřejnění.
    case 'cloud':
      return (
        <>
          <View
            style={[
              styles.absolute,
              {
                top: u(5),
                left: u(4),
                width: u(8),
                height: u(8),
                borderRadius: u(4),
                backgroundColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                top: u(7),
                right: u(3),
                width: u(7),
                height: u(7),
                borderRadius: u(3.5),
                backgroundColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.absolute,
              {
                bottom: u(7),
                left: u(3),
                right: u(3),
                height: u(6),
                borderRadius: u(3),
                backgroundColor: color,
              },
            ]}
          />
        </>
      );

    default:
      return null;
  }
}

/** Trojúhelník hrotem nahoru pomocí průhledných bočních okrajů. */
function triangle(width: number, height: number, color: string): ViewStyle {
  return {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: width / 2,
    borderRightWidth: width / 2,
    borderBottomWidth: height,
    borderTopWidth: 0,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: color,
    borderTopColor: 'transparent',
  };
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  absolute: {
    position: 'absolute',
  },
  rayLeft: {
    position: 'absolute',
    left: 0,
  },
  rayRight: {
    position: 'absolute',
    right: 0,
  },
});
