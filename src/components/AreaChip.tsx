import { areaIconThumbUri } from '../utils/areaIcon';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Area, ROUTE_TYPE_OPTIONS } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { spacing } from '../theme/tokens';
import { formatRouteCount } from '../utils/plural';
import { Icon } from './Icon';

interface Props {
  area: Area;
  routeCount: number;
  onPress: () => void;
  onToggleFavorite?: () => void;
}

export function AreaChip({ area, routeCount, onPress, onToggleFavorite }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const typeOption = ROUTE_TYPE_OPTIONS.find((option) => option.value === area.type);
  const meta = [typeOption?.label, formatRouteCount(routeCount)].filter(Boolean).join(' • ');

  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
        <View style={styles.previewWrap}>
          {area.preview_uri ? (
            <Image source={{ uri: areaIconThumbUri(area.preview_uri) ?? undefined }} style={styles.preview} />
          ) : (
            <View style={[styles.preview, styles.previewFallback]}>
              <Icon name={typeOption?.icon ?? 'boulder'} size={26} color={colors.primary} />
            </View>
          )}
          {area.favorite ? (
            <View style={styles.favoriteBadge}>
              <Icon name="star" size={11} color={colors.textOnDark} />
            </View>
          ) : null}
        </View>
        <Text style={styles.name} numberOfLines={1}>
          {area.name}
        </Text>
        <Text style={styles.meta}>{meta}</Text>
      </TouchableOpacity>
      {onToggleFavorite ? (
        <TouchableOpacity
          style={[styles.favoriteButton, area.favorite && styles.favoriteButtonActive]}
          onPress={onToggleFavorite}
        >
          <Icon
            name="star"
            size={12}
            color={area.favorite ? colors.textOnDark : colors.textMuted}
          />
          <Text style={[styles.favoriteButtonText, area.favorite && styles.favoriteButtonTextActive]}>
            {area.favorite ? 'Oblíbená' : 'Oblíbit'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  card: {
    width: 110,
    marginRight: 14,
    alignItems: 'center',
  },
  previewWrap: {
    width: 80,
    height: 80,
    borderRadius: 20,
    overflow: 'hidden',
    marginBottom: 10,
    backgroundColor: colors.primarySoft,
    borderWidth: 3,
    borderColor: colors.surface,
    position: 'relative',
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  preview: {
    width: '100%',
    height: '100%',
  },
  previewFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  favoriteBadge: {
    position: 'absolute',
    right: 4,
    top: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.star,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  name: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  meta: {
    marginTop: 3,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.1,
  },
  favoriteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  favoriteButtonActive: {
    backgroundColor: colors.star,
    borderColor: colors.star,
  },
  favoriteButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  favoriteButtonTextActive: {
    color: colors.textOnDark,
  },
  });
}
