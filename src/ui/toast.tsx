import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme';

type ToastVariant = 'success' | 'error' | 'info';

export interface ToastOptions {
  title: string;
  message?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastContextValue {
  show: (options: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();

  const [toast, setToast] = useState<(ToastOptions & { id: string }) | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-12)).current;

  const clearTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: -12, duration: 160, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) {
        setToast(null);
      }
    });
  }, [clearTimer, opacity, translateY]);

  const show = useCallback(
    (options: ToastOptions) => {
      const durationMs = Math.max(800, options.durationMs ?? 2600);
      clearTimer();
      setToast({
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        title: options.title,
        message: options.message,
        variant: options.variant ?? 'info',
        durationMs,
      });

      opacity.stopAnimation();
      translateY.stopAnimation();
      opacity.setValue(0);
      translateY.setValue(-12);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: 0, duration: 180, useNativeDriver: true }),
      ]).start();

      hideTimerRef.current = setTimeout(() => hide(), durationMs);
    },
    [clearTimer, hide, opacity, translateY]
  );

  const value = useMemo<ToastContextValue>(() => ({ show }), [show]);

  const variant = toast?.variant ?? 'info';
  const accentColor =
    variant === 'success' ? colors.success : variant === 'error' ? colors.danger : colors.primary;
  const surface = isDark ? colors.surfaceDark : colors.surface;

  return (
    <ToastContext.Provider value={value}>
      {children}
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {toast ? (
          <View pointerEvents="box-none" style={[styles.host, { paddingTop: insets.top + 10 }]}>
            <Animated.View
              style={[
                styles.card,
                {
                  backgroundColor: surface,
                  borderColor: colors.border,
                  opacity,
                  transform: [{ translateY }],
                },
              ]}
            >
              <View style={[styles.accent, { backgroundColor: accentColor }]} />
              <Pressable
                onPress={hide}
                accessibilityRole="button"
                accessibilityLabel="Skrýt oznámení"
                style={styles.content}
              >
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
                  {toast.title}
                </Text>
                {toast.message ? (
                  <Text style={[styles.message, { color: colors.textMuted }]} numberOfLines={4}>
                    {toast.message}
                  </Text>
                ) : null}
              </Pressable>
            </Animated.View>
          </View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside ToastProvider.');
  }
  return context;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  accent: {
    width: 4,
  },
  content: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 4,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  message: {
    fontSize: 13,
    lineHeight: 18,
  },
});

