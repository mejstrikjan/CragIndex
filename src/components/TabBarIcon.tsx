import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, Text } from 'react-native';
import { useAppTheme } from '../theme';
import { radius } from '../theme/tokens';
import { Icon, IconName } from './Icon';

interface TabBarIconProps {
  name: string;
  focused: boolean;
  badge?: number;
}

const TAB_ICONS: Record<string, IconName> = {
  Areas: 'pin',
  Logbook: 'logbook',
  Map: 'map',
  Profile: 'profile',
  // Režim oblasti má vlastní, kratší lištu.
  AreaHub: 'pin',
  LeaveArea: 'close',
  // Admin režim má taky vlastní lištu.
  AdminQueue: 'upload',
  AdminReports: 'warning',
  AdminHub: 'check',
};

export function TabBarIcon({ name, focused, badge }: TabBarIconProps) {
  const { colors } = useAppTheme();
  const scaleAnim = useRef(new Animated.Value(focused ? 1 : 0.92)).current;

  useEffect(() => {
    Animated.spring(scaleAnim, {
      toValue: focused ? 1 : 0.92,
      friction: 6,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [focused, scaleAnim]);

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.iconContainer,
          focused && { backgroundColor: colors.primarySoft },
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <Icon
          name={TAB_ICONS[name] ?? 'catalog'}
          size={22}
          color={focused ? colors.primary : colors.textMuted}
        />
      </Animated.View>
      {badge && badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.danger }]}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 32,
  },
  iconContainer: {
    width: 40,
    height: 32,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
