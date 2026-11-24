import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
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
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { Icon } from '../components/Icon';
import type { RouteType } from '../types';
import { useDirtyTracker, useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

export function AddAreaScreen() {
  const { colors } = useAppTheme();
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
        <Text style={styles.sectionTitle}>Základní údaje</Text>
        <Text style={styles.label}>Název oblasti *</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="např. Roviště"
          placeholderTextColor={colors.textMuted}
        />

        <RouteTypePicker value={type} onChange={setType} label="Typ oblasti" />

        <TouchableOpacity
          style={[styles.favoriteToggle, favorite && styles.favoriteToggleActive]}
          onPress={() => setFavorite((current) => !current)}
        >
          <Icon name="star" size={14} color={favorite ? colors.textOnDark : colors.textMuted} />
          <Text style={[styles.favoriteToggleText, favorite && styles.favoriteToggleTextActive]}>
            {favorite ? 'Oblíbená oblast' : 'Přidat mezi oblíbené'}
          </Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Preview ikona oblasti</Text>
        <PhotoPicker
          photoUri={previewUri}
          onPhotoSelected={setPreviewUri}
          onPhotoRemoved={() => setPreviewUri(null)}
          output="dataUri"
        />

        <Text style={styles.sectionTitle}>Mapa</Text>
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

        <TouchableOpacity
          style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={saving}
        >
          <Text style={styles.saveButtonText}>
            {saving ? 'Ukládám...' : isEditing ? 'Uložit oblast' : 'Vytvořit oblast'}
          </Text>
        </TouchableOpacity>

        {isEditing ? (
          <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
            <Text style={styles.deleteButtonText}>Smazat oblast</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  scrollContent: { padding: 18, paddingBottom: 48 },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginTop: 20,
    marginBottom: 12,
    letterSpacing: 0.3,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 8, letterSpacing: 0.1 },
  input: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.text,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginBottom: 14,
  },
  favoriteToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 6,
  },
  favoriteToggleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  favoriteToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.1,
  },
  favoriteToggleTextActive: {
    color: colors.textOnDark,
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 17,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 24,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveButtonDisabled: { opacity: 0.55 },
  saveButtonText: { color: colors.textOnDark, fontSize: 17, fontWeight: '800', letterSpacing: 0.3 },
  deleteButton: {
    backgroundColor: colors.danger,
    paddingVertical: 17,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 14,
  },
  deleteButtonText: { color: colors.textOnDark, fontSize: 17, fontWeight: '700', letterSpacing: 0.2 },
  });
}
