import React, { useCallback, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Ascent,
  ClimbingRoute,
  PublicRouteBundle,
  ROCK_TYPE_OPTIONS,
  ROUTE_STATUS_OPTIONS,
  ROUTE_TYPE_OPTIONS,
  RouteStatus,
} from '../types';
import { deleteRoute, getRouteByCatalogRouteId, getRouteById, updateRoute } from '../database/routeRepository';
import { deleteAscent, getAscentsByRoute } from '../database/ascentRepository';
import { getAreaById } from '../database/areaRepository';
import { getCragById } from '../database/cragRepository';
import { getSectorById } from '../database/sectorRepository';
import { getSyncAccount, refreshSyncSession } from '../database/syncRepository';
import {
  buildCatalogPhotoUri,
  downloadPublicRoute,
  fetchCatalogPhotos,
  fetchPublicRoute,
} from '../services/syncService';
import { AscentCard } from '../components/AscentCard';
import { Button } from '../components/Button';
import { Chip, ChipRow } from '../components/Chip';
import { Icon } from '../components/Icon';
import { ListGroup, ListRow } from '../components/ListRow';
import { MapyWebView } from '../components/MapyWebView';
import { RouteHeader } from '../components/RouteHeader';
import { Screen, SectionHint, SectionLabel } from '../components/Screen';
import { SkeletonDetail } from '../components/Skeleton';
import { RouteCommunitySections } from '../components/route/RouteCommunitySections';
import { RoutePublishSection } from '../components/route/RoutePublishSection';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { radius, spacing, typography } from '../theme/tokens';
import { useToast } from '../ui/toast';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import {
  buildRouteQualityBadges,
  buildRouteQualitySummary,
  buildSectionLocationLabel,
} from '../utils/catalog';

/**
 * Detail cesty — jeden pro cestu vlastní i pro tu z veřejného katalogu.
 *
 * Dřív to byly dvě obrazovky. Zpětná vazba na to narazila doslova: „textem
 * otevírají dvě trošku různé obrazovky, na jedné je obrázek, na druhé není".
 * Horší než ten obrázek ale bylo, že u stažené cesty existovaly dva pohledy
 * na tentýž výlez — v jednom byl deník výstupů, ve druhém hodnocení
 * a komentáře — a nikdy ne obojí.
 *
 * Teď je to jedna obrazovka, která si dohledá obě strany cesty:
 *
 * - **lokální kopii** (`routeId`, nebo podle katalogového ID), ze které jsou
 *   výstupy, stav cesty, oblíbenost a zveřejňování,
 * - **katalogový záznam** (předaný v parametrech, nebo dotažený ze serveru),
 *   ze kterého je hodnocení, potvrzení od komunity, historie a komentáře.
 *
 * Co z toho chybí, se neukáže. U čistě vlastní cesty tedy nejsou komentáře,
 * u nestažené veřejné cesty není deník — ale u stažené cesty z katalogu je
 * všechno pohromadě, což dřív nešlo vůbec.
 *
 * Katalogová strana se dotahuje po síti, a to nezávazně: bez signálu zůstane
 * obrazovka plně funkční nad tím, co je v telefonu. Tohle je offline-first
 * aplikace a detail cesty je přesně to, co lezec otevírá pod skalou.
 */

const TYPE_LABELS: Record<string, string> = {
  sport: 'Sport',
  boulder: 'Boulder',
  trad: 'Trad',
  indoor: 'Indoor',
};

