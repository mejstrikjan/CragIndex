import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ROUTE_TYPE_OPTIONS, RouteType } from '../types';
import { AppColors, useThemedStyles } from '../theme';

interface Props {
  value: RouteType;
  onChange: (type: RouteType) => void;
  label?: string;
}

export function RouteTypePicker({ value, onChange, label = 'Typ cesty' }: Props) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {ROUTE_TYPE_OPTIONS.map((t) => (
          <TouchableOpacity
            key={t.value}
            style={[styles.chip, value === t.value && styles.chipActive]}
            onPress={() => onChange(t.value)}
          >
            <Text style={styles.icon}>{t.icon}</Text>
            <Text style={[styles.chipText, value === t.value && styles.chipTextActive]}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { marginBottom: 12 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  row: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1, paddingVertical: 10, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border, alignItems: 'center',
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primaryDark },
  icon: { fontSize: 20, marginBottom: 2 },
  chipText: { fontSize: 12, color: colors.textMuted },
  chipTextActive: { color: colors.textOnDark, fontWeight: '600' },
  });
}
