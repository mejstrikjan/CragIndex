import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, ViewStyle, DimensionValue } from 'react-native';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';

interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export function Skeleton({ width = '100%', height = 16, borderRadius = 8, style }: SkeletonProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const animatedValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(animatedValue, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(animatedValue, {
          toValue: 0,
          duration: 1000,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [animatedValue]);

  const opacity = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [0.3, 0.7],
  });

  return (
    <Animated.View
      style={[
        styles.skeleton,
        {
          width,
          height,
          borderRadius,
          opacity,
        },
        style,
      ]}
    />
  );
}

export function SkeletonCard() {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardHeaderContent}>
          <Skeleton width="70%" height={20} borderRadius={10} />
          <Skeleton width="50%" height={14} borderRadius={7} style={{ marginTop: 8 }} />
        </View>
        <Skeleton width={48} height={28} borderRadius={14} />
      </View>
      <View style={styles.badgeRow}>
        <Skeleton width={80} height={24} borderRadius={12} />
        <Skeleton width={60} height={24} borderRadius={12} />
      </View>
      <Skeleton width="100%" height={14} borderRadius={7} style={{ marginTop: 12 }} />
      <Skeleton width="85%" height={14} borderRadius={7} style={{ marginTop: 6 }} />
      <Skeleton width="100%" height={48} borderRadius={14} style={{ marginTop: 16 }} />
    </View>
  );
}

export function SkeletonStatCard() {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.statCard}>
      <Skeleton width={60} height={32} borderRadius={8} />
      <Skeleton width={80} height={12} borderRadius={6} style={{ marginTop: 8 }} />
    </View>
  );
}

export function SkeletonProfileSection() {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.profileSection}>
      <View style={styles.profileHeader}>
        <Skeleton width={80} height={80} borderRadius={40} />
        <Skeleton width={150} height={24} borderRadius={12} style={{ marginTop: 12 }} />
        <Skeleton width={200} height={14} borderRadius={7} style={{ marginTop: 8 }} />
      </View>
      <View style={styles.statsRow}>
        <SkeletonStatCard />
        <SkeletonStatCard />
        <SkeletonStatCard />
      </View>
    </View>
  );
}

export function SkeletonCatalogList() {
  return (
    <View style={{ gap: 14 }}>
      <SkeletonCard />
      <SkeletonCard />
      <SkeletonCard />
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    skeleton: {
      backgroundColor: colors.surfaceMuted,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 12,
      elevation: 4,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    cardHeaderContent: {
      flex: 1,
      marginRight: 12,
    },
    badgeRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
    },
    statCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 16,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    profileSection: {
      marginBottom: 16,
    },
    profileHeader: {
      alignItems: 'center',
      marginBottom: 20,
    },
    statsRow: {
      flexDirection: 'row',
      gap: 10,
    },
  });
}
