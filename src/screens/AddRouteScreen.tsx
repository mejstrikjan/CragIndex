import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet, TouchableOpacity, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  DEFAULT_GRADE_SYSTEM_BY_TYPE,
  GradeSystem,
  IndoorColor,
  INDOOR_COLOR_OPTIONS,
  ROCK_TYPE_OPTIONS,
  RockType,
  ROUTE_STATUS_OPTIONS,
  RouteStatus,
  RouteType,
} from '../types';
import { insertRoute, updateRoute, getRouteById } from '../database/routeRepository';
import { getSyncAccount } from '../database/syncRepository';
import { StarRating } from '../components/StarRating';
import { GradePicker } from '../components/GradePicker';
import { PhotoPicker } from '../components/PhotoPicker';
import { RouteTypePicker } from '../components/RouteTypePicker';
import { LocationPicker } from '../components/LocationPicker';
import { HierarchyPicker } from '../components/HierarchyPicker';
import { SkeletonForm } from '../components/Skeleton';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { Icon } from '../components/Icon';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { formatDateForDisplay, getTodayStoredDate, parseStoredDate, toStoredDate } from '../utils/date';
import { useDirtyTracker, useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

export function AddRouteScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'AddRoute'>>();
  const editId = route.params?.routeId;
  const isEditing = !!editId;

  const [name, setName] = useState('');
  const [gradeSystem, setGradeSystem] = useState<GradeSystem>('French');
  const [grade, setGrade] = useState('');
  const [type, setType] = useState<RouteType>('sport');
  const [description, setDescription] = useState('');
  const [rating, setRating] = useState(0);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [rockType, setRockType] = useState<RockType>('');
  const [indoorColor, setIndoorColor] = useState<IndoorColor>('');
  const [authorName, setAuthorName] = useState('');
  const [uploadedByName, setUploadedByName] = useState('');
  const [routeDate, setRouteDate] = useState(getTodayStoredDate());
  const [routeStatus, setRouteStatus] = useState<RouteStatus>('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  // Nová cesta zakládaná z rozcestníku oblasti nebo ze seznamu sektoru si
  // lokaci předvyplní. Dřív se vybírala vždy ručně třemi vnořenými modaly, i
  // když aplikace oblast i sektor znala z běžící session - bylo to šest
  // klepnutí za něco, co se dalo odvodit.
  const [areaId, setAreaId] = useState<string | null>(route.params?.areaId ?? null);
  const [cragId, setCragId] = useState<string | null>(route.params?.cragId ?? null);
  const [sectorId, setSectorId] = useState<string | null>(route.params?.sectorId ?? null);
  const [saving, setSaving] = useState(false);
  // U nové cesty se čeká i na doplnění „Do systému přidal“ z účtu, aby se
  // předvyplnění nepočítalo jako uživatelská změna.
  const [loaded, setLoaded] = useState(false);
  const [userChangedGradeSystem, setUserChangedGradeSystem] = useState(false);
  const [showIosDatePicker, setShowIosDatePicker] = useState(false);
  const [showPreciseLocation, setShowPreciseLocation] = useState(false);
  const [catalogEditorContext, setCatalogEditorContext] = useState<{
    source: string | null;
    published: boolean;
  } | null>(null);

  useEffect(() => {
    if (!editId) return;
    getRouteById(editId).then((r) => {
      if (r) {
        setName(r.name);
        setGradeSystem(r.grade_system);
        setGrade(r.grade);
        setType(r.type);
        setDescription(r.description);
        setRating(r.rating);
        setPhotoUri(r.photo_uri);
        setRockType(r.rock_type);
        setIndoorColor(r.indoor_color);
        setAuthorName(r.author_name);
        setUploadedByName(r.uploaded_by_name);
        setRouteDate(r.route_date || getTodayStoredDate());
        setRouteStatus(r.route_status);
        setLatitude(r.latitude);
        setLongitude(r.longitude);
        setAreaId(r.area_id);
        setCragId(r.crag_id);
        setSectorId(r.sector_id);
        setCatalogEditorContext(
          r.catalog_route_id || r.published_catalog_id
            ? {
                source: r.catalog_source ?? null,
                published: Boolean(r.published_to_catalog || r.published_catalog_id),
              }
            : null
        );
        setUserChangedGradeSystem(true);
        setShowPreciseLocation(r.latitude !== null && r.longitude !== null);
      }
      setLoaded(true);
    });
  }, [editId]);

  useEffect(() => {
    if (isEditing || uploadedByName.trim()) {
      return;
    }

    getSyncAccount()
      .then((account) => {
        if (account.profile?.username) {
          setUploadedByName(account.profile.username);
        }
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [isEditing, uploadedByName]);

  useEffect(() => {
    if (isEditing || userChangedGradeSystem) {
      return;
    }

    const nextSystem = DEFAULT_GRADE_SYSTEM_BY_TYPE[type];
    if (gradeSystem !== nextSystem) {
      setGradeSystem(nextSystem);
      setGrade('');
    }
  }, [gradeSystem, isEditing, type, userChangedGradeSystem]);

  useEffect(() => {
    if (type === 'indoor') {
      setRockType('');
      setLatitude(null);
      setLongitude(null);
      setShowPreciseLocation(false);
      if (cragId !== null) {
        setCragId(null);
        setSectorId(null);
      }
      return;
    }
    setIndoorColor('');
  }, [type, cragId]);

  useEffect(() => {
    if (latitude !== null && longitude !== null) {
      setShowPreciseLocation(true);
    }
  }, [latitude, longitude]);

  const dirty = useDirtyTracker(
    {
      name,
      gradeSystem,
      grade,
      type,
      description,
      rating,
      photoUri,
      rockType,
      indoorColor,
      authorName,
      uploadedByName,
      routeDate,
      routeStatus,
      latitude,
      longitude,
      areaId,
      cragId,
      sectorId,
    },
    loaded
  );
  const { markSaved } = useUnsavedChangesGuard({
    dirty,
    message: isEditing
      ? 'Cesta má neuložené úpravy. Když teď odejdete, změny se neuloží.'
      : 'Rozdělaná cesta se neuloží. Opravdu chcete odejít?',
  });

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Chyba', 'Zadejte název cesty.');
      return;
    }
    setSaving(true);
    try {
      let savedRouteId = editId ?? null;
      if (isEditing) {
        await updateRoute(editId, {
          name: name.trim(),
          grade,
          grade_system: gradeSystem,
          type,
          description: description.trim(),
          rating,
          latitude,
          longitude,
          area_id: areaId,
          crag_id: cragId,
          sector_id: sectorId,
          photo_uri: photoUri,
          rock_type: type === 'indoor' ? '' : rockType,
          indoor_color: type === 'indoor' ? indoorColor : '',
          author_name: authorName.trim(),
          uploaded_by_name: uploadedByName.trim(),
          route_date: routeDate,
          route_status: routeStatus,
        });
      } else {
        savedRouteId = await insertRoute({
          name: name.trim(),
          grade,
          grade_system: gradeSystem,
          type,
          description: description.trim(),
          rating,
          latitude,
          longitude,
          area_id: areaId,
          crag_id: cragId,
          sector_id: sectorId,
          photo_uri: photoUri,
          rock_type: type === 'indoor' ? '' : rockType,
          indoor_color: type === 'indoor' ? indoorColor : '',
          author_name: authorName.trim(),
          uploaded_by_name: uploadedByName.trim(),
          route_date: routeDate,
          route_status: routeStatus,
          favorite: false,
        });
      }
      markSaved();
      if (route.params?.returnToRouteDetail && savedRouteId) {
        navigation.replace('RouteDetail', { routeId: savedRouteId });
      } else {
        navigation.goBack();
      }
    } catch (error) {
      console.error('Save route error:', error);
      Alert.alert('Chyba', `Nepodařilo se uložit cestu: ${error}`);
    } finally {
      setSaving(false);
    }
  };

  const selectedRouteDate = parseStoredDate(routeDate);

  const handleRouteDateChange = (event: DateTimePickerEvent, pickedDate?: Date) => {
    if (Platform.OS === 'ios') {
      if (event.type === 'dismissed') {
        setShowIosDatePicker(false);
        return;
      }
      if (pickedDate) {
        setRouteDate(toStoredDate(pickedDate));
      }
      return;
    }

    if (event.type === 'set' && pickedDate) {
      setRouteDate(toStoredDate(pickedDate));
    }
  };

  const openRouteDatePicker = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: selectedRouteDate,
        mode: 'date',
        is24Hour: true,
        onChange: handleRouteDateChange,
      });
      return;
    }

    setShowIosDatePicker((current) => !current);
  };

  const hasHierarchyLocation = Boolean(areaId || cragId || sectorId);
  const showLocationPicker = type !== 'indoor' && (!hasHierarchyLocation || showPreciseLocation);
  const catalogEditorTitle = !catalogEditorContext
    ? null
    : catalogEditorContext.published
      ? 'Trasa je navázaná na otevřenou databázi'
      : 'Upravujete pracovní kopii veřejné trasy';
  const catalogEditorText = !catalogEditorContext
    ? null
    : catalogEditorContext.published
      ? 'Uložením měníte jen lokální verzi. Až pak v detailu cesty znovu spustíte zveřejnění, pošle se aktualizace odpovídajícího veřejného záznamu.'
      : 'Tohle je lokální pracovní kopie veřejné trasy. Uložení zatím upraví jen vaši lokální verzi, další publish z detailu cesty odešle návrh změny existujícího veřejného záznamu.';
  const catalogEditorMeta = catalogEditorContext?.source
    ? `Zdroj katalogového záznamu: ${catalogEditorContext.source}`
    : null;

  if (!loaded) {
    return (
      <View style={[styles.container, styles.scrollContent]}>
        <SkeletonForm fields={5} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        // Bez tohohle první klepnutí při otevřené klávesnici jen zavře
        // klávesnici a tlačítko se netrefí napoprvé.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {catalogEditorTitle && catalogEditorText ? (
          <View style={styles.catalogNotice}>
            <Text style={styles.catalogNoticeEyebrow}>Otevřená databáze</Text>
            <Text style={styles.catalogNoticeTitle}>{catalogEditorTitle}</Text>
            <Text style={styles.catalogNoticeText}>{catalogEditorText}</Text>
            {catalogEditorMeta ? (
              <Text style={styles.catalogNoticeMeta}>{catalogEditorMeta}</Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Základní údaje</Text>

        <Text style={styles.label}>Název cesty *</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="např. Stěna smrti"
          placeholderTextColor={colors.textMuted}
        />

        <Text style={styles.label}>Autor cesty</Text>
        <TextInput
          style={styles.input}
          value={authorName}
          onChangeText={setAuthorName}
          placeholder="např. Adam Ondra"
          placeholderTextColor={colors.textMuted}
        />

        <Text style={styles.label}>Do systému přidal</Text>
        <TextInput
          style={styles.input}
          value={uploadedByName}
          onChangeText={setUploadedByName}
          placeholder="např. honza"
          placeholderTextColor={colors.textMuted}
        />

        <RouteTypePicker value={type} onChange={setType} />

        <GradePicker
          system={gradeSystem}
          grade={grade}
          onSystemChange={(system) => {
            setUserChangedGradeSystem(true);
            setGradeSystem(system);
          }}
          onGradeChange={setGrade}
        />

        <Text style={styles.label}>Datum vytvoření cesty</Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={openRouteDatePicker}
          accessibilityRole="button"
          accessibilityLabel={`Datum vytvoření cesty: ${formatDateForDisplay(selectedRouteDate)}`}
          accessibilityHint="Otevře výběr data"
        >
          <Text style={styles.dateButtonLabel}>Vybrané datum</Text>
          <Text style={styles.dateButtonValue}>{formatDateForDisplay(selectedRouteDate)}</Text>
        </TouchableOpacity>
        {Platform.OS === 'ios' && showIosDatePicker ? (
          <View style={styles.iosDatePickerWrap}>
            <DateTimePicker
              value={selectedRouteDate}
              mode="date"
              display="inline"
              onChange={handleRouteDateChange}
            />
          </View>
        ) : null}

        {type === 'indoor' ? (
          <>
            <Text style={styles.label}>Barva cesty / stěny</Text>
            <View style={styles.contextRow}>
              <TouchableOpacity
                style={[
                  styles.contextChip,
                  styles.neutralColorChip,
                  indoorColor === '' && styles.neutralColorChipActive,
                ]}
                onPress={() => setIndoorColor('')}
              >
                <Text style={[styles.neutralColorChipText, indoorColor === '' && styles.neutralColorChipTextActive]}>
                  Bez určení
                </Text>
              </TouchableOpacity>
              {INDOOR_COLOR_OPTIONS.map((colorName) => {
                const active = indoorColor === colorName;
                const appearance = getIndoorColorAppearance(colorName);
                return (
                  <TouchableOpacity
                    key={colorName}
                    style={[
                      styles.contextChip,
                      styles.colorChip,
                      appearance ? {
                        backgroundColor: appearance.fill,
                        borderColor: active ? colors.text : appearance.fill,
                      } : null,
                      active && styles.colorChipActive,
                    ]}
                    onPress={() => setIndoorColor(colorName)}
                  >
                    <View
                      style={[
                        styles.colorChipDot,
                        appearance ? {
                          backgroundColor: appearance.text,
                          borderColor: appearance.text,
                        } : null,
                      ]}
                    />
                    {active ? (
                      <Icon
                        name="check"
                        size={12}
                        color={appearance ? appearance.text : colors.textOnDark}
                      />
                    ) : null}
                    <Text
                      style={[
                        styles.colorChipText,
                        appearance ? { color: appearance.text } : null,
                        active && styles.colorChipTextActive,
                      ]}
                    >
                      {colorName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.label}>Druh skály</Text>
            <View style={styles.contextRow}>
              {ROCK_TYPE_OPTIONS.map((option) => {
                const active = rockType === option.value;
                return (
                  <TouchableOpacity
                    key={option.value || 'unset-rock'}
                    style={[styles.contextChip, active && styles.contextChipActive]}
                    onPress={() => setRockType(option.value)}
                  >
                    <Text style={[styles.contextChipText, active && styles.contextChipTextActive]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>Hodnocení</Text>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>Kvalita cesty</Text>
          <StarRating rating={rating} onRate={setRating} size={32} label="Kvalita cesty" />
        </View>

        <Text style={styles.label}>Stav cesty</Text>
        <View style={styles.contextRow}>
          {ROUTE_STATUS_OPTIONS.map((option) => {
            const active = routeStatus === option.value;
            return (
              <TouchableOpacity
                key={option.value || 'unset-status'}
                style={[styles.contextChip, active && styles.contextChipActive]}
                onPress={() => setRouteStatus(option.value)}
              >
                {option.icon ? (
                  <Icon
                    name={option.icon}
                    size={13}
                    color={active ? colors.textOnDark : colors.textMuted}
                  />
                ) : null}
                <Text style={[styles.contextChipText, active && styles.contextChipTextActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>Popis</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={description}
          onChangeText={setDescription}
          placeholder="Popište cestu — charakter, klíčová místa, tipy..."
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
          textAlignVertical="top"
        />

        <Text style={styles.sectionTitle}>Lokace</Text>
        <HierarchyPicker
          areaId={areaId}
          cragId={cragId}
          sectorId={sectorId}
          routeType={type}
          onChange={(a, c, s) => { setAreaId(a); setCragId(c); setSectorId(s); }}
        />

        <Text style={styles.sectionTitle}>Média a GPS</Text>
        <PhotoPicker
          photoUri={photoUri}
          onPhotoSelected={setPhotoUri}
          onPhotoRemoved={() => setPhotoUri(null)}
        />

        {type === 'indoor' ? (
          <View style={styles.locationHint}>
            <Text style={styles.locationHintTitle}>Indoor cesta nepotřebuje vlastní GPS</Text>
            <Text style={styles.locationHintText}>
              Pro indoor dává smysl spíš hala a sektor. Přesný bod mapy tu proto schovávám.
            </Text>
          </View>
        ) : showLocationPicker ? (
          <>
            {hasHierarchyLocation ? (
              <TouchableOpacity
                style={styles.locationToggle}
                onPress={() => {
                  setShowPreciseLocation(false);
                  setLatitude(null);
                  setLongitude(null);
                }}
              >
                <Text style={styles.locationToggleText}>Skrýt přesnou GPS cesty</Text>
              </TouchableOpacity>
            ) : null}
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              onLocationChange={(lat, lng) => { setLatitude(lat); setLongitude(lng); }}
              onLocationClear={() => { setLatitude(null); setLongitude(null); }}
            />
          </>
        ) : (
          <View style={styles.locationHint}>
            <Text style={styles.locationHintTitle}>Vybrané místo už stačí</Text>
            <Text style={styles.locationHintText}>
              Oblast, skála nebo sektor už máte vyplněné. Přesnou GPS cesty doplňte jen pokud ji opravdu chcete mít zvlášť.
            </Text>
            <TouchableOpacity style={styles.locationToggle} onPress={() => setShowPreciseLocation(true)}>
              <Text style={styles.locationToggleText}>Přidat přesnou GPS cesty</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={saving}
        >
          <Text style={styles.saveButtonText}>
            {saving ? 'Ukládám...' : isEditing ? 'Uložit změny' : 'Uložit cestu'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40 },
  catalogNotice: {
    backgroundColor: colors.primarySoft,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.primary,
    marginBottom: 6,
  },
  catalogNoticeEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  catalogNoticeTitle: {
    marginTop: 6,
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  catalogNoticeText: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  catalogNoticeMeta: {
    marginTop: 8,
    fontSize: 12,
    color: colors.primaryDark,
  },
  sectionTitle: {
    fontSize: 18, fontWeight: '700', color: colors.text,
    marginTop: 16, marginBottom: 10,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  input: {
    backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 14,
    paddingVertical: 12, fontSize: 16, borderWidth: 1, borderColor: colors.border,
    marginBottom: 12, color: colors.text,
  },
  dateButton: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  dateButtonLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 4,
  },
  dateButtonValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  iosDatePickerWrap: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: 12,
  },
  contextRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  contextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  contextChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  contextChipText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '700',
  },
  contextChipTextActive: {
    color: colors.textOnDark,
  },
  neutralColorChip: {
    backgroundColor: colors.surfaceMuted,
  },
  neutralColorChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  neutralColorChipText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '700',
  },
  neutralColorChipTextActive: {
    color: colors.textOnDark,
  },
  colorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  colorChipActive: {
    borderWidth: 2,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    elevation: 2,
  },
  colorChipDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  colorChipText: {
    fontSize: 12,
    fontWeight: '800',
  },
  colorChipTextActive: {
    textDecorationLine: 'underline',
  },
  textArea: { minHeight: 100 },
  ratingRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 12,
  },
  saveButton: {
    backgroundColor: colors.primary, paddingVertical: 16, borderRadius: 12,
    alignItems: 'center', marginTop: 20,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: colors.textOnDark, fontSize: 17, fontWeight: '700' },
  locationHint: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  locationHintTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  locationHintText: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 4,
  },
  locationToggle: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  locationToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  });
}
