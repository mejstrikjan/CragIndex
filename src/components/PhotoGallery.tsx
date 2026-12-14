import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { pickPhotoAsset, PhotoSource } from '../services/photoSource';
import { ListGroup, ListRow } from './ListRow';
import { CatalogPhoto, CatalogPhotoTargetKind } from '../types';
import {
  buildCatalogPhotoUri,
  deleteCatalogPhoto,
  fetchCatalogPhotos,
  resolveCatalogPhotoBaseUrl,
  uploadCatalogPhoto,
} from '../services/syncService';
import {
  PreparedPhoto,
  formatPhotoSize,
  preparePhotoForUpload,
} from '../services/imageCompression';
import { getSyncAccount } from '../database/syncRepository';
import {
  loadOfflinePhotoUriMap,
  loadOfflinePhotosForTarget,
  resolveOfflinePhotoUri,
} from '../services/offlinePackageService';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { SectionHint, SectionLabel } from './Screen';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Icon } from './Icon';
import { useToast } from '../ui/toast';
import { pluralize } from '../utils/plural';
import { formatCatalogTimestamp } from '../utils/catalog';

const THUMB_SIZE = 104;
const MAX_CAPTION_LENGTH = 280;

interface Props {
  targetKind: CatalogPhotoTargetKind;
  targetId: string;
  /** Nadpis sekce. Výchozí „Fotky“. */
  label?: string;
}

/**
 * Sdílená galerie fotek k jedné oblasti nebo cestě.
 *
 * Fotky jsou komunitní — co nahraje jeden uživatel, vidí všichni ostatní.
 * V pásu se tahají jen náhledy (~40 kB), plná varianta se stahuje teprve při
 * otevření na celou obrazovku. Zmenšení a kompresi řeší
 * `services/imageCompression.ts` ještě před odesláním, takže po drátě ani do
 * DB nejde nic z původních několika megabajtů.
 */
