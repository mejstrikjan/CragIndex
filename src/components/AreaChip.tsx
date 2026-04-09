import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Area, ROUTE_TYPE_OPTIONS } from '../types';
import { AppColors, useThemedStyles } from '../theme';

interface Props {
  area: Area;
  routeCount: number;
  onPress: () => void;
  onToggleFavorite?: () => void;
}

export function AreaChip({ area, routeCount, onPress, onToggleFavorite }: Props) {
  const styles = useThemedStyles(createStyles);
  const typeOption = ROUTE_TYPE_OPTIONS.find((option) => option.value === area.type);
  const meta = [typeOption?.label, `${routeCount} cest`].filter(Boolean).join(' • ');

  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
        <View style={styles.previewWrap}>
          {area.preview_uri ? (
            <Image source={{ uri: area.preview_uri }} style={styles.preview} />
          ) : (
            <View style={[styles.preview, styles.previewFallback]}>
              <Text style={styles.previewEmoji}>{typeOption?.icon ?? '🪨'}</Text>
            </View>
          )}
          {area.favorite ? (
            <View style={styles.favoriteBadge}>
              <Text style={styles.favoriteBadgeText}>★</Text>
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
          <Text style={[styles.favoriteButtonText, area.favorite && styles.favoriteButtonTextActive]}>
            {area.favorite ? '★ Oblíbená' : '☆ Oblíbit'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  card: {
    width: 104,
    marginRight: 12,
    alignItems: 'center',
  },
  previewWrap: {
    width: 76,
    height: 76,
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 8,
    backgroundColor: colors.primarySoft,
    borderWidth: 2,
    borderColor: colors.surface,
    position: 'relative',
  },
  preview: {
    width: '100%',
    height: '100%',
  },
  previewFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewEmoji: {
    fontSize: 28,
  },
  favoriteBadge: {
    position: 'absolute',
    right: 4,
    top: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#D89C3D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteBadgeText: {
    fontSize: 12,
    color: colors.textOnDark,
    fontWeight: '700',
  },
  name: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  meta: {
    marginTop: 2,
    fontSize: 11,
    color: colors.textMuted,
  },
  favoriteButton: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  favoriteButtonActive: {
    backgroundColor: '#D89C3D',
    borderColor: '#D89C3D',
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
