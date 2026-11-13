import React from 'react';
import { View, TouchableOpacity, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../theme';

interface Props {
  rating: number;
  onRate?: (rating: number) => void;
  size?: number;
  readonly?: boolean;
  /** Název hodnocené věci pro čtečku obrazovky. */
  label?: string;
}

export function StarRating({ rating, onRate, size = 28, readonly = false, label = 'Hodnocení' }: Props) {
  const { colors } = useAppTheme();
  const activeColor = colors.accent;
  const inactiveColor = colors.border;

  // Jen pro čtení je hodnocení jediná informace, ne pět tlačítek: čtečka ho
  // ohlásí jako „Hodnocení: 3 z 5“ místo pěti bezejmenných hvězd.
  if (readonly) {
    return (
      <View
        style={styles.container}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${label}: ${rating} z 5`}
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <Text
            key={star}
            style={[styles.star, { fontSize: size, color: star <= rating ? activeColor : inactiveColor }]}
          >
            {star <= rating ? '\u2605' : '\u2606'}
          </Text>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.container} accessibilityLabel={label}>
      {[1, 2, 3, 4, 5].map((star) => (
        <TouchableOpacity
          key={star}
          onPress={() => onRate?.(star)}
          style={styles.starButton}
          accessibilityRole="radio"
          accessibilityLabel={`${label}: ${star} z 5`}
          accessibilityState={{ checked: star === rating }}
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
