import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ascent } from '../types';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { formatStoredDate } from '../utils/date';

interface Props {
  ascent: Ascent;
  routeName?: string;
  routeGrade?: string;
  onPress?: () => void;
  onDelete?: () => void;
}

export function AscentCard({ ascent, routeName, routeGrade, onPress, onDelete }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const styleLabels = getStyleLabels(colors);
  const categoryLabels = getCategoryLabels(colors);
  const style = styleLabels[ascent.style] ?? styleLabels.redpoint;
  const dateStr = formatStoredDate(ascent.date);

  const content = (
    <>
      <View style={styles.header}>
        <View style={styles.left}>
          <Text style={styles.date}>{dateStr}</Text>
          {routeName && (
            <Text style={styles.routeName} numberOfLines={1}>
              {routeName} {routeGrade ? `(${routeGrade})` : ''}
            </Text>
          )}
        </View>
        <View style={[styles.badge, { backgroundColor: style.color }]}>
          <Text style={styles.badgeText}>{style.icon} {style.label}</Text>
        </View>
      </View>
      <View style={styles.footer}>
        <View style={styles.metaRow}>
          <Text style={styles.success}>
            {ascent.success ? '✅ Slezeno' : '🔄 Pokus'}
          </Text>
          {ascent.category ? (
            <View style={[styles.categoryBadge, { backgroundColor: categoryLabels[ascent.category]?.color ?? colors.surfaceMuted }]}>
              <Text style={styles.categoryBadgeText}>
                {categoryLabels[ascent.category]?.label ?? ascent.category}
              </Text>
            </View>
          ) : null}
        </View>
        {ascent.notes ? (
          <Text style={styles.notes} numberOfLines={2}>{ascent.notes}</Text>
        ) : null}
      </View>
    </>
  );

  return (
    <View style={styles.card}>
      {onPress ? (
        <TouchableOpacity style={styles.pressableArea} onPress={onPress} activeOpacity={0.7}>
          {content}
        </TouchableOpacity>
      ) : (
        <View style={styles.pressableArea}>
          {content}
        </View>
      )}
      {onDelete ? (
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.deleteBtn} onPress={onDelete}>
            <Text style={styles.deleteBtnText}>🗑 Smazat záznam</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

function getStyleLabels(colors: AppColors): Record<string, { label: string; icon: string; color: string }> {
  return {
    onsight: { label: 'On-sight', icon: '👁️', color: '#7C5CBF' },
    flash: { label: 'Flash', icon: '⚡', color: colors.accent },
    redpoint: { label: 'Redpoint', icon: '🔴', color: colors.danger },
    toprope: { label: 'Top rope', icon: '🪢', color: '#3B82A0' },
    project: { label: 'Projekt', icon: '🎯', color: '#6366F1' },
  };
}

function getCategoryLabels(colors: AppColors): Record<string, { label: string; color: string }> {
  return {
    training: { label: 'Trénink', color: colors.surfaceMuted },
    trip: { label: 'Výjezd', color: colors.primarySoft },
    milestone: { label: 'Milník', color: colors.warning },
    competition: { label: 'Závody', color: colors.accent },
  };
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    marginHorizontal: 0,
    marginVertical: 6,
    elevation: 3,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  pressableArea: {
    padding: 14,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  left: { flex: 1, marginRight: 10 },
  date: { fontSize: 12, color: colors.textMuted, fontWeight: '500', letterSpacing: 0.2 },
  routeName: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 3, letterSpacing: 0.1 },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  badgeText: { color: colors.textOnDark, fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  footer: { marginTop: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  success: { fontSize: 13, color: colors.textMuted, fontWeight: '500' },
  categoryBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  categoryBadgeText: { fontSize: 11, color: colors.text, fontWeight: '700', letterSpacing: 0.1 },
  notes: { fontSize: 13, color: colors.textMuted, marginTop: 6, fontStyle: 'italic', lineHeight: 18 },
  actionRow: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    alignItems: 'flex-end',
  },
  deleteBtn: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.danger,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  deleteBtnText: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  });
}
