import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IndoorColor, RouteType } from '../types';
import { useAppTheme } from '../theme';
import { radius } from '../theme/tokens';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import { Icon, IconName } from './Icon';

interface HoldTileProps {
  routeType: RouteType | null | undefined;
  indoorColor?: IndoorColor | null;
  /** Hrana dlaždice. 40 v seznamech, větší v hlavičce detailu. */
  size?: number;
}

const TYPE_ICONS: Record<RouteType, IconName> = {
  boulder: 'boulder',
  sport: 'routes',
  trad: 'routes',
  indoor: 'building',
};

/**
 * Dlaždice cesty: barevný chyt u indoor cest, ikona typu u ostatních.
 *
 * Nahradila oválné štítky s barvou (varianta C redesignu, 12/2026). Barva
 * chytu je plocha, kterou oko najde v seznamu dřív než text, a tvar zůstává
 * stejný jako u ikon v rozcestníku oblasti, takže celá aplikace mluví jedním
 * jazykem. Název barvy nese popisek řádku, takže to funguje i barvoslepým.
 */
export function HoldTile({ routeType, indoorColor, size = 40 }: HoldTileProps) {
  const { colors } = useAppTheme();
  const appearance = indoorColor ? getIndoorColorAppearance(indoorColor) : null;
  const iconSize = Math.round(size * 0.48);

  const box = {
    width: size,
    height: size,
    borderRadius: size >= 48 ? radius.card : radius.control,
  };

  if (appearance) {
    return (
      <View
        style={[
          styles.tile,
          box,
          { backgroundColor: appearance.fill },
          // Bílý a světle šedý chyt by na bílé kartě splynul.
          isVeryLight(appearance.fill) ? { borderWidth: 1, borderColor: colors.border } : null,
        ]}
      >
        <Icon name="hold" size={iconSize} color={appearance.text} />
      </View>
    );
  }

  return (
    <View style={[styles.tile, box, { backgroundColor: colors.primarySoft }]}>
      <Icon name={routeType ? TYPE_ICONS[routeType] : 'routes'} size={iconSize} color={colors.primary} />
    </View>
  );
}

function isVeryLight(hex: string): boolean {
  const value = hex.replace('#', '');
  if (value.length !== 6) {
    return false;
  }
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 225;
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