export function RouteDetailScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const { params } = useRoute<RouteProp<RootStackParamList, 'RouteDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const toast = useToast();

  const [localRoute, setLocalRoute] = useState<ClimbingRoute | null>(null);
  const [bundle, setBundle] = useState<PublicRouteBundle | null>(params.bundle ?? null);
  const [resolving, setResolving] = useState(true);
  const [ascents, setAscents] = useState<Ascent[]>([]);
  const [locationBreadcrumb, setLocationBreadcrumb] = useState('');
  // Cíl pro klepnutí na breadcrumb. Dřív to byl jen text, takže z detailu
  // cesty nevedla cesta zpátky k jejímu místu - jediná možnost byla projít
  // navigaci znovu od oblasti.
  const [locationTarget, setLocationTarget] = useState<{
    areaId: string;
    areaName: string;
    sectorId: string | null;
    sectorName?: string;
  } | null>(null);
  const [areaPreviewUri, setAreaPreviewUri] = useState<string | null>(null);
  const [catalogPhotoUri, setCatalogPhotoUri] = useState<string | null>(null);
  const [accountConfigured, setAccountConfigured] = useState(false);
  const [downloading, setDownloading] = useState(false);
  /**
   * Běží dotaz na katalog?
   *
   * Drží se zvlášť od `resolving`, protože u cesty otevřené jen podle
   * katalogového ID (třeba ze schránky zpráv) není do příchodu odpovědi co
   * ukázat. Bez tohohle by na okamžik probleskla hláška "cesta nenalezena".
   */
  const [bundlePending, setBundlePending] = useState(false);
  /** Počítadlo načtení, aby odpověď na starý dotaz nepřepsala novější stav. */
  const resolveGeneration = useRef(0);

  const loadAscents = useCallback(async (routeId: string) => {
    setAscents(await getAscentsByRoute(routeId));
  }, []);

  /** Breadcrumb oblast > skála > sektor a cíl, kam po klepnutí skočit. */
  const loadLocation = useCallback(async (route: ClimbingRoute) => {
    const parts: string[] = [];
    let areaName: string | null = null;
    let sectorName: string | undefined;

    if (route.area_id) {
      const area = await getAreaById(route.area_id);
      if (area) {
        parts.push(area.name);
        areaName = area.name;
        setAreaPreviewUri(area.preview_uri);
      } else {
        setAreaPreviewUri(null);
      }
    } else {
      setAreaPreviewUri(null);
    }
    if (route.crag_id) {
      const crag = await getCragById(route.crag_id);
      if (crag) {
        parts.push(crag.name);
      }
    }
    if (route.sector_id) {
      const sector = await getSectorById(route.sector_id);
      if (sector) {
        parts.push(sector.name);
        sectorName = sector.name;
      }
    }

    setLocationBreadcrumb(parts.join(' > '));
    setLocationTarget(
      route.area_id && areaName
        ? { areaId: route.area_id, areaName, sectorId: route.sector_id, sectorName }
        : null
    );
  }, []);

  /**
   * Dotáhne katalogovou stranu cesty.
   *
   * Schválně se na ni nečeká: je to síťový dotaz a tahle obrazovka se otevírá
   * pod skalou, kde signál nebývá. Lokální část je zobrazená hned a hodnocení
   * s komentáři dojdou, až dojdou — nebo vůbec, což nic nebrzdí.
   *
   * `generation` hlídá, že odpověď na starý dotaz nepřepíše novější stav,
   * když uživatel mezitím obrazovku zavře a otevře jinou cestu.
   */
  const refreshBundle = useCallback(async (catalogId: string, generation: number) => {
    setBundlePending(true);
    try {
      const fetched = await fetchPublicRoute(catalogId);
      if (resolveGeneration.current === generation) {
        setBundle(fetched);
      }
    } catch {
      // Bez signálu nebo u cesty, která v katalogu (už) není, zůstane
      // obrazovka na tom, co má lokálně. Hlásit to nemá komu pomoct.
    } finally {
      if (resolveGeneration.current === generation) {
        setBundlePending(false);
      }
    }
  }, []);

  /**
   * Dohledá obě strany cesty.
   *
   * Vrací se hned, jak je po ruce lokální část — tedy to, co je v telefonu.
   * Katalogová strana se dotahuje na pozadí.
   */
  const resolveRoute = useCallback(async () => {
    const generation = resolveGeneration.current + 1;
    resolveGeneration.current = generation;

    const localFromParams = params.routeId ? await getRouteById(params.routeId) : null;
    const catalogIdFromParams = params.catalogRouteId ?? params.bundle?.id ?? null;
    const local =
      localFromParams ?? (catalogIdFromParams ? await getRouteByCatalogRouteId(catalogIdFromParams) : null);

    if (resolveGeneration.current !== generation) {
      return;
    }

    setLocalRoute(local);
    if (local) {
      await Promise.all([loadAscents(local.id), loadLocation(local)]);
    } else {
      setAscents([]);
      setLocationBreadcrumb('');
      setLocationTarget(null);
    }

    const catalogId =
      catalogIdFromParams ?? local?.catalog_route_id ?? local?.published_catalog_id ?? null;

    if (!catalogId) {
      setBundle(null);
      return;
    }

    // Záznam ze seznamu se ukáže okamžitě, obnova ze serveru dojde potom.
    if (params.bundle && params.bundle.id === catalogId) {
      setBundle(params.bundle);
    }

    void refreshBundle(catalogId, generation);
  }, [loadAscents, loadLocation, params.bundle, params.catalogRouteId, params.routeId, refreshBundle]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setResolving(true);
      void (async () => {
        try {
          await resolveRoute();
        } finally {
          if (!cancelled) {
            setResolving(false);
          }
        }
      })();

      void refreshSyncSession()
        .then((account) => {
          if (!cancelled) {
            setAccountConfigured(account.isAuthenticated);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setAccountConfigured(false);
          }
        });

      return () => {
        cancelled = true;
      };
    }, [resolveRoute])
  );

  /**
   * Úvodní fotka z katalogu.
   *
   * Použije se, jen když lokální cesta vlastní fotku nemá. Lokální má
   * přednost: je to ta, kterou si uživatel vyfotil sám.
   */
  useFocusEffect(
    useCallback(() => {
      const catalogId = bundle?.id;
      if (!catalogId) {
        setCatalogPhotoUri(null);
        return;
      }

      let cancelled = false;
      void (async () => {
        try {
          const [photos, account] = await Promise.all([
            fetchCatalogPhotos('route', catalogId),
            getSyncAccount(),
          ]);
          if (cancelled || photos.length === 0) {
            return;
          }
          setCatalogPhotoUri(buildCatalogPhotoUri(account.config.server_url, photos[0].id, 'full'));
        } catch {
          // Bez signálu se fotka neukáže. Není kvůli čemu hlásit chybu.
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [bundle?.id])
  );

  const handleRouteStatusChange = useCallback(
    async (nextStatus: RouteStatus) => {
      if (!localRoute) {
        return;
      }

      try {
        await updateRoute(localRoute.id, { route_status: nextStatus });
        setLocalRoute({ ...localRoute, route_status: nextStatus });
      } catch (error) {
        Alert.alert('Chyba', `Nepodařilo se uložit stav cesty: ${error}`);
      }
    },
    [localRoute]
  );

  const handleFavoriteToggle = useCallback(async () => {
    if (!localRoute) {
      return;
    }

    try {
      await updateRoute(localRoute.id, { favorite: !localRoute.favorite });
      setLocalRoute({ ...localRoute, favorite: !localRoute.favorite });
    } catch (error) {
      Alert.alert('Chyba', `Nepodařilo se uložit oblíbenou cestu: ${error}`);
    }
  }, [localRoute]);

  const handleDelete = useCallback(() => {
    if (!localRoute) {
      return;
    }

    Alert.alert(
      'Smazat cestu',
      'Opravdu chcete smazat tuto cestu? Smažou se i všechny záznamy v deníku.',
      [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Smazat',
          style: 'destructive',
          onPress: async () => {
            await deleteRoute(localRoute.id);
            navigation.goBack();
          },
        },
      ]
    );
  }, [localRoute, navigation]);

  const handleDeleteAscent = useCallback(
    (ascentId: string) => {
      Alert.alert('Smazat záznam', 'Opravdu chcete smazat tento záznam?', [
        { text: 'Zrušit', style: 'cancel' },
        {
          text: 'Smazat',
          style: 'destructive',
          onPress: async () => {
            await deleteAscent(ascentId);
            if (localRoute) {
              await loadAscents(localRoute.id);
            }
          },
        },
      ]);
    },
    [loadAscents, localRoute]
  );

  /**
   * Stažení veřejné cesty k sobě.
   *
   * Dřív tu byla tlačítka tři — „Stáhnout znovu", „Otevřít pracovní kopii"
   * a „Aktualizovat z katalogu" — a zpětná vazba se ptala, k čemu který je.
   * Teď je jedno: cesta se stáhne, obrazovka se znovu načte a tytéž údaje
   * se rovnou doplní vlastním deníkem a tlačítkem na úpravu.
   */
  const handleDownload = useCallback(async () => {
    if (!bundle) {
      return;
    }

    setDownloading(true);
    try {
      const result = await downloadPublicRoute(bundle, accountConfigured);
      await resolveRoute();

      if (result.alreadyPresent) {
        toast.show({
          title: 'Už staženo',
          message: 'Tahle cesta už mezi vašimi cestami je.',
          variant: 'info',
        });
        return;
      }

      toast.show({
        title: result.linkedExisting ? 'Cesta propojena s katalogem' : 'Cesta je u vašich cest',
        message: result.linkedExisting
          ? 'Našli jsme stejnou lokální cestu a místo duplikátu jsme ji napojili na otevřenou databázi.'
          : accountConfigured
            ? 'Teď si k ní můžete zapisovat výstupy. Záloha proběhne sama.'
            : 'Teď si k ní můžete zapisovat výstupy. Pro sync mezi zařízeními se přihlaste v profilu.',
        variant: 'success',
        durationMs: 4200,
      });
    } catch (error) {
      toast.show({
        title: 'Stahování selhalo',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setDownloading(false);
    }
  }, [accountConfigured, bundle, resolveRoute, toast]);

  if ((resolving || bundlePending) && !localRoute && !bundle) {
    return (
      <View style={styles.loading}>
        <SkeletonDetail />
      </View>
    );
  }

  if (!localRoute && !bundle) {
    return (
      <Screen>
        <SectionHint>
          Tuhle cestu nemáte v telefonu a z katalogu se teď nepodařilo nic načíst. Zkuste to
          znovu, až bude signál.
        </SectionHint>
      </Screen>
    );
  }

  // Lokální kopie má přednost: je to ta verze, kterou uživatel vidí ve svých
  // seznamech a kterou si mohl upravit.
  const name = localRoute?.name ?? bundle?.route.name ?? 'Cesta';
  const grade = localRoute?.grade ?? bundle?.route.grade ?? '';
  const gradeSystem = localRoute?.grade_system ?? bundle?.route.grade_system ?? '';
  const type = localRoute?.type ?? bundle?.route.type ?? '';
  const description = localRoute?.description?.trim() || bundle?.route.description?.trim() || '';
  const latitude = localRoute?.latitude ?? bundle?.route.latitude ?? null;
  const longitude = localRoute?.longitude ?? bundle?.route.longitude ?? null;
  const photoUri = localRoute?.photo_uri ?? catalogPhotoUri;
  const retired = (localRoute?.route_status ?? bundle?.route.route_status) === 'retired';

  const rockTypeLabel = localRoute
    ? ROCK_TYPE_OPTIONS.find((item) => item.value === localRoute.rock_type)?.label
    : undefined;
  const routeTypeIcon = ROUTE_TYPE_OPTIONS.find((option) => option.value === type)?.icon ?? 'bolt';
  const typeContextLabel =
    localRoute && localRoute.type === 'indoor'
      ? localRoute.indoor_color
        ? `Barva cesty: ${localRoute.indoor_color}`
        : null
      : localRoute?.rock_type
        ? `Skála: ${rockTypeLabel ?? localRoute.rock_type}`
        : null;
  const indoorColorAppearance =
    localRoute && localRoute.type === 'indoor'
      ? getIndoorColorAppearance(localRoute.indoor_color)
      : null;

  const qualityBadges = bundle ? buildRouteQualityBadges(bundle.quality) : [];
  const qualitySummary = bundle ? buildRouteQualitySummary(bundle.quality) : null;
  const routeStatusAccents = getRouteStatusAccents(colors);

  return (
    <Screen>
      <RouteHeader
        photoUri={photoUri}
        name={name}
        grade={grade}
        gradeSystem={gradeSystem}
        typeLabel={TYPE_LABELS[type] || type}
        typeIcon={routeTypeIcon}
        // U vlastní cesty vlastní hodnocení, u veřejné průměr z katalogu.
        rating={localRoute?.rating ?? bundle?.rating_summary?.average_rating ?? null}
        locationLabel={locationBreadcrumb || (bundle ? buildSectionLocationLabel(bundle) : null)}
        onPressLocation={
          locationTarget
            ? () =>
                navigation.navigate('RouteList', {
                  areaId: locationTarget.areaId,
                  areaName: locationTarget.areaName,
                  ...(locationTarget.sectorName
                    ? { sectorId: locationTarget.sectorId, sectorName: locationTarget.sectorName }
                    : {}),
                })
            : undefined
        }
      />

      {/*
        Štítky říkají jednou větou, odkud se na cestu kouká: jestli ji má
        uživatel u sebe, jestli je v katalogu a co o ní komunita potvrdila.
      */}
      {bundle || retired || (typeContextLabel && !indoorColorAppearance) ? (
        <ChipRow>
          {bundle ? <Chip label={localRoute ? 'Mám u sebe' : 'Zatím nemám'} active={!localRoute} /> : null}
          {retired ? <Chip label="Retired" /> : null}
          {/* U indoor cesty nese tuhle informaci barevný pás pod štítky. */}
          {typeContextLabel && !indoorColorAppearance ? <Chip label={typeContextLabel} /> : null}
          {qualityBadges.map((badge) => (
            <Chip key={badge.label} label={badge.label} active={badge.tone === 'success'} />
          ))}
        </ChipRow>
      ) : null}

      {indoorColorAppearance ? (
        <View
          style={[
            styles.indoorColorBar,
            {
              backgroundColor: indoorColorAppearance.fill,
              borderColor:
                indoorColorAppearance.fill === '#F8FAFC' ? colors.border : indoorColorAppearance.fill,
            },
          ]}
        >
          <Text style={[styles.indoorColorText, { color: indoorColorAppearance.text }]}>
            {typeContextLabel ?? 'Barva cesty'}
          </Text>
        </View>
      ) : null}

      {qualitySummary ? <SectionHint>{qualitySummary}</SectionHint> : null}

      {retired ? (
        <Text style={styles.retiredNotice}>
          Tahle cesta je označená jako retired. Může jít o linku, která už na stěně není, je
          zavřená nebo se už nemá lézt.
        </Text>
      ) : null}

      {description ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Popis</Text>
          <Text style={styles.description}>{description}</Text>
        </View>
      ) : null}

      {/*
        Veřejná cesta, kterou uživatel nemá u sebe, má jedinou hlavní akci.
        Teprve po stažení se objeví deník, stav cesty a úpravy - tedy to, co
        bez lokální kopie nemá kam ukládat.
      */}
      {bundle && !localRoute ? (
        <Button
          title="Přidat do mých cest"
          onPress={handleDownload}
          loading={downloading}
          disabled={downloading}
          fullWidth
        />
      ) : null}

      {localRoute ? (
        <>
          <View style={styles.card}>
            <TouchableOpacity
              style={[styles.favoriteChip, localRoute.favorite && styles.favoriteChipActive]}
              onPress={handleFavoriteToggle}
            >
              <Icon
                name="star"
                size={14}
                color={localRoute.favorite ? colors.textOnDark : colors.textMuted}
              />
              <Text
                style={[styles.favoriteChipText, localRoute.favorite && styles.favoriteChipTextActive]}
              >
                {localRoute.favorite ? 'V oblíbených' : 'Přidat do oblíbených'}
              </Text>
            </TouchableOpacity>
          </View>

          <SectionLabel>Stav cesty</SectionLabel>
          <View style={styles.card}>
            <View style={styles.statusRow}>
              {ROUTE_STATUS_OPTIONS.map((option) => {
                const active = localRoute.route_status === option.value;
                return (
                  <TouchableOpacity
                    key={option.value || 'unset-status'}
                    style={[
                      styles.statusChip,
                      active && styles.statusChipActive,
                      active && option.value
                        ? {
                            backgroundColor: routeStatusAccents[option.value] ?? colors.primaryDark,
                            borderColor: routeStatusAccents[option.value] ?? colors.primaryDark,
                          }
                        : null,
                    ]}
                    onPress={() => handleRouteStatusChange(option.value)}
                  >
                    <Text style={[styles.statusChipText, active && styles.statusChipTextActive]}>
                      {option.icon} {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </>
      ) : null}

      {latitude !== null && longitude !== null ? (
        <>
          <SectionLabel>GPS</SectionLabel>
          <View style={styles.card}>
            <Text style={styles.coords}>
              {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </Text>
            <View style={styles.routeMapWrap}>
              <MapyWebView
                mode="browse"
                height={220}
                centerLatitude={latitude}
                centerLongitude={longitude}
                zoom={13}
                markers={[
                  {
                    id: localRoute?.id ?? bundle?.id ?? 'route',
                    title: name,
                    latitude,
                    longitude,
                    subtitle: TYPE_LABELS[type] || type,
                    previewUri: photoUri ?? areaPreviewUri,
                    bubbleColor: indoorColorAppearance?.fill ?? null,
                    bubbleTextColor: indoorColorAppearance?.text ?? null,
                    iconName: routeTypeIcon,
                  },
                ]}
                emptyStateTitle="Chybí Mapy.com API klíč"
                emptyStateText="Mapový náhled cesty vyžaduje nakonfigurovaný Mapy.com klíč."
              />
            </View>
          </View>
        </>
      ) : null}

      {localRoute ? (
        <>
          <SectionLabel>{`Deník výstupů (${ascents.length})`}</SectionLabel>
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <Text style={styles.cardTitle}>
                {ascents.length === 0 ? 'Zatím žádné výstupy' : 'Moje výstupy'}
              </Text>
              <TouchableOpacity
                style={styles.addAscentBtn}
                onPress={() => navigation.navigate('AddAscent', { routeId: localRoute.id })}
              >
                <Text style={styles.addAscentBtnText}>+ Zaznamenat</Text>
              </TouchableOpacity>
            </View>
            {ascents.map((ascent) => (
              <AscentCard key={ascent.id} ascent={ascent} onDelete={() => handleDeleteAscent(ascent.id)} />
            ))}
          </View>

          <RoutePublishSection route={localRoute} onRouteChanged={resolveRoute} />
        </>
      ) : null}

      {/*
        Veřejná část se ukazuje u každé cesty, která má záznam v katalogu -
        i u té stažené. Právě tohle dřív nešlo: u stažené cesty byl vidět
        buď deník, nebo hodnocení, ale nikdy obojí.
      */}
      {bundle ? (
        <RouteCommunitySections
          bundle={bundle}
          accountConfigured={accountConfigured}
          onBundleChange={setBundle}
        />
      ) : null}

      {localRoute ? (
        <>
          <SectionLabel>Info</SectionLabel>
          <View style={styles.card}>
            <Text style={styles.info}>Datum vytvoření cesty: {formatRouteDate(localRoute.route_date)}</Text>
            <Text style={styles.info}>
              Vytvořeno: {new Date(localRoute.created_at).toLocaleDateString('cs-CZ')}
            </Text>
            <Text style={styles.info}>
              Upraveno: {new Date(localRoute.updated_at).toLocaleDateString('cs-CZ')}
            </Text>
            {/*
              Dřív tu stálo „Čeká na synchronizaci", což je stav z pohledu
              serveru, ne z pohledu lezce. Zajímá ho jediné: jestli o zápis
              nepřijde. Zálohování běží samo, takže čekání není chyba.
            */}
            <View style={styles.infoRow}>
              <Icon
                name={localRoute.synced ? 'check' : 'cloud'}
                size={14}
                color={localRoute.synced ? colors.success : colors.textMuted}
              />
              <Text style={styles.info}>
                {localRoute.synced ? 'Zálohováno' : 'Uloženo v telefonu, zálohuje se'}
              </Text>
            </View>
          </View>

          <ListGroup>
            <ListRow
              icon="pencil"
              title="Upravit cestu"
              onPress={() => navigation.navigate('AddRoute', { routeId: localRoute.id })}
            />
            <ListRow icon="trash" title="Smazat cestu" onPress={handleDelete} destructive />
          </ListGroup>
        </>
      ) : null}
    </Screen>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    loading: {
      flex: 1,
      backgroundColor: colors.background,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    cardTitle: {
      ...typography.cardTitle,
      color: colors.text,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    description: {
      ...typography.body,
      color: colors.text,
      lineHeight: 21,
      marginTop: spacing.sm,
    },
    retiredNotice: {
      ...typography.caption,
      color: colors.warning,
      lineHeight: 19,
    },
    indoorColorBar: {
      borderRadius: radius.control,
      borderWidth: 1,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
    },
    indoorColorText: {
      ...typography.caption,
      fontWeight: '800',
    },
    coords: {
      ...typography.caption,
      color: colors.textMuted,
    },
    routeMapWrap: {
      marginTop: spacing.md,
      borderRadius: radius.control,
      overflow: 'hidden',
    },
    info: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 20,
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.xs,
    },
    favoriteChip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    favoriteChipActive: {
      backgroundColor: colors.star,
      borderColor: colors.star,
    },
    favoriteChipText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    favoriteChipTextActive: {
      color: colors.textOnDark,
    },
    statusRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    statusChip: {
      paddingVertical: 8,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    statusChipActive: {
      backgroundColor: colors.primaryDark,
      borderColor: colors.primaryDark,
    },
    statusChipText: {
      ...typography.caption,
      fontWeight: '700',
      color: colors.textMuted,
    },
    statusChipTextActive: {
      color: colors.textOnDark,
    },
    addAscentBtn: {
      paddingVertical: 8,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    addAscentBtnText: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
  });
}

function formatRouteDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString('cs-CZ');
}

/**
 * Barvy stavů cesty. Dřív to byla jedna oranžová pro všechno; teď má každý
 * stav svůj odstín, aby se dal poznat i v tmavém režimu.
 */
function getRouteStatusAccents(colors: AppColors): Record<string, string> {
  return {
    wishlist: colors.labelViolet,
    project: colors.labelBlue,
    sent: colors.success,
    retired: colors.labelSlate,
  };
}
