import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { Icon } from './Icon';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  variant?: 'default' | 'elevated' | 'outlined';
}

export function Card({ children, style, onPress, variant = 'default' }: CardProps) {
  const styles = useThemedStyles(createStyles);

  const cardStyles: ViewStyle[] = [
    styles.card,
    variant === 'elevated' && styles.cardElevated,
    variant === 'outlined' && styles.cardOutlined,
    style,
  ].filter(Boolean) as ViewStyle[];

  if (onPress) {
    return (
      <TouchableOpacity style={cardStyles} onPress={onPress} activeOpacity={0.85}>
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={cardStyles}>{children}</View>;
}

interface CardHeaderProps {
  title: string;
  subtitle?: string;
  rightElement?: React.ReactNode;
}

export function CardHeader({ title, subtitle, rightElement }: CardHeaderProps) {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.header}>
      <View style={styles.headerContent}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {rightElement}
    </View>
  );
}

interface CardSectionProps {
  title?: string;
  children: React.ReactNode;
}

export function CardSection({ title, children }: CardSectionProps) {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.section}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

interface CollapsibleCardProps {
  title: string;
  subtitle?: string;
  collapsed: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  badge?: React.ReactNode;
  style?: ViewStyle;
}

export function CollapsibleCard({
  title,
  subtitle,
  collapsed,
  onToggle,
  children,
  badge,
  style,
}: CollapsibleCardProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.card, styles.cardElevated, style]}>
      <TouchableOpacity style={styles.collapsibleHeader} onPress={onToggle} activeOpacity={0.7}>
        <View style={styles.collapsibleHeaderContent}>
          <View style={styles.collapsibleTitleRow}>
            <Text style={styles.title}>{title}</Text>
            {badge}
          </View>
          {subtitle ? <Text style={styles.collapsibleSubtitle}>{subtitle}</Text> : null}
        </View>
        <Icon
          name="chevron"
          size={16}
          color={colors.primaryDark}
          style={collapsed ? undefined : styles.collapseIconOpen}
        />
      </TouchableOpacity>
      {!collapsed && <View style={styles.collapsibleContent}>{children}</View>}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardElevated: {
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    cardOutlined: {
      backgroundColor: 'transparent',
      borderWidth: 1.5,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 12,
    },
    headerContent: {
      flex: 1,
    },
    title: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: 0.2,
    },
    subtitle: {
      marginTop: 4,
      fontSize: 13,
      color: colors.textMuted,
      lineHeight: 19,
    },
    section: {
      marginTop: 14,
    },
    sectionTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 10,
    },
    collapsibleHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    collapsibleHeaderContent: {
      flex: 1,
    },
    collapsibleTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    collapsibleSubtitle: {
      marginTop: 4,
      fontSize: 13,
      color: colors.textMuted,
      lineHeight: 19,
    },
    collapseIconOpen: {
      transform: [{ rotate: '90deg' }],
    },
    collapsibleContent: {
      marginTop: 16,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
}
