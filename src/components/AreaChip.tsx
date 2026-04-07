import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Area, ROUTE_TYPE_OPTIONS } from '../types';
import { colors } from '../theme/colors';

interface Props {
  area: Area;
  routeCount: number;
  onPress: () => void;
}

export function AreaChip({ area, routeCount, onPress }: Props) {
  const typeOption = ROUTE_TYPE_OPTIONS.find((option) => option.value === area.type);
  const meta = [typeOption?.label, `${routeCount} cest`].filter(Boolean).join(' • ');

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.previewWrap}>
        {area.preview_uri ? (
          <Image source={{ uri: area.preview_uri }} style={styles.preview} />
        ) : (
          <View style={[styles.preview, styles.previewFallback]}>
            <Text style={styles.previewEmoji}>{typeOption?.icon ?? '🪨'}</Text>
          </View>
        )}
      </View>
      <Text style={styles.name} numberOfLines={1}>
        {area.name}
      </Text>
      <Text style={styles.meta}>{meta}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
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
});
