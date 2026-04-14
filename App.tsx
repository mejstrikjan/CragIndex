import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppNavigator } from './src/navigation/AppNavigator';
import { SyncAuthProvider } from './src/auth/SyncAuthContext';
import { AppThemeProvider, useAppTheme } from './src/theme';
import { ToastProvider } from './src/ui/toast';

export default function App() {
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <AppShell />
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

function AppShell() {
  const { colors, isDark, isReady } = useAppTheme();

  if (!isReady) {
    return (
      <View style={[styles.bootSplash, { backgroundColor: colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={[styles.bootBadge, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
          <Text style={styles.bootEmoji}>🧗</Text>
        </View>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.appRoot, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <SyncAuthProvider>
        <ToastProvider>
          <AppNavigator />
        </ToastProvider>
      </SyncAuthProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
  },
  bootSplash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  bootBadge: {
    width: 84,
    height: 84,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  bootEmoji: {
    fontSize: 38,
  },
});
