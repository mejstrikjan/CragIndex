import React from 'react';
import { StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import type * as ImagePicker from 'expo-image-picker';
import { pickPhotoAsset, PhotoSource } from '../services/photoSource';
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
  const pick = async (source: PhotoSource) => {
    const asset = await pickPhotoAsset(source, {
      quality: 0.8,
      allowsEditing: true,
      aspect: [4, 3],
      base64: output === 'dataUri',
    });
    if (asset) {
      onPhotoSelected(resolveSelectedPhoto(asset, output));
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
          <ListRow icon="camera" title="Vyfotit" onPress={() => void pick('camera')} hideChevron />
          <ListRow icon="image" title="Vybrat z galerie" onPress={() => void pick('library')} hideChevron />
        </ListGroup>
      )}
    </FormField>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 200 },
});
