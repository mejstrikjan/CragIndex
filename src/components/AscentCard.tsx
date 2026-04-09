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
    onsight: { label: 'On-sight', icon: '👁️', color: '#6E4E94' },
    flash: { label: 'Flash', icon: '⚡', color: colors.accent },
    redpoint: { label: 'Redpoint', icon: '🔴', color: colors.primaryDark },
    toprope: { label: 'Top rope', icon: '🪢', color: '#3E7B8C' },
    project: { label: 'Projekt', icon: '🎯', color: '#4F6E8F' },
  };
}

function getCategoryLabels(colors: AppColors): Record<string, { label: string; color: string }> {
  return {
    training: { label: 'Trénink', color: colors.surfaceMuted },
    trip: { label: 'Výjezd', color: colors.primarySoft },
    milestone: { label: 'Milník', color: '#F6D9A8' },
    competition: { label: 'Závody', color: '#E6D7C7' },
  };
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: 10,
    marginHorizontal: 16, marginVertical: 4,
    padding: 12, elevation: 2,
    shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1, shadowRadius: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressableArea: {
    padding: 12,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  left: { flex: 1, marginRight: 8 },
  date: { fontSize: 13, color: colors.textMuted },
  routeName: { fontSize: 15, fontWeight: '600', color: colors.text, marginTop: 2 },
  badge: {
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6,
  },
  badgeText: { color: colors.textOnDark, fontSize: 11, fontWeight: '600' },
  footer: { marginTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  success: { fontSize: 13, color: colors.textMuted },
  categoryBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  categoryBadgeText: { fontSize: 11, color: colors.text, fontWeight: '700' },
  notes: { fontSize: 13, color: colors.textMuted, marginTop: 4, fontStyle: 'italic' },
  actionRow: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    alignItems: 'flex-end',
  },
  deleteBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E5B2AA',
    backgroundColor: '#FBE8E5',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deleteBtnText: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '700',
  },
  });
}
