import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { ClimbingRoute, ROCK_TYPE_OPTIONS, ROUTE_STATUS_OPTIONS } from '../types';
import { StarRating } from './StarRating';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { formatStoredDate } from '../utils/date';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import { routeNeedsPublishRefresh } from '../utils/publishState';

interface Props {
  route: ClimbingRoute;
  onPress: () => void;
  onAddAscent?: () => void;
  onToggleFavorite?: () => void;
}

const TYPE_ICONS: Record<string, string> = {
  sport: '🧗',
  boulder: '🪨',
  trad: '⛰️',
  indoor: '🏢',
};

export function RouteCard({ route, onPress, onAddAscent, onToggleFavorite }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const typeAccents = getTypeAccents(colors);
  const statusAccents = getStatusAccents(colors);
  const rockTypeLabel = ROCK_TYPE_OPTIONS.find((item) => item.value === route.rock_type)?.label;
  const routeStatus = ROUTE_STATUS_OPTIONS.find((item) => item.value === route.route_status);
  const indoorColorAppearance = route.type === 'indoor' ? getIndoorColorAppearance(route.indoor_color) : null;
  const publishNeedsRefresh = routeNeedsPublishRefresh(route);
  const publishLabel = route.published_to_catalog
    ? publishNeedsRefresh
      ? 'Zveřejněno • čeká aktualizace'
      : 'Zveřejněno'
    : route.catalog_route_id
      ? publishNeedsRefresh
        ? 'Napojeno na katalog • čeká aktualizace'
        : 'Napojeno na katalog'
      : null;
  const contextualMeta =
    route.type === 'indoor'
      ? route.indoor_color
        ? `Barva ${route.indoor_color}`
        : null
      : route.rock_type
        ? rockTypeLabel ?? null
        : null;
  const hasActions = Boolean(onAddAscent || onToggleFavorite);

  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.7}>
        {route.photo_uri && (
          <Image source={{ uri: route.photo_uri }} style={styles.photo} />
        )}
        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.name} numberOfLines={1}>
              {route.favorite ? '★ ' : ''}
              {route.name}
            </Text>
            <View style={styles.gradeBadge}>
              <Text style={styles.gradeText}>{route.grade || '?'}</Text>
            </View>
          </View>
          <View style={styles.meta}>
            <Text style={styles.type}>{TYPE_ICONS[route.type] || ''} {route.type}</Text>
            <StarRating rating={route.rating} size={16} readonly />
          </View>
          {contextualMeta ? (
            <View
              style={[
                styles.contextBadge,
                {
                  backgroundColor: indoorColorAppearance?.fill ?? typeAccents[route.type] ?? colors.primary,
                  borderColor: indoorColorAppearance?.fill === '#F8FAFC'
                    ? colors.border
                    : indoorColorAppearance?.fill ?? typeAccents[route.type] ?? colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.contextBadgeText,
                  indoorColorAppearance ? { color: indoorColorAppearance.text } : null,
                ]}
              >
                {contextualMeta}
              </Text>
            </View>
          ) : null}
          {routeStatus && routeStatus.value ? (
            <View style={[styles.contextBadge, { backgroundColor: statusAccents[routeStatus.value] ?? colors.primaryDark }]}>
              <Text style={styles.contextBadgeText}>{routeStatus.icon} {routeStatus.label}</Text>
            </View>
          ) : null}
          {publishLabel ? (
            <View
              style={[
                styles.contextBadge,
                {
                  backgroundColor: route.published_to_catalog
                    ? publishNeedsRefresh
                      ? colors.warning
                      : colors.accent
                    : publishNeedsRefresh
                      ? colors.warning
                      : colors.primarySoft,
                  borderColor: route.published_to_catalog
                    ? publishNeedsRefresh
                      ? colors.warning
                      : colors.accent
                    : publishNeedsRefresh
                      ? colors.warning
                      : colors.primarySoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.contextBadgeText,
                  !route.published_to_catalog ? { color: colors.primaryDark } : null,
                ]}
              >
                ☁ {publishLabel}
              </Text>
            </View>
          ) : null}
          {route.last_ascent_date ? (
            <Text style={styles.lastAscentText}>Naposledy lezená {formatStoredDate(route.last_ascent_date)}</Text>
          ) : null}
          {route.description ? (
            <Text style={styles.description} numberOfLines={2}>{route.description}</Text>
          ) : null}
          {!route.synced && <Text style={styles.unsyncedBadge}>Nesynchro</Text>}
        </View>
      </TouchableOpacity>
      {hasActions ? (
        <View style={styles.actionRow}>
          {onToggleFavorite ? (
            <TouchableOpacity
              style={[styles.actionButton, route.favorite && styles.actionButtonActive]}
              onPress={onToggleFavorite}
            >
              <Text style={[styles.actionButtonText, route.favorite && styles.actionButtonTextActive]}>
                {route.favorite ? '★ Oblíbená' : '☆ Oblíbit'}
              </Text>
            </TouchableOpacity>
          ) : null}
          {onAddAscent ? (
            <TouchableOpacity style={styles.actionButtonPrimary} onPress={onAddAscent}>
              <Text style={styles.actionButtonPrimaryText}>+ Výstup</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function getTypeAccents(colors: AppColors): Record<string, string> {
  return {
    sport: colors.primary,
    boulder: '#8B7355',
    trad: '#A0522D',
    indoor: '#6366F1',
  };
}

function getStatusAccents(colors: AppColors): Record<string, string> {
  return {
    wishlist: colors.warning,
    project: '#7C5CBF',
    sent: colors.success,
    retired: '#8B9591',
  };
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginHorizontal: 16,
    marginVertical: 8,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  photo: { width: '100%', height: 160, backgroundColor: colors.surfaceMuted },
  content: { padding: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  name: { fontSize: 18, fontWeight: '800', color: colors.text, flex: 1, marginRight: 10, letterSpacing: 0.2 },
  gradeBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2,
  },
  gradeText: { color: colors.textOnDark, fontWeight: '800', fontSize: 14, letterSpacing: 0.3 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  type: { fontSize: 13, color: colors.textMuted, textTransform: 'capitalize', fontWeight: '500' },
  contextBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 4,
    borderWidth: 1.5,
  },
  contextBadgeText: { color: colors.textOnDark, fontWeight: '700', fontSize: 11, letterSpacing: 0.2 },
  lastAscentText: {
    marginTop: 8,
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  description: { fontSize: 13, color: colors.textMuted, marginTop: 6, lineHeight: 18 },
  unsyncedBadge: {
    marginTop: 8,
    alignSelf: 'flex-start',
    fontSize: 11,
    color: colors.warning,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  actionButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    paddingVertical: 12,
    alignItems: 'center',
  },
  actionButtonActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  actionButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.2,
  },
  actionButtonTextActive: {
    color: colors.textOnDark,
  },
  actionButtonPrimary: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  actionButtonPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textOnDark,
    letterSpacing: 0.2,
  },
  });
}
