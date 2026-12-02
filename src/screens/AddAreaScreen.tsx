import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { PhotoPicker } from '../components/PhotoPicker';
import { MapLocationPicker } from '../components/MapLocationPicker';
import { RouteTypePicker } from '../components/RouteTypePicker';
import { SkeletonForm } from '../components/Skeleton';
import { deleteArea, getAreaById, insertArea, updateArea } from '../database/areaRepository';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useThemedStyles } from '../theme';
import { Button } from '../components/Button';
import { FormField, SwitchRow, TextField } from '../components/Form';
import { ListGroup, ListRow } from '../components/ListRow';
import { spacing } from '../theme/tokens';
import type { RouteType } from '../types';
import { useDirtyTracker, useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

export function AddAreaScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AddArea'>>();
  const areaId = route.params?.areaId;
  const isEditing = !!areaId;

  const [loaded, setLoaded] = useState(!isEditing);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<RouteType>('sport');
  const [favorite, setFavorite] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [mapInteracting, setMapInteracting] = useState(false);

  const dirty = useDirtyTracker(
    { name, type, favorite, previewUri, latitude, longitude },
    loaded
  );
  const { markSaved } = useUnsavedChangesGuard({
    dirty,
    message: isEditing
      ? 'Oblast má neuložené úpravy. Když teď odejdete, změny se neuloží.'
      : 'Rozdělaná oblast se neuloží. Opravdu chcete odejít?',
  });

  useEffect(() => {
    if (!areaId) {
      return;
    }

    let cancelled = false;

    getAreaById(areaId)
      .then((area) => {
        if (cancelled) {
          return;
        }

        if (area) {
          setName(area.name);
          setType(area.type);
          setFavorite(area.favorite);
          setPreviewUri(area.preview_uri);
          setLatitude(area.latitude);
          setLongitude(area.longitude);
        }
        setLoaded(true);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }

        setLoaded(true);
        Alert.alert('Chyba', `Nepodařilo se načíst oblast: ${error}`);
      });

    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Chyba', 'Zadejte název oblasti.');
      return;
    }

    setSaving(true);
    try {
      if (isEditing && areaId) {
        await updateArea(areaId, {
          name: name.trim(),
          type,
          favorite,
          preview_uri: previewUri,
          latitude,
          longitude,
        });
      } else {
        await insertArea({
          name: name.trim(),
          type,
          favorite,
          preview_uri: previewUri,
          latitude,
          longitude,
        });
      }
      markSaved();
      navigation.goBack();
    } catch (error) {
      Alert.alert('Chyba', `Nepodařilo se uložit oblast: ${error}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!areaId) {
      return;
    }

    Alert.alert(
      'Smazat oblast',
      'Opravdu chcete smazat tuto oblast? Smažou se i navázané skály a sektory. Cesty zůstanou zachované, ale odpojí se od této oblasti.',
      [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Smazat',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteArea(areaId);
              markSaved();
              navigation.goBack();
            } catch (error) {
              Alert.alert('Chyba', `Nepodařilo se smazat oblast: ${error}`);
            }
          },
        },
      ]
    );
  };

  if (!loaded) {
    return (
      <View style={[styles.container, styles.scrollContent]}>
        <SkeletonForm fields={4} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        scrollEnabled={!mapInteracting}
        // Bez tohohle první klepnutí při otevřené klávesnici jen zavře
        // klávesnici a tlačítko se netrefí napoprvé.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        nestedScrollEnabled
      >
        <FormField label="Název oblasti *">
          <TextField
            value={name}
            onChangeText={setName}
            placeholder="např. Roviště"
          />
        </FormField>

        <RouteTypePicker value={type} onChange={setType} label="Typ oblasti" />

        <ListGroup>
          <SwitchRow
            icon="star"
            title="Oblíbená oblast"
            subtitle="Oblíbené oblasti se řadí nahoru."
            value={favorite}
            onValueChange={setFavorite}
          />
        </ListGroup>

        <PhotoPicker
          label="Náhled oblasti"
          photoUri={previewUri}
          onPhotoSelected={setPreviewUri}
          onPhotoRemoved={() => setPreviewUri(null)}
          output="dataUri"
        />

        <MapLocationPicker
          latitude={latitude}
          longitude={longitude}
          onInteractionChange={setMapInteracting}
          onLocationChange={(nextLatitude, nextLongitude) => {
            setLatitude(nextLatitude);
            setLongitude(nextLongitude);
          }}
          onLocationClear={() => {
            setLatitude(null);
            setLongitude(null);
          }}
        />

        <Button
          title={saving ? 'Ukládám...' : isEditing ? 'Uložit oblast' : 'Vytvořit oblast'}
          onPress={handleSave}
          disabled={saving}
          fullWidth
        />

        {isEditing ? (
          <ListGroup>
            <ListRow
              icon="trash"
              title="Smazat oblast"
              onPress={handleDelete}
              destructive
              hideChevron
            />
          </ListGroup>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { flex: 1 },
    scrollContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  });
}
