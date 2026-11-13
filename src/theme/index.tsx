import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance } from 'react-native';
import { DarkTheme, DefaultTheme, Theme as NavigationTheme } from '@react-navigation/native';
import { darkColors, lightColors, type AppColors } from './colors';
import { getThemePreference, saveThemePreference, type ThemePreference } from '../database/preferencesRepository';

interface AppThemeContextValue {
  colors: AppColors;
  isDark: boolean;
  isReady: boolean;
  /** Co si uživatel vybral — včetně „podle systému“. */
  themePreference: ThemePreference;
  /** Co z volby vyšlo. U „podle systému“ aktuální režim zařízení. */
  resolvedTheme: 'light' | 'dark';
  navigationTheme: NavigationTheme;
  setThemePreference: (theme: ThemePreference) => Promise<void>;
}

const AppThemeContext = createContext<AppThemeContextValue | null>(null);

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>('system');
  const [systemScheme, setSystemScheme] = useState<'light' | 'dark'>(() =>
    Appearance.getColorScheme() === 'dark' ? 'dark' : 'light'
  );
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    getThemePreference()
      .then(setThemePreferenceState)
      .catch(() => setThemePreferenceState('system'))
      .finally(() => setIsReady(true));
  }, []);

  // Bez tohohle posluchače aplikace na přepnutí tmavého režimu v systému
  // nereagovala, dokud se celá nerestartovala.
  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme === 'dark' ? 'dark' : 'light');
    });

    return () => subscription.remove();
  }, []);

  const setThemePreference = useCallback(async (theme: ThemePreference) => {
    setThemePreferenceState(theme);
    await saveThemePreference(theme);
  }, []);

  const resolvedTheme = themePreference === 'system' ? systemScheme : themePreference;
  const colors = resolvedTheme === 'dark' ? darkColors : lightColors;
  const isDark = resolvedTheme === 'dark';

  const navigationTheme = useMemo<NavigationTheme>(() => ({
    ...(isDark ? DarkTheme : DefaultTheme),
    dark: isDark,
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: colors.surfaceDark,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
  }), [colors, isDark]);

  const value = useMemo<AppThemeContextValue>(() => ({
    colors,
    isDark,
    isReady,
    themePreference,
    resolvedTheme,
    navigationTheme,
    setThemePreference,
  }), [
    colors,
    isDark,
    isReady,
    navigationTheme,
    resolvedTheme,
    setThemePreference,
    themePreference,
  ]);

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

export function useAppTheme(): AppThemeContextValue {
  const context = useContext(AppThemeContext);
  if (!context) {
    throw new Error('useAppTheme must be used inside AppThemeProvider.');
  }

  return context;
}

export function useThemedStyles<T>(factory: (colors: AppColors) => T): T {
  const { colors } = useAppTheme();
  return useMemo(() => factory(colors), [colors, factory]);
}

export type { AppColors, ThemePreference };
