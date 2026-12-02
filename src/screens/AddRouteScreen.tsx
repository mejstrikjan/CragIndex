import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Alert, KeyboardAvoidingView, Platform } from 'react-native';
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
import { Button } from '../components/Button';
import { Chip, ChipRow } from '../components/Chip';
import { FormField, TextField } from '../components/Form';
import { HoldTile } from '../components/HoldTile';
import { ListGroup, ListRow } from '../components/ListRow';
import { radius, spacing, typography } from '../theme/tokens';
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
            <View style={styles.catalogNoticeHeader}>
              <Icon name="catalog" size={16} color={colors.primaryDark} />
              <Text style={styles.catalogNoticeEyebrow}>Otevřená databáze</Text>
            </View>
            <Text style={styles.catalogNoticeTitle}>{catalogEditorTitle}</Text>
            <Text style={styles.catalogNoticeText}>{catalogEditorText}</Text>
            {catalogEditorMeta ? (
              <Text style={styles.catalogNoticeMeta}>{catalogEditorMeta}</Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Základní údaje</Text>

        <FormField label="Název cesty *">
          <TextField value={name} onChangeText={setName} placeholder="např. Stěna smrti" />
        </FormField>

        <FormField label="Autor cesty">
          <TextField value={authorName} onChangeText={setAuthorName} placeholder="např. Adam Ondra" />
        </FormField>

        <FormField label="Do systému přidal">
          <TextField value={uploadedByName} onChangeText={setUploadedByName} placeholder="např. honza" />
        </FormField>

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

        <FormField label="Datum vytvoření cesty">
          {/* Celý řádek je jedno tlačítko, aby si čtečka nesla popisek
              i nápovědu; ListRow sám je jen vzhled. */}
          <TouchableOpacity
            onPress={openRouteDatePicker}
            activeOpacity={0.6}
            accessibilityRole="button"
            accessibilityLabel={`Datum vytvoření cesty: ${formatDateForDisplay(selectedRouteDate)}`}
            accessibilityHint="Otevře výběr data"
          >
            <ListGroup>
              <ListRow
                icon="calendar"
                title={formatDateForDisplay(selectedRouteDate)}
                subtitle="Vybrané datum"
                value="Změnit"
              />
            </ListGroup>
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
        </FormField>

        {type === 'indoor' ? (
          <FormField label="Barva cesty / stěny">
            {/* Barva jako dlaždice chytu, stejně jako v seznamu cest: uživatel
                vybírá tvar, který pak v seznamu hledá. */}
            <View style={styles.swatchGrid}>
              {(['', ...INDOOR_COLOR_OPTIONS] as IndoorColor[]).map((colorName) => {
                const active = indoorColor === colorName;
                const label = colorName || 'Bez určení';
                return (
                  <TouchableOpacity
                    key={colorName || 'unset-color'}
                    style={[styles.swatch, active && styles.swatchActive]}
                    onPress={() => setIndoorColor(colorName)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Barva: ${label}`}
                    accessibilityState={{ selected: active }}
                  >
                    <View>
                      <HoldTile routeType="indoor" indoorColor={colorName || null} size={36} />
                      {active ? (
                        <View style={styles.swatchCheck}>
                          <Icon name="check" size={10} color={colors.textOnDark} />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[styles.swatchLabel, active && styles.swatchLabelActive]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </FormField>
        ) : (
          <FormField label="Druh skály">
            <ChipRow>
              {ROCK_TYPE_OPTIONS.map((option) => (
                <Chip
                  key={option.value || 'unset-rock'}
                  label={option.label}
                  active={rockType === option.value}
                  onPress={() => setRockType(option.value)}
                />
              ))}
            </ChipRow>
          </FormField>
        )}

        <Text style={styles.sectionTitle}>Hodnocení</Text>

        <FormField label="Kvalita cesty">
          <StarRating rating={rating} onRate={setRating} size={32} label="Kvalita cesty" />
        </FormField>

        <FormField label="Stav cesty">
          <ChipRow>
            {ROUTE_STATUS_OPTIONS.map((option) => (
              <Chip
                key={option.value || 'unset-status'}
                label={option.label}
                // Ikona jde přes <Icon> uvnitř Chipu; jméno glyfu nesmí
                // skončit v textu popisku.
                leadingIcon={option.icon ?? undefined}
                active={routeStatus === option.value}
                onPress={() => setRouteStatus(option.value)}
              />
            ))}
          </ChipRow>
        </FormField>

        <FormField label="Popis">
          <TextField
            value={description}
            onChangeText={setDescription}
            placeholder="Popište cestu — charakter, klíčová místa, tipy..."
            multiline
            numberOfLines={4}
          />
        </FormField>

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
          <ListGroup>
            <View style={styles.hintRow}>
              <View style={styles.hintTile}>
                <Icon name="info" size={20} color={colors.primary} />
              </View>
              <View style={styles.hintCopy}>
                <Text style={styles.hintTitle}>Indoor cesta nepotřebuje vlastní GPS</Text>
                <Text style={styles.hintText}>
                  Pro indoor dává smysl spíš hala a sektor. Přesný bod mapy tu proto schovávám.
                </Text>
              </View>
            </View>
          </ListGroup>
        ) : showLocationPicker ? (
          <>
            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              onLocationChange={(lat, lng) => { setLatitude(lat); setLongitude(lng); }}
              onLocationClear={() => { setLatitude(null); setLongitude(null); }}
            />
            {hasHierarchyLocation ? (
              <ListGroup>
                <ListRow
                  icon="close"
                  title="Skrýt přesnou GPS cesty"
                  onPress={() => {
                    setShowPreciseLocation(false);
                    setLatitude(null);
                    setLongitude(null);
                  }}
                  hideChevron
                />
              </ListGroup>
            ) : null}
          </>
        ) : (
          <ListGroup>
            <View style={styles.hintRow}>
              <View style={styles.hintTile}>
                <Icon name="info" size={20} color={colors.primary} />
              </View>
              <View style={styles.hintCopy}>
                <Text style={styles.hintTitle}>Vybrané místo už stačí</Text>
                <Text style={styles.hintText}>
                  Oblast, skála nebo sektor už máte vyplněné. Přesnou GPS cesty doplňte jen pokud ji opravdu chcete mít zvlášť.
                </Text>
              </View>
            </View>
            <ListRow
              icon="pin"
              title="Přidat přesnou GPS cesty"
              onPress={() => setShowPreciseLocation(true)}
            />
          </ListGroup>
        )}

        <Button
          title={isEditing ? 'Uložit změny' : 'Uložit cestu'}
          onPress={handleSave}
          loading={saving}
          disabled={saving}
          fullWidth
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { flex: 1 },
    scrollContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
    catalogNotice: {
      backgroundColor: colors.primarySoft,
      borderRadius: radius.card,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.primary,
      gap: spacing.xs,
    },
    catalogNoticeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    catalogNoticeEyebrow: {
      ...typography.overline,
      color: colors.primaryDark,
      textTransform: 'uppercase',
    },
    catalogNoticeTitle: {
      ...typography.cardTitle,
      color: colors.text,
      marginTop: spacing.xs,
    },
    catalogNoticeText: {
      ...typography.caption,
      lineHeight: 19,
      color: colors.text,
    },
    catalogNoticeMeta: {
      ...typography.caption,
      color: colors.primaryDark,
      marginTop: spacing.xs,
    },
    // Nadpis sekce je větší než verzálkové popisky polí, aby dlouhý formulář
    // měl čitelné členění a dva popisky se nepletly.
    sectionTitle: {
      ...typography.cardTitle,
      color: colors.text,
      marginTop: spacing.sm,
      marginBottom: -spacing.xs,
    },
    iosDatePickerWrap: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    swatchGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    swatch: {
      // Čtyři do řady; procento místo pevné šířky, ať se mřížka vejde
      // i na úzký displej.
      flexBasis: '22%',
      flexGrow: 0,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    swatchActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    swatchCheck: {
      position: 'absolute',
      top: -spacing.xs,
      right: -spacing.xs,
      width: 18,
      height: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
      borderWidth: 2,
      borderColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatchLabel: {
      ...typography.caption,
      color: colors.textMuted,
    },
    swatchLabelActive: {
      color: colors.text,
      fontWeight: '700',
    },
    hintRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.lg,
    },
    hintTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    hintCopy: { flex: 1, gap: 2 },
    hintTitle: { ...typography.rowTitle, color: colors.text },
    hintText: { ...typography.caption, color: colors.textMuted, lineHeight: 18 },
  });
}
