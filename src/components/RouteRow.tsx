import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ClimbingRoute, ROCK_TYPE_OPTIONS, ROUTE_STATUS_OPTIONS } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { routeNeedsPublishRefresh } from '../utils/publishState';
import { describeRouteType } from '../utils/routeType';
import { HoldTile } from './HoldTile';
import { Icon, IconName } from './Icon';

interface RouteRowProps {
  route: ClimbingRoute;
  onPress: () => void;
  onAddAscent?: () => void;
  onToggleFavorite?: () => void;
  /** Kontext pod názvem místo typu cesty, třeba „Stěna HK · sektor E“. */
  context?: string;
  /**
   * Vlastní text pod názvem místo ikonového řádku. Pro veřejné cesty, kde
   * vylezenost ani stav nedávají smysl.
   */
  subtitle?: string;
}

interface MetaItem {
  key: string;
  label?: string;
  icon?: IconName;
  color?: string;
}

/**
 * Řádek cesty v seznamu. Nahradil `RouteCard`.
 *
 * Karta měla zelený blok s obtížností, fotku přes celou šířku a řadu
 * oválných štítků. Řádek drží totéž v jedné lince: dlaždice chytu, název,
 * pod ním tichý řádek s ikonami a vpravo obtížnost jako výrazné číslo.
 * Na obrazovku se tak vejde zhruba třikrát víc cest.
 */
export function RouteRow({ route, onPress, onAddAscent, onToggleFavorite, context, subtitle }: RouteRowProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const meta: MetaItem[] = subtitle ? [{ key: 'subtitle', label: subtitle }] : buildMeta(route, colors, context);

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.main}
        onPress={onPress}
        activeOpacity={0.6}
        accessibilityRole="button"
        accessibilityLabel={`${route.name}, obtížnost ${route.grade || 'neuvedena'}`}
      >
        <HoldTile routeType={route.type} indoorColor={route.indoor_color} />
        <View style={styles.copy}>
          <View style={styles.titleLine}>
            <Text style={styles.name} numberOfLines={1}>
              {route.name}
            </Text>
            {route.favorite && !onToggleFavorite ? (
              <Icon name="star" size={13} color={colors.star} />
            ) : null}
          </View>
          <View style={styles.metaLine}>
            {meta.map((item) => (
              <View key={item.key} style={styles.metaItem}>
                {item.icon ? (
                  <Icon name={item.icon} size={12} color={item.color ?? colors.textMuted} />
                ) : null}
                {item.label ? (
                  <Text style={[styles.metaText, item.color ? { color: item.color } : null]} numberOfLines={1}>
                    {item.label}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>
        <Text style={styles.grade}>{route.grade || '?'}</Text>
      </TouchableOpacity>

      {onToggleFavorite ? (
        <TouchableOpacity
          style={styles.sideButton}
          onPress={onToggleFavorite}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          accessibilityRole="button"
          accessibilityState={{ selected: route.favorite }}
          accessibilityLabel={
            route.favorite ? `Odebrat ${route.name} z oblíbených` : `Přidat ${route.name} do oblíbených`
          }
        >
          <Icon name="star" size={16} color={route.favorite ? colors.star : colors.border} />
        </TouchableOpacity>
      ) : null}

      {onAddAscent ? (
        <TouchableOpacity
          style={styles.addButton}
          onPress={onAddAscent}
          activeOpacity={0.75}
          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
          accessibilityRole="button"
          accessibilityLabel={`Zaznamenat výstup na cestě ${route.name}`}
        >
          <Icon name="plus" size={16} color={colors.primary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Řádek pod názvem. Pořadí: kde/co to je, vylezenost, stav, katalog.
 * Barva chytu se píše slovem, ať ji přečte i barvoslepý a čtečka.
 */
function buildMeta(route: ClimbingRoute, colors: AppColors, context?: string): MetaItem[] {
  const items: MetaItem[] = [];

  if (route.type === 'indoor' && route.indoor_color) {
    items.push({ key: 'color', label: route.indoor_color });
  }
  if (context) {
    items.push({ key: 'context', label: context });
  } else if (!(route.type === 'indoor' && route.indoor_color)) {
    const rock = route.rock_type ? ROCK_TYPE_OPTIONS.find((item) => item.value === route.rock_type)?.label : undefined;
    items.push({ key: 'type', label: rock ? `${describeRouteType(route.type)} · ${rock}` : describeRouteType(route.type) });
  }

  const ascentCount = route.ascent_count ?? 0;
  if (ascentCount > 0) {
    const times = ascentCount > 1 ? `${ascentCount}×` : '';
    const date = route.last_ascent_date ? formatStoredDate(route.last_ascent_date) : '';
    items.push({
      key: 'climbed',
      icon: 'check',
      label: [times, date].filter(Boolean).join(' · ') || 'Vylezeno',
      color: colors.primary,
    });
  }

  const status = ROUTE_STATUS_OPTIONS.find((item) => item.value === route.route_status);
  // „Vylezeno“ jako stav by se opakovalo s fajfkou výše.
  if (status?.value && status.icon && !(status.value === 'sent' && ascentCount > 0)) {
    items.push({ key: 'status', icon: status.icon, label: status.label, color: statusColor(status.value, colors) });
  }

  if (route.published_to_catalog || route.catalog_route_id) {
    const needsRefresh = routeNeedsPublishRefresh(route);
    items.push({
      key: 'publish',
      icon: 'cloud',
      label: needsRefresh ? 'Čeká aktualizace' : undefined,
      color: needsRefresh ? colors.warning : undefined,
    });
  }

  return items;
}

function statusColor(status: string, colors: AppColors): string {
  switch (status) {
    case 'wishlist':
      return colors.star;
    case 'project':
      return colors.warning;
    case 'sent':
      return colors.primary;
    default:
      return colors.textMuted;
  }
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: spacing.md,
    },
    main: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingLeft: spacing.lg,
      paddingRight: spacing.sm,
      paddingVertical: spacing.md,
      minHeight: 64,
    },
    copy: {
      flex: 1,
      gap: 3,
    },
    titleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    name: {
      ...typography.rowTitle,
      color: colors.text,
      flexShrink: 1,
    },
    metaLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: spacing.md,
      rowGap: 2,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    metaText: {
      ...typography.caption,
      fontSize: 12,
      color: colors.textMuted,
    },
    grade: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.text,
      fontVariant: ['tabular-nums'],
      minWidth: 30,
      textAlign: 'right',
    },
    sideButton: {
      width: 32,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addButton: {
      width: 36,
      height: 36,
      marginLeft: spacing.xs,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
