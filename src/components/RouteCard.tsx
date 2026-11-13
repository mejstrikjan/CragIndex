import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { ClimbingRoute, ROCK_TYPE_OPTIONS, ROUTE_STATUS_OPTIONS } from '../types';
import { StarRating } from './StarRating';
import { Icon, IconName } from './Icon';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { formatStoredDate } from '../utils/date';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import { routeNeedsPublishRefresh } from '../utils/publishState';
import { describeRouteType } from '../utils/routeType';

interface Props {
  route: ClimbingRoute;
  onPress: () => void;
  onAddAscent?: () => void;
  onToggleFavorite?: () => void;
}

/** Jeden štítek na kartě. `fill` nastavují jen barvy indoor cest. */
interface RouteTag {
  key: string;
  label: string;
  icon?: IconName;
  fill?: string;
  textColor?: string;
}

export function RouteCard({ route, onPress, onAddAscent, onToggleFavorite }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const tags = buildRouteTags(route, colors);
  const hasActions = Boolean(onAddAscent || onToggleFavorite);

  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button">
        {route.photo_uri ? <Image source={{ uri: route.photo_uri }} style={styles.photo} /> : null}
        <View style={styles.content}>
          <View style={styles.header}>
            {route.favorite ? <Icon name="star" size={14} color={colors.accent} /> : null}
            <Text style={styles.name} numberOfLines={1}>
              {route.name}
            </Text>
            <View style={styles.gradeBadge}>
              <Text style={styles.gradeText}>{route.grade || '?'}</Text>
            </View>
          </View>

          <View style={styles.meta}>
            <Text style={styles.type}>{describeRouteType(route.type)}</Text>
            <StarRating rating={route.rating} size={14} readonly label={`Hodnocení cesty ${route.name}`} />
          </View>

          {/* Štítky v jedné zalamované řadě. Dřív se každý kreslil na vlastní
              řádek, takže karta narostla o čtyři pruhy. */}
          {tags.length > 0 ? (
            <View style={styles.tagRow}>
              {tags.map((tag) => (
                <View
                  key={tag.key}
                  style={[styles.tag, tag.fill ? { backgroundColor: tag.fill, borderColor: tag.fill } : null]}
                >
                  {tag.icon ? (
                    <Icon name={tag.icon} size={11} color={tag.textColor ?? colors.textMuted} />
                  ) : null}
                  <Text style={[styles.tagText, tag.textColor ? { color: tag.textColor } : null]}>
                    {tag.label}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {route.description ? (
            <Text style={styles.description} numberOfLines={2}>
              {route.description}
            </Text>
          ) : null}

          {route.last_ascent_date ? (
            <Text style={styles.lastAscent}>
              Naposledy {formatStoredDate(route.last_ascent_date)}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>

      {hasActions ? (
        <View style={styles.actionRow}>
          {onToggleFavorite ? (
            <TouchableOpacity
              style={[styles.actionButton, route.favorite && styles.actionButtonActive]}
              onPress={onToggleFavorite}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ selected: route.favorite }}
              accessibilityLabel={
                route.favorite
                  ? `Odebrat ${route.name} z oblíbených`
                  : `Přidat ${route.name} do oblíbených`
              }
            >
              <Icon
                name="star"
                size={13}
                color={route.favorite ? colors.textOnDark : colors.textMuted}
              />
              <Text style={[styles.actionButtonText, route.favorite && styles.actionButtonTextActive]}>
                {route.favorite ? 'Oblíbená' : 'Oblíbit'}
              </Text>
            </TouchableOpacity>
          ) : null}
          {onAddAscent ? (
            <TouchableOpacity
              style={styles.actionButtonPrimary}
              onPress={onAddAscent}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Zaznamenat výstup na cestě ${route.name}`}
            >
              <Icon name="plus" size={14} color={colors.textOnDark} />
              <Text style={styles.actionButtonPrimaryText}>Výstup</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Štítky karty v pevném pořadí: stav cesty, kontextová informace (barva
 * u indoor, typ skály u ostatních), stav zveřejnění a synchronizace.
 * Texty jsou zkrácené — dlouhé věty typu „Napojeno na katalog • čeká
 * aktualizace“ se do řady štítků nevejdou.
 */
function buildRouteTags(route: ClimbingRoute, colors: AppColors): RouteTag[] {
  const tags: RouteTag[] = [];

  const routeStatus = ROUTE_STATUS_OPTIONS.find((item) => item.value === route.route_status);
  if (routeStatus?.value) {
    tags.push({
      key: 'status',
      label: routeStatus.label,
      icon: routeStatus.icon ?? undefined,
    });
  }

  if (route.type === 'indoor' && route.indoor_color) {
    const appearance = getIndoorColorAppearance(route.indoor_color);
    tags.push({
      key: 'indoor-color',
      label: route.indoor_color,
      fill: appearance?.fill,
      textColor: appearance?.text,
    });
  } else if (route.rock_type) {
    const rockTypeLabel = ROCK_TYPE_OPTIONS.find((item) => item.value === route.rock_type)?.label;
    if (rockTypeLabel) {
      tags.push({ key: 'rock-type', label: rockTypeLabel });
    }
  }

  const publishNeedsRefresh = routeNeedsPublishRefresh(route);
  if (route.published_to_catalog || route.catalog_route_id) {
    tags.push({
      key: 'publish',
      label: publishNeedsRefresh
        ? 'Čeká aktualizace'
        : route.published_to_catalog
          ? 'Zveřejněno'
          : 'V katalogu',
      icon: 'cloud',
      fill: publishNeedsRefresh ? colors.warning : undefined,
      textColor: publishNeedsRefresh ? colors.textOnDark : undefined,
    });
  }

  if (!route.synced) {
    tags.push({ key: 'unsynced', label: 'Nesynchro' });
  }

  return tags;
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      marginHorizontal: spacing.lg,
      marginVertical: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    photo: {
      width: '100%',
      height: 140,
      backgroundColor: colors.surfaceMuted,
    },
    content: {
      padding: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    name: {
      ...typography.cardTitle,
      color: colors.text,
      flex: 1,
    },
    gradeBadge: {
      minWidth: 44,
      alignItems: 'center',
      backgroundColor: colors.primary,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.control,
    },
    gradeText: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.textOnDark,
    },
    meta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
    },
    type: {
      ...typography.caption,
      color: colors.textMuted,
      textTransform: 'capitalize',
    },
    tagRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    tag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    tagText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
    },
    description: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 18,
      marginTop: spacing.sm,
    },
    lastAscent: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.primary,
      marginTop: spacing.sm,
    },
    actionRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
    },
    actionButton: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      paddingVertical: spacing.md,
    },
    actionButtonActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    actionButtonText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    actionButtonTextActive: {
      color: colors.textOnDark,
    },
    actionButtonPrimary: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
      paddingVertical: spacing.md,
    },
    actionButtonPrimaryText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textOnDark,
    },
  });
}
