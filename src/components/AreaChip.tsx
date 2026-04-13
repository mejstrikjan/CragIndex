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
  previewEmoji: {
    fontSize: 32,
  },
  favoriteBadge: {
    position: 'absolute',
    right: 4,
    top: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  favoriteBadgeText: {
    fontSize: 13,
    color: colors.textOnDark,
    fontWeight: '700',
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
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  favoriteButtonActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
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
