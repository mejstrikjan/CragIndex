import React from 'react';
import { StyleSheet, Alert } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { FormField } from './Form';
import { ListGroup, ListRow } from './ListRow';

interface Props {
  photoUri: string | null;
  onPhotoSelected: (uri: string) => void;
  onPhotoRemoved: () => void;
  output?: 'uri' | 'dataUri';
  /** Popisek pole. */
  label?: string;
}

function resolveSelectedPhoto(
  asset: ImagePicker.ImagePickerAsset,
  output: 'uri' | 'dataUri'
): string {
  if (output === 'dataUri' && asset.base64) {
    const mimeType = asset.mimeType ?? 'image/jpeg';
    return `data:${mimeType};base64,${asset.base64}`;
  }

  return asset.uri;
}

export function PhotoPicker({
  photoUri,
  onPhotoSelected,
  onPhotoRemoved,
  output = 'uri',
  label = 'Fotografie',
}: Props) {
  const pickFromGallery = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Oprávnění', 'Pro výběr fotek je potřeba přístup ke galerii.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: true,
      aspect: [4, 3],
      base64: output === 'dataUri',
    });
    if (!result.canceled && result.assets[0]) {
      onPhotoSelected(resolveSelectedPhoto(result.assets[0], output));
    }
  };

  return (
    <FormField label={label}>
      {photoUri ? (
        // Náhled a akce v jedné kartě, aby bylo jasné, k čemu „Odebrat“ patří.
        <ListGroup>
          <Image source={{ uri: photoUri }} style={styles.preview} />
          <ListRow icon="trash" title="Odebrat" onPress={onPhotoRemoved} destructive hideChevron />
        </ListGroup>
      ) : (
        <ListGroup>
          <ListRow icon="image" title="Vybrat z galerie" onPress={pickFromGallery} hideChevron />
        </ListGroup>
      )}
    </FormField>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 200 },
});
