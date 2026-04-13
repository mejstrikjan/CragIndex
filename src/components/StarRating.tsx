import React from 'react';
import { View, TouchableOpacity, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../theme';

interface Props {
  rating: number;
  onRate?: (rating: number) => void;
  size?: number;
  readonly?: boolean;
}

export function StarRating({ rating, onRate, size = 28, readonly = false }: Props) {
  const { colors } = useAppTheme();
  const activeColor = colors.accent;
  const inactiveColor = colors.border;

  return (
    <View style={styles.container}>
      {[1, 2, 3, 4, 5].map((star) => (
        <TouchableOpacity
          key={star}
          disabled={readonly}
          onPress={() => onRate?.(star)}
          style={styles.starButton}
        >
          <Text style={[styles.star, { fontSize: size, color: star <= rating ? activeColor : inactiveColor }]}>
            {star <= rating ? '\u2605' : '\u2606'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  starButton: {
    padding: 3,
  },
  star: {
    marginHorizontal: 1,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
