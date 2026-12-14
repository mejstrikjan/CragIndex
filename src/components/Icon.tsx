import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import FontAwesome6 from '@expo/vector-icons/FontAwesome6';
import { useAppTheme } from '../theme';

/**
 * Ikony aplikace. Výhradně Font Awesome 6 Free (styl solid).
 *
 * Dřív se ikony skládaly z Views (okraje, rádiusy, rotace), protože projekt
 * neměl ikonový font. Kresby byly nekonzistentní tloušťkou i optickou
 * velikostí, a redesign proto přešel na jednu sadu. Jiné sady se v aplikaci
 * nepoužívají - nová ikona se přidá sem jako další `IconName`.
 *
 * Volající pracují jen s významovými jmény (`logbook`, `pin`), ne se jmény
 * glyfů. Výměna glyfu je pak změna na jednom řádku.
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
  | 'mail'
  | 'hold'
  | 'share'
  | 'more'
  | 'back'
  | 'calendar'
  | 'camera'
  | 'friends'
  | 'qr';

/** Významové jméno → glyf Font Awesome 6 Free Solid. */
const GLYPHS: Record<IconName, string> = {
  routes: 'mountain',
  logbook: 'book-open',
  map: 'map',
  catalog: 'layer-group',
  profile: 'user',
  chart: 'chart-simple',
  history: 'clock-rotate-left',
  upload: 'arrow-up-from-bracket',
  bell: 'bell',
  eye: 'eye',
  settings: 'gear',
  info: 'circle-info',
  sun: 'sun',
  moon: 'moon',
  sync: 'arrows-rotate',
  lock: 'lock',
  // Šipka doprava. Ostatní směry si volající udělá rotací.
  chevron: 'chevron-right',
  check: 'check',
  plus: 'plus',
  search: 'magnifying-glass',
  filter: 'sliders',
  star: 'star',
  pin: 'location-dot',
  trash: 'trash-can',
  bolt: 'bolt',
  boulder: 'cube',
  building: 'building',
  target: 'bullseye',
  ban: 'ban',
  flash: 'bolt-lightning',
  dot: 'circle',
  link: 'link',
  close: 'xmark',
  pencil: 'pencil',
  comment: 'comment',
  download: 'download',
  warning: 'triangle-exclamation',
  image: 'image',
  cloud: 'cloud',
  mail: 'envelope',
  // Chyt na stěně: dlaždice cesty v seznamech (varianta C redesignu).
  hold: 'hand-back-fist',
  share: 'share-nodes',
  more: 'ellipsis',
  back: 'chevron-left',
  calendar: 'calendar-days',
  camera: 'camera',
  friends: 'user-group',
  qr: 'qrcode',
};

interface IconProps {
  name: IconName;
  /** Šířka i výška krabice ikony. Glyf se do ní vycentruje. */
  size?: number;
  /** Barva glyfu. Výchozí je barva textu z tématu. */
  color?: string;
  style?: ViewStyle;
}

export function Icon({ name, size = 24, color, style }: IconProps) {
  const { colors } = useAppTheme();

  return (
    // Ikona je vždy dekorace. Význam nese popisek tlačítka, ve kterém sedí
    // (accessibilityLabel), ne ikona sama.
    <View
      style={[styles.box, { width: size, height: size }, style]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {/* Glyfy FA jsou opticky větší než krabice, ~85 % sedí na dřívější
          velikosti, takže se rozvržení obrazovek nemusí přepočítávat. */}
      <FontAwesome6
        name={GLYPHS[name]}
        size={Math.round(size * 0.85)}
        color={color ?? colors.text}
        solid
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