export function PhotoGallery({ targetKind, targetId, label = 'Fotky' }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [photos, setPhotos] = useState<CatalogPhoto[]>([]);
  const [baseUrl, setBaseUrl] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  /** `photoId|variant` → lokální soubor z offline balíčku. */
  const [offlineUris, setOfflineUris] = useState<Record<string, string>>({});
  const [servedOffline, setServedOffline] = useState(false);

  const [pending, setPending] = useState<PreparedPhoto | null>(null);
  const [caption, setCaption] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [sourceSheetVisible, setSourceSheetVisible] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Lokální soubory z offline balíčku se berou vždycky: jsou rychlejší,
    // nejedou po datech a pod skalami jsou to jediné, co funguje.
    const [account, url, offlineMap] = await Promise.all([
      getSyncAccount().catch(() => null),
      resolveCatalogPhotoBaseUrl().catch(() => ''),
      loadOfflinePhotoUriMap().catch(() => ({})),
    ]);

    setAuthenticated(account?.isAuthenticated ?? false);
    setCurrentUserId(account?.profile?.id?.toLowerCase() ?? null);
    setBaseUrl(url);
    setOfflineUris(offlineMap);

    try {
      const items = await fetchCatalogPhotos(targetKind, targetId);
      setPhotos(items);
      setServedOffline(false);
      setLoadError('');
    } catch (error) {
      // Bez signálu se seznam vezme z balíčku. Chyba se hlásí jen tehdy, když
      // není ani ten - jinak by uživatel viděl hlášku nad fotkami, které vidí.
      const offlinePhotos = await loadOfflinePhotosForTarget(targetKind, targetId).catch(() => []);
      if (offlinePhotos.length > 0) {
        setPhotos(offlinePhotos);
        setServedOffline(true);
        setLoadError('');
      } else {
        setLoadError(String(error));
      }
    } finally {
      setLoading(false);
    }
  }, [targetId, targetKind]);

  /** Lokální soubor, a když není, tak adresa na serveru. */
  const resolvePhotoUri = useCallback(
    (photoId: string, variant: 'thumb' | 'full') =>
      resolveOfflinePhotoUri(offlineUris, photoId, variant) ??
      buildCatalogPhotoUri(baseUrl, photoId, variant),
    [baseUrl, offlineUris]
  );

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  /** Dlaždice „Přidat“ jen otevře volbu zdroje: vyfotit, nebo vzít z galerie. */
  const handleAddPress = useCallback(() => {
    if (!authenticated) {
      toast.show({
        title: 'Přidávání fotek je zamčené',
        message: 'Pro nahrání fotky se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }
    setSourceSheetVisible(true);
  }, [authenticated, toast]);

  const handlePickFrom = useCallback(async (source: PhotoSource) => {
    setSourceSheetVisible(false);

    // `quality: 1` schválně — zmenšení a kompresi děláme sami a z plného
    // originálu vyjde lepší výsledek než z už jednou zkomprimované fotky.
    const asset = await pickPhotoAsset(source, { quality: 1 });
    if (!asset) {
      return;
    }

    setPreparing(true);
    try {
      const prepared = await preparePhotoForUpload(asset.uri, {
        originalBytes: asset.fileSize ?? 0,
      });
      setPending(prepared);
      setCaption('');
    } catch (error) {
      toast.show({
        title: 'Fotku se nepovedlo připravit',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setPreparing(false);
    }
  }, [toast]);

  const handleUpload = useCallback(async () => {
    if (!pending) {
      return;
    }

    setUploading(true);
    try {
      const created = await uploadCatalogPhoto(targetKind, targetId, pending, caption.trim());
      if (created) {
        setPhotos((current) => [created, ...current]);
      }
      setPending(null);
      setCaption('');
      toast.show({
        title: 'Fotka je nahraná',
        message: `Uložili jsme ji v ${formatPhotoSize(pending.imageBytes)} a uvidí ji všichni ostatní.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({
        title: 'Fotku se nepovedlo nahrát',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setUploading(false);
    }
  }, [caption, pending, targetId, targetKind, toast]);

  const handleDelete = useCallback(
    (photo: CatalogPhoto) => {
      Alert.alert('Smazat fotku', 'Fotka zmizí všem ostatním. Opravdu?', [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Smazat',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(photo.id);
            try {
              await deleteCatalogPhoto(photo.id);
              setPhotos((current) => current.filter((item) => item.id !== photo.id));
              setViewerIndex(null);
              toast.show({ title: 'Fotka smazaná', variant: 'success' });
            } catch (error) {
              toast.show({
                title: 'Fotku se nepovedlo smazat',
                message: String(error),
                variant: 'error',
                durationMs: 5200,
              });
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]);
    },
    [toast]
  );

  const totalBytes = useMemo(
    () => photos.reduce((sum, photo) => sum + photo.byteSize + photo.thumbByteSize, 0),
    [photos]
  );

  return (
    <>
      <SectionLabel>{label}</SectionLabel>

      {loading ? (
        <SectionHint>Načítám fotky…</SectionHint>
      ) : loadError ? (
        <SectionHint>{loadError}</SectionHint>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strip}
          >
            <TouchableOpacity
              style={styles.addTile}
              onPress={handleAddPress}
              disabled={preparing}
              accessibilityRole="button"
              accessibilityLabel="Přidat fotku"
            >
              {preparing ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Icon name="plus" size={20} color={colors.primary} />
                  <Text style={styles.addTileText}>Přidat</Text>
                </>
              )}
            </TouchableOpacity>

            {photos.map((photo, index) => (
              <TouchableOpacity
                key={photo.id}
                style={styles.thumbTile}
                onPress={() => setViewerIndex(index)}
                accessibilityRole="imagebutton"
                accessibilityLabel={photo.caption || `Fotka od ${photo.username}`}
              >
                <Image
                  source={{ uri: resolvePhotoUri(photo.id, 'thumb') }}
                  style={styles.thumbImage}
                  contentFit="cover"
                  transition={150}
                />
              </TouchableOpacity>
            ))}
          </ScrollView>

          {photos.length === 0 ? (
            <SectionHint>
              Zatím tu není žádná fotka. Přidejte první — uvidí ji všichni ostatní.
            </SectionHint>
          ) : (
            <SectionHint>
              {`${photos.length} ${pluralize(photos.length, 'fotka', 'fotky', 'fotek')} od lezců · ${formatPhotoSize(totalBytes)}${
                servedOffline ? ' · z offline balíčku' : ''
              }`}
            </SectionHint>
          )}
          {/*
            Fotky nahrává komunita a před zveřejněním je nikdo neprohlíží.
            Kdo se na ně dívá, má vědět, že nejde o obsah provozovatele.
          */}
          <SectionHint>
            Fotky nahrávají sami lezci. Provozovatel aplikace za jejich obsah neodpovídá.
          </SectionHint>
        </>
      )}

      <BottomSheet
        visible={sourceSheetVisible}
        title="Přidat fotku"
        onClose={() => setSourceSheetVisible(false)}
      >
        <ListGroup>
          <ListRow
            icon="camera"
            title="Vyfotit"
            subtitle="Otevře fotoaparát a fotku rovnou připraví k nahrání"
            onPress={() => void handlePickFrom('camera')}
            hideChevron
          />
          <ListRow
            icon="image"
            title="Vybrat z galerie"
            onPress={() => void handlePickFrom('library')}
            hideChevron
          />
        </ListGroup>
      </BottomSheet>

      <BottomSheet
        visible={pending !== null}
        title="Nahrát fotku"
        subtitle={
          pending
            ? `${pending.width}×${pending.height} px · ${formatPhotoSize(pending.imageBytes)}${
                pending.originalBytes > 0
                  ? ` (z původních ${formatPhotoSize(pending.originalBytes)})`
                  : ''
              }`
            : undefined
        }
        onClose={() => {
          if (!uploading) {
            setPending(null);
          }
        }}
        footer={
          <View style={styles.sheetFooter}>
            <Button
              title="Zrušit"
              variant="ghost"
              onPress={() => setPending(null)}
              disabled={uploading}
              style={styles.sheetButton}
            />
            <Button
              title="Nahrát"
              onPress={handleUpload}
              loading={uploading}
              style={styles.sheetButton}
            />
          </View>
        }
      >
        {pending ? (
          <>
            <Image source={{ uri: pending.previewUri }} style={styles.sheetPreview} contentFit="cover" />
            <Text style={styles.sheetNote}>
              Fotku jsme zmenšili a zkomprimovali, aby v katalogu nezabírala místo. Z metadat
              zmizela i GPS poloha.
            </Text>
            <TextInput
              style={styles.captionInput}
              placeholder="Popisek (nepovinné) — třeba co je na fotce vidět"
              placeholderTextColor={colors.textMuted}
              value={caption}
              onChangeText={setCaption}
              maxLength={MAX_CAPTION_LENGTH}
              multiline
            />
          </>
        ) : null}
      </BottomSheet>

      <PhotoViewer
        photos={photos}
        index={viewerIndex}
        currentUserId={currentUserId}
        deletingId={deletingId}
        resolvePhotoUri={resolvePhotoUri}
        onClose={() => setViewerIndex(null)}
        onDelete={handleDelete}
      />
    </>
  );
}

/** Fotka na celou obrazovku, přepínání vodorovným swipem. */
function PhotoViewer({
  photos,
  index,
  currentUserId,
  deletingId,
  resolvePhotoUri,
  onClose,
  onDelete,
}: {
  photos: CatalogPhoto[];
  index: number | null;
  currentUserId: string | null;
  deletingId: string | null;
  /** Lokální soubor z offline balíčku, nebo adresa na serveru. */
  resolvePhotoUri: (photoId: string, variant: 'thumb' | 'full') => string;
  onClose: () => void;
  onDelete: (photo: CatalogPhoto) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const [activeIndex, setActiveIndex] = useState(index ?? 0);
  const width = Dimensions.get('window').width;

  useEffect(() => {
    if (index !== null) {
      setActiveIndex(index);
    }
  }, [index]);

  if (index === null || photos.length === 0) {
    return null;
  }

  const active = photos[Math.min(activeIndex, photos.length - 1)];
  const canDelete = Boolean(
    active && currentUserId && active.userId.toLowerCase() === currentUserId
  );

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.viewerRoot}>
        <FlatList
          data={photos}
          horizontal
          pagingEnabled
          initialScrollIndex={index}
          getItemLayout={(_, itemIndex) => ({
            length: width,
            offset: width * itemIndex,
            index: itemIndex,
          })}
          keyExtractor={(photo) => photo.id}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            setActiveIndex(Math.round(event.nativeEvent.contentOffset.x / width));
          }}
          renderItem={({ item }) => (
            <View style={[styles.viewerPage, { width }]}>
              <Image
                source={{ uri: resolvePhotoUri(item.id, 'full') }}
                style={styles.viewerImage}
                contentFit="contain"
                transition={150}
              />
            </View>
          )}
        />

        <TouchableOpacity
          style={styles.viewerClose}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Zavřít fotku"
        >
          <Icon name="close" size={18} color="#FFFFFF" />
        </TouchableOpacity>

        {active ? (
          <View style={styles.viewerBar}>
            <View style={styles.viewerMeta}>
              <Text style={styles.viewerAuthor} numberOfLines={1}>
                {active.username}
                {active.verificationStatus === 'verified' ? ' · ověřený' : ''}
              </Text>
              <Text style={styles.viewerStamp}>
                {`${activeIndex + 1}/${photos.length}`}
                {active.createdAt ? ` · ${formatCatalogTimestamp(active.createdAt)}` : ''}
              </Text>
              {active.caption ? <Text style={styles.viewerCaption}>{active.caption}</Text> : null}
            </View>
            {canDelete ? (
              <TouchableOpacity
                style={styles.viewerDelete}
                onPress={() => onDelete(active)}
                disabled={deletingId === active.id}
                accessibilityRole="button"
                accessibilityLabel="Smazat fotku"
              >
                {deletingId === active.id ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Icon name="trash" size={18} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    strip: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    addTile: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: radius.control,
      borderWidth: 2,
      borderColor: colors.border,
      borderStyle: 'dashed',
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    addTileText: {
      ...typography.caption,
      color: colors.textMuted,
    },
    thumbTile: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: radius.control,
      overflow: 'hidden',
      backgroundColor: colors.surfaceMuted,
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    sheetPreview: {
      width: '100%',
      height: 220,
      borderRadius: radius.control,
      backgroundColor: colors.surfaceMuted,
    },
    sheetNote: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
    captionInput: {
      marginTop: spacing.md,
      minHeight: 72,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      color: colors.text,
      fontSize: 15,
      textAlignVertical: 'top',
    },
    sheetFooter: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    sheetButton: {
      flex: 1,
    },
    viewerRoot: {
      flex: 1,
      backgroundColor: '#000000',
    },
    viewerPage: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewerImage: {
      width: '100%',
      height: '100%',
    },
    viewerClose: {
      position: 'absolute',
      top: spacing.xxl,
      right: spacing.lg,
      width: 36,
      height: 36,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewerBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    viewerMeta: {
      flex: 1,
      gap: 2,
    },
    viewerAuthor: {
      ...typography.rowTitle,
      color: '#FFFFFF',
    },
    viewerStamp: {
      ...typography.caption,
      color: 'rgba(255, 255, 255, 0.72)',
    },
    viewerCaption: {
      ...typography.body,
      color: '#FFFFFF',
      marginTop: spacing.xs,
    },
    viewerDelete: {
      width: 40,
      height: 40,
      borderRadius: radius.pill,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
