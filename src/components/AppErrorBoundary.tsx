import React from 'react';
import { StyleSheet, View } from 'react-native';
import { EmptyState } from './EmptyState';
import { reportError } from '../services/crashReporting';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  failed: boolean;
}

/**
 * Poslední záchrana, když spadne vykreslování.
 *
 * Bez ní React při chybě v renderu odmontuje celý strom a v release buildu
 * zůstane prázdná obrazovka. Takhle se chyba pošle do Crashlytics a uživatel
 * dostane možnost zkusit to znovu, aniž by musel appku zabíjet.
 *
 * Musí být uvnitř `AppThemeProvider`, náhradní obrazovka používá motiv.
 */
export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportError(error, `render: ${info.componentStack ?? ''}`.slice(0, 1000));
  }

  private handleRetry = () => {
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <EmptyState
          icon="warning"
          title="Něco se pokazilo"
          description="Aplikace narazila na neočekávanou chybu. Tvoje data v zařízení zůstala v pořádku."
          actionTitle="Zkusit znovu"
          onAction={this.handleRetry}
        />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
});
