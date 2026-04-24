import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, Text } from 'react-native';
import { useAppTheme } from '../theme';

interface TabBarIconProps {
  name: string;
  focused: boolean;
  badge?: number;
}

const TAB_ICONS: Record<string, { active: string; inactive: string }> = {
  Home: { active: '🏔️', inactive: '⛰️' },
  Logbook: { active: '📖', inactive: '📕' },
  Map: { active: '🗺️', inactive: '🧭' },
  Catalog: { active: '📂', inactive: '🗂️' },
  Profile: { active: '👤', inactive: '👥' },
};

export function TabBarIcon({ name, focused, badge }: TabBarIconProps) {
  const { colors } = useAppTheme();
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(focused ? 1 : 0.6)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: focused ? 1.15 : 1,
        friction: 5,
        tension: 100,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: focused ? 1 : 0.6,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [focused, scaleAnim, opacityAnim]);

  const iconConfig = TAB_ICONS[name] || { active: '❓', inactive: '❓' };
  const icon = focused ? iconConfig.active : iconConfig.inactive;

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.iconContainer,
          focused && { backgroundColor: colors.primarySoft },
          {
            transform: [{ scale: scaleAnim }],
            opacity: opacityAnim,
          },
        ]}
      >
        <Text style={styles.icon}>{icon}</Text>
      </Animated.View>
      {badge && badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.accent }]}>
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
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    fontSize: 22,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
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
