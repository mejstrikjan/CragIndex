import React, { useCallback, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Screen';
import { useToast } from '../ui/toast';
import { addFriendByCode, parseFriendQrPayload } from '../services/friendsService';

/**
 * Načtení QR kódu přítele.
 *
 * Obraz z fotoaparátu se nikam neukládá ani neposílá. Čtečka z něj vytáhne
 * text a na server jde jen kód, a to pouze tehdy, když má naši předponu -
 * cizí QR kódy se zahodí už v telefonu.
 */
export function ScanFriendCodeScreen() {
  const styles = useThemedStyles(createStyles);
  const toast = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [permission, requestPermission] = useCameraPermissions();

  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  // Čtečka hlásí stejný kód několikrát za vteřinu. Ref se přepne dřív, než
  // se stihne překreslit stav, takže se požadavek neodešle dvakrát.
  const lockedRef = useRef(false);

  const handleScanned = useCallback(
    async ({ data }: { data: string }) => {
      if (lockedRef.current) {
        return;
      }

      const code = parseFriendQrPayload(data);
      if (!code) {
        setHint('Tohle není kód přítele z CragIndexu.');
        return;
      }

      lockedRef.current = true;
      setBusy(true);
      setHint('');
      try {
        const result = await addFriendByCode(code);
        toast.show({
          title: result.created ? 'Přítel přidán' : 'Už jste přátelé',
          message: result.friend.username,
          variant: 'success',
        });
        navigation.goBack();
      } catch (error) {
        setHint(error instanceof Error ? error.message : 'Přidání se nepovedlo.');
        // Krátká pauza, ať se stejný neplatný kód nezkouší v kuse.
        setTimeout(() => {
          lockedRef.current = false;
          setBusy(false);
        }, 2000);
      }
    },
    [navigation, toast]
  );

  if (!permission) {
    return <Screen scroll={false}>{null}</Screen>;
  }

  if (!permission.granted) {
    return (
      <Screen scroll={false}>
        <EmptyState
          icon="camera"
          title="Fotoaparát není povolený"
          description="K načtení QR kódu potřebuje aplikace přístup k fotoaparátu. Kód přítele jde zadat i ručně."
          actionTitle={permission.canAskAgain ? 'Povolit fotoaparát' : 'Otevřít nastavení'}
          onAction={() => {
            if (permission.canAskAgain) {
              void requestPermission();
            } else {
              void Linking.openSettings();
            }
          }}
        />
      </Screen>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onMountError={() => {
          // Zařízení bez fotoaparátu: zbývá ruční zadání kódu.
          toast.show({
            title: 'Fotoaparát není k dispozici',
            message: 'Kód přítele zadejte ručně.',
            variant: 'info',
          });
          navigation.goBack();
        }}
        onBarcodeScanned={busy ? undefined : handleScanned}
      />
      <View style={styles.overlay} pointerEvents="box-none">
        <View style={styles.frame} />
        <View style={styles.caption}>
          <Text style={styles.captionText}>
            {busy ? 'Přidávám…' : hint || 'Namiřte na QR kód, který má přítel v sekci Přátelé.'}
          </Text>
        </View>
        <Button title="Zadat kód ručně" variant="secondary" onPress={() => navigation.goBack()} />
      </View>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#000000',
    },
    overlay: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xl,
      padding: spacing.xl,
    },
    frame: {
      width: 240,
      height: 240,
      borderRadius: radius.card,
      borderWidth: 3,
      borderColor: '#FFFFFF',
    },
    caption: {
      backgroundColor: colors.overlay,
      borderRadius: radius.control,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    captionText: {
      ...typography.body,
      color: '#FFFFFF',
      textAlign: 'center',
    },
  });
}
