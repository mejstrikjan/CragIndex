import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export type PhotoSource = 'camera' | 'library';

/**
 * Jedna fotka z foťáku nebo z galerie.
 *
 * Všechna místa, kde se v aplikaci přidává fotka, jdou přes tuhle funkci,
 * aby se obě cesty chovaly stejně: stejná žádost o oprávnění, stejná hláška
 * při odmítnutí a `null`, když uživatel výběr zruší.
 *
 * Zařízení bez fotoaparátu dostane hlášku a zbývá mu galerie.
 *
 * Foťák potřebuje oprávnění CAMERA v manifestu. To se zapíná v `app.json`
 * (`cameraPermission` u expo-image-picker), takže funguje až od buildu,
 * který ho obsahuje.
 */
export async function pickPhotoAsset(
  source: PhotoSource,
  options: Omit<ImagePicker.ImagePickerOptions, 'mediaTypes'> = {}
): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Oprávnění',
        'Pro focení je potřeba přístup k fotoaparátu. Povolit ho jde v nastavení telefonu.'
      );
      return null;
    }
    try {
      const result = await ImagePicker.launchCameraAsync({ ...options, mediaTypes: ['images'] });
      return result.canceled ? null : (result.assets[0] ?? null);
    } catch {
      // Fotoaparát je v manifestu nepovinný, takže aplikace běží i na
      // zařízeních, která žádný nemají. Tam spuštění fotoaparátu selže.
      Alert.alert(
        'Fotoaparát není k dispozici',
        'Na tomhle zařízení se nepodařilo spustit fotoaparát. Fotku můžete vybrat z galerie.'
      );
      return null;
    }
  }

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert('Oprávnění', 'Pro výběr fotek je potřeba přístup ke galerii.');
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({ ...options, mediaTypes: ['images'] });
  return result.canceled ? null : (result.assets[0] ?? null);
}
