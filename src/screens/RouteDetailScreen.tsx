import React, { useState, useCallback } from 'react';
import { View, Text, Image, ScrollView, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ClimbingRoute,
  Ascent,
  PublicRouteBundle,
  ROCK_TYPE_OPTIONS,
  ROUTE_STATUS_OPTIONS,
  ROUTE_TYPE_OPTIONS,
  RouteStatus,
} from '../types';
import { getRouteById, deleteRoute, updateRoute } from '../database/routeRepository';
import { getAscentsByRoute, deleteAscent } from '../database/ascentRepository';
import { getAreaById } from '../database/areaRepository';
import { getCragById } from '../database/cragRepository';
import { getSectorById } from '../database/sectorRepository';
import { refreshSyncSession } from '../database/syncRepository';
import { StarRating } from '../components/StarRating';
import { AscentCard } from '../components/AscentCard';
import { MapyWebView } from '../components/MapyWebView';
import { Icon } from '../components/Icon';
import { SkeletonDetail } from '../components/Skeleton';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { getIndoorColorAppearance } from '../utils/indoorColor';
import { formatStoredDate } from '../utils/date';
import { DuplicateCatalogCandidateError, publishRouteToCatalog } from '../services/syncService';
import type { DuplicateMatchSummary } from '../services/syncService';
import {
  hasChangesRequestedPublishSubmission,
  getRoutePublishStatusLabel,
  hasPendingPublishSubmission,
  hasRejectedPublishSubmission,
  routeNeedsPublishRefresh,
  routeNeedsSubmissionRefresh,
} from '../utils/publishState';

const TYPE_LABELS: Record<string, string> = {
  sport: 'Sport',
  boulder: 'Boulder',
  trad: 'Trad',
  indoor: 'Indoor',
};

export function RouteDetailScreen() {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  // Sekce "Otevřená databáze" je nejdelší blok detailu, ale zajímá hlavně
  // autory cest. Otevírá se proto až na vyžádání.
  const [publishExpanded, setPublishExpanded] = useState(false);
  const routeStatusAccents = getRouteStatusAccents(colors);
  const { params } = useRoute<RouteProp<RootStackParamList, 'RouteDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [route, setRoute] = useState<ClimbingRoute | null>(null);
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
  const [publishing, setPublishing] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{
    tone: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [duplicateCandidate, setDuplicateCandidate] = useState<{
    message: string;
    existingItem: PublicRouteBundle;
    duplicateMatch: DuplicateMatchSummary | null;
  } | null>(null);
  const [publishAllowed, setPublishAllowed] = useState(false);
  const [publishVerificationStatus, setPublishVerificationStatus] = useState<'unverified' | 'verified'>('unverified');

  useFocusEffect(
    useCallback(() => {
      setPublishFeedback(null);
      setDuplicateCandidate(null);
      loadRoute();
      loadAscents();
      loadPublishAccess();
    }, [params.routeId])
  );

  const loadRoute = async () => {
    const r = await getRouteById(params.routeId);
    setRoute(r);
    if (r) {
      const parts: string[] = [];
      let areaName: string | null = null;
      let sectorName: string | undefined;

      if (r.area_id) {
        const area = await getAreaById(r.area_id);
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
      if (r.crag_id) {
        const crag = await getCragById(r.crag_id);
        if (crag) parts.push(crag.name);
      }
      if (r.sector_id) {
        const sector = await getSectorById(r.sector_id);
        if (sector) {
          parts.push(sector.name);
          sectorName = sector.name;
        }
      }
      setLocationBreadcrumb(parts.join(' > '));
      // Bez oblasti není kam navigovat - seznam cest stojí na ní.
      setLocationTarget(
        r.area_id && areaName
          ? { areaId: r.area_id, areaName, sectorId: r.sector_id ?? null, sectorName }
          : null
      );
    }
  };

  const loadAscents = async () => {
    const a = await getAscentsByRoute(params.routeId);
    setAscents(a);
  };

  const loadPublishAccess = async () => {
    const account = await refreshSyncSession();
    setPublishAllowed(account.isAuthenticated);
    setPublishVerificationStatus(account.profile?.verification_status === 'verified' ? 'verified' : 'unverified');
  };

  const handleRouteStatusChange = async (nextStatus: RouteStatus) => {
    if (!route) {
      return;
    }

    try {
      await updateRoute(route.id, { route_status: nextStatus });
      setRoute({ ...route, route_status: nextStatus });
    } catch (error) {
      Alert.alert('Chyba', `Nepodařilo se uložit stav cesty: ${error}`);
    }
  };

  const handleFavoriteToggle = async () => {
    if (!route) {
      return;
    }

    try {
      await updateRoute(route.id, { favorite: !route.favorite });
      setRoute({ ...route, favorite: !route.favorite });
    } catch (error) {
      Alert.alert('Chyba', `Nepodařilo se uložit oblíbenou cestu: ${error}`);
    }
  };

  const handleDelete = () => {
    Alert.alert('Smazat cestu', 'Opravdu chcete smazat tuto cestu? Smažou se i všechny záznamy v deníku.', [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat', style: 'destructive',
        onPress: async () => {
          await deleteRoute(params.routeId);
          navigation.goBack();
        },
      },
    ]);
  };

  const handleDeleteAscent = (ascentId: string) => {
    Alert.alert('Smazat záznam', 'Opravdu chcete smazat tento záznam?', [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat', style: 'destructive',
        onPress: async () => {
          await deleteAscent(ascentId);
          loadAscents();
        },
      },
    ]);
  };

  const runPublish = async (targetCatalogId?: string | null) => {
    if (!route || publishing) {
      return;
    }

    const wasPublished = Boolean(route.published_to_catalog || targetCatalogId || route.catalog_route_id);
    const mergedIntoExisting = Boolean(
      targetCatalogId &&
      targetCatalogId !== route.catalog_route_id &&
      targetCatalogId !== route.published_catalog_id
    );
    setPublishFeedback(null);
    setDuplicateCandidate(null);
    setPublishing(true);
    try {
      const result = await publishRouteToCatalog(route.id, { targetCatalogId: targetCatalogId ?? null });
      await loadRoute();
      if (result.mode === 'pending_review') {
        const duplicateSignalSentence = buildDuplicateMatchSignalSentence(result.submission.duplicateMatch);
        const isExistingRouteUpdate = Boolean(result.submission.targetCatalogId);
        setPublishFeedback({
          tone: 'success',
          title: wasPublished
            ? 'Aktualizace čeká na schválení'
            : 'Žádost o zveřejnění byla odeslaná',
          message: isExistingRouteUpdate
            ? `Žádost jsme uložili jako návrh změny existující veřejné cesty.${duplicateSignalSentence ? ` ${duplicateSignalSentence}` : ''} Moderátor zkontroluje, které změny se mají propsat do katalogu.`
            : result.submission.duplicateItem
            ? `Našli jsme podobný záznam v otevřené databázi.${duplicateSignalSentence ? ` ${duplicateSignalSentence}` : ''} Žádost jsme uložili do review fronty a moderátor rozhodne, jestli půjde o aktualizaci existující cesty.`
            : wasPublished
              ? 'Veřejný záznam zatím zůstává v poslední schválené verzi. Nová úprava čeká na rozhodnutí moderátora.'
              : 'Cesta teď čeká na schválení moderátorem. Po schválení se objeví v otevřené databázi i na dalších zařízeních.',
        });
        return;
      }

      const published = result.item;
      setPublishFeedback({
        tone: 'success',
        title: mergedIntoExisting
          ? 'Hotovo, cesta je propojená s katalogem'
          : wasPublished
            ? 'Hotovo, katalog je aktualizovaný'
            : 'Yes. Cesta je venku.',
        message: mergedIntoExisting
          ? `Lokální cesta "${published.route.name}" je teď navázaná na existující záznam v otevřené databázi. V katalogu už se bude rovnou tvářit jako vaše.`
          : wasPublished
            ? `Cesta "${published.route.name}" je teď v otevřené databázi v nejnovější verzi.`
            : `Cesta "${published.route.name}" byla zveřejněná a ostatní si ji můžou rovnou stáhnout.`,
      });
    } catch (error) {
      if (error instanceof DuplicateCatalogCandidateError) {
        setDuplicateCandidate({
          message: error.message,
          existingItem: error.existingItem,
          duplicateMatch: error.duplicateMatch,
        });
        return;
      }
      setPublishFeedback({
        tone: 'error',
        title: 'Zveřejnění se nepovedlo',
        message: String(error),
      });
    } finally {
      setPublishing(false);
    }
  };

  const handlePublish = async () => {
    if (!publishAllowed) {
      setPublishFeedback({
        tone: 'error',
        title: 'Zveřejnění je zamčené',
        message: 'Nejdřív se v profilu přihlaste ke svému sync účtu.',
      });
      return;
    }

    await runPublish();
  };

  const handleMergeIntoExisting = async () => {
    if (!duplicateCandidate) {
      return;
    }
    if (!publishAllowed) {
      setPublishFeedback({
        tone: 'error',
        title: 'Zveřejnění je zamčené',
        message: 'Nejdřív se v profilu přihlaste ke svému sync účtu.',
      });
      return;
    }

    await runPublish(duplicateCandidate.existingItem.id);
  };

  if (!route) {
    return (
      <View style={styles.loading}>
        <SkeletonDetail />
      </View>
    );
  }

  const rockTypeLabel = ROCK_TYPE_OPTIONS.find((item) => item.value === route.rock_type)?.label;
  const routeTypeIcon =
    ROUTE_TYPE_OPTIONS.find((option) => option.value === route.type)?.icon ?? 'bolt';
  const typeContextLabel =
    route.type === 'indoor'
      ? route.indoor_color
        ? `Barva cesty: ${route.indoor_color}`
        : null
      : route.rock_type
        ? `Skála: ${rockTypeLabel ?? route.rock_type}`
        : null;
  const indoorColorAppearance =
    route.type === 'indoor' ? getIndoorColorAppearance(route.indoor_color) : null;
  const publishNeedsRefresh = routeNeedsPublishRefresh(route);
  const hasPendingSubmission = hasPendingPublishSubmission(route);
  const hasChangesRequestedSubmission = hasChangesRequestedPublishSubmission(route);
  const hasRejectedSubmission = hasRejectedPublishSubmission(route);
  const submissionNeedsRefresh = routeNeedsSubmissionRefresh(route);
  const requiresEditBeforeResubmit =
    (hasChangesRequestedSubmission || hasRejectedSubmission) && !submissionNeedsRefresh;
  const isVerifiedPublisher = publishVerificationStatus === 'verified';
  const publishStatusLabel = getRoutePublishStatusLabel(route);
  const publishButtonLabel = publishing
    ? 'Ukládám do otevřené databáze...'
    : !publishAllowed
      ? 'Přihlaste se pro zveřejnění'
    : hasPendingSubmission
      ? submissionNeedsRefresh
        ? 'Poslat upravenou žádost ke schválení'
        : 'Aktualizovat čekající žádost'
    : hasChangesRequestedSubmission
      ? submissionNeedsRefresh
        ? 'Poslat upravenou verzi znovu'
        : 'Nejdřív upravte cestu'
    : hasRejectedSubmission
      ? submissionNeedsRefresh
        ? 'Poslat novou verzi znovu'
        : 'Nejdřív upravte cestu'
    : route.published_to_catalog || route.catalog_route_id
      ? 'Aktualizovat v otevřené databázi'
      : isVerifiedPublisher
        ? 'Zveřejnit do otevřené databáze'
        : 'Poslat ke schválení';
  const publishStatusBadgeLabel = hasPendingSubmission
    ? submissionNeedsRefresh
      ? 'Potřebuje resubmit'
      : 'V review'
    : hasChangesRequestedSubmission
      ? submissionNeedsRefresh
        ? 'Připraveno k resubmitsu'
        : 'Potřebuje úpravu'
    : hasRejectedSubmission
      ? 'Zamítnuto'
    : route.published_to_catalog
    ? publishNeedsRefresh
      ? 'Čeká aktualizace'
      : 'Aktuální'
    : route.catalog_route_id
      ? publishNeedsRefresh
        ? 'Čeká aktualizace'
        : 'Napojené'
    : 'Nezveřejněno';
  const publishHint = !publishAllowed
    ? 'Veřejné zveřejnění je vázané na přihlášený sync účet. Přihlášení najdete v profilu.'
    : hasPendingSubmission
      ? route.published_to_catalog || route.catalog_route_id
        ? 'Poslední lokální úprava už byla odeslaná moderátorovi ke schválení. Veřejný katalog zatím zůstává v poslední schválené verzi.'
        : 'Žádost o zveřejnění už čeká ve frontě ke schválení moderátorem.'
    : hasChangesRequestedSubmission
      ? route.publish_review_comment
        ? `Moderátor vrátil cestu k úpravě: ${route.publish_review_comment}`
        : 'Moderátor vrátil submission k úpravě. Nejdřív změňte cestu a pak ji pošlete znovu.'
    : hasRejectedSubmission
      ? route.publish_review_comment || route.publish_rejected_reason
        ? `Poslední žádost byla zamítnutá: ${route.publish_review_comment || route.publish_rejected_reason}`
        : 'Poslední žádost o zveřejnění byla zamítnutá. Pro nový pokus ji nejdřív upravte.'
    : !isVerifiedPublisher
      ? 'Účet zatím není ověřený. Cesta se pošle do review fronty a teprve po schválení se objeví v otevřené databázi.'
    : route.published_to_catalog
      ? publishNeedsRefresh
        ? 'Lokální změny ještě nejsou propsané do veřejného katalogu. Aktualizace přepíše zveřejněný záznam.'
        : 'Veřejný katalog už odpovídá aktuální verzi této cesty. Tlačítko aktualizace můžete použít i po dalších úpravách.'
      : route.catalog_route_id
        ? publishNeedsRefresh
          ? 'Tahle lokální cesta je navázaná na veřejný katalog a má novější lokální změny. Aktualizace přepíše odpovídající veřejný záznam.'
          : 'Tahle lokální cesta je navázaná na veřejný katalog. Když ji upravíte a zveřejníte, aktualizuje se odpovídající veřejný záznam.'
      : 'Po zveřejnění se cesta objeví v otevřené databázi a půjde stáhnout i na dalších zařízeních.';
  const duplicateCandidateLocation = duplicateCandidate ? buildPublicLocationLabel(duplicateCandidate.existingItem) : '';
  const duplicateCandidateMatchSummary = duplicateCandidate
    ? buildDuplicateMatchSummary(duplicateCandidate.duplicateMatch)
    : null;
  const duplicateCandidateReasonLabels = duplicateCandidate?.duplicateMatch?.reasonLabels || [];
  const publishReviewFieldLabels = (route.publish_review_field_codes ?? []).map((code) => getReviewFieldLabel(code));

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {route.photo_uri && (
        <Image source={{ uri: route.photo_uri }} style={styles.photo} />
      )}

      <View style={styles.header}>
        <Text style={styles.name}>{route.name}</Text>
        <View style={styles.gradeBadge}>
          <Text style={styles.gradeText}>{route.grade || '?'} ({route.grade_system})</Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.typeRow}>
          <Icon name={routeTypeIcon} size={16} color={colors.textMuted} />
          <Text style={styles.typeLabel}>{TYPE_LABELS[route.type] || route.type}</Text>
        </View>
        <StarRating rating={route.rating} size={22} readonly label="Kvalita cesty" />
      </View>
      {typeContextLabel ? (
        <View style={styles.contextMetaWrap}>
          <Text
            style={[
              styles.contextMeta,
              indoorColorAppearance ? {
                backgroundColor: indoorColorAppearance.fill,
                color: indoorColorAppearance.text,
                borderColor: indoorColorAppearance.fill === '#F8FAFC' ? colors.border : indoorColorAppearance.fill,
              } : null,
            ]}
          >
            {typeContextLabel}
          </Text>
        </View>
      ) : null}

      {locationBreadcrumb ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Místo</Text>
          {locationTarget ? (
            <TouchableOpacity
              style={styles.breadcrumbRow}
              onPress={() =>
                navigation.navigate('RouteList', {
                  areaId: locationTarget.areaId,
                  areaName: locationTarget.areaName,
                  // Když cesta sektor má, otevře se rovnou on - to je ta
                  // nejmenší obrazovka, na které cesta leží.
                  ...(locationTarget.sectorName
                    ? {
                        sectorId: locationTarget.sectorId,
                        sectorName: locationTarget.sectorName,
                      }
                    : {}),
                })
              }
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Zobrazit cesty: ${locationBreadcrumb}`}
            >
              <Icon name="pin" size={15} color={colors.primary} />
              <Text style={styles.breadcrumb}>{locationBreadcrumb}</Text>
              <Icon name="chevron" size={14} color={colors.textMuted} />
            </TouchableOpacity>
          ) : (
            <View style={styles.breadcrumbRow}>
              <Icon name="pin" size={15} color={colors.primary} />
              <Text style={styles.breadcrumb}>{locationBreadcrumb}</Text>
            </View>
          )}
        </View>
      ) : null}

      {route.description ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Popis</Text>
          <Text style={styles.description}>{route.description}</Text>
        </View>
      ) : null}

      <View style={styles.section}>
        <TouchableOpacity
          style={[styles.favoriteChip, route.favorite && styles.favoriteChipActive]}
          onPress={handleFavoriteToggle}
        >
          <Icon name="star" size={14} color={route.favorite ? colors.textOnDark : colors.textMuted} />
          <Text style={[styles.favoriteChipText, route.favorite && styles.favoriteChipTextActive]}>
            {route.favorite ? 'V oblíbených' : 'Přidat do oblíbených'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Stav cesty</Text>
        <View style={styles.statusRow}>
          {ROUTE_STATUS_OPTIONS.map((option) => {
            const active = route.route_status === option.value;
            return (
              <TouchableOpacity
                key={option.value || 'unset-status'}
                style={[
                  styles.statusChip,
                  active && styles.statusChipActive,
                  active && option.value ? { backgroundColor: routeStatusAccents[option.value] ?? colors.primaryDark, borderColor: routeStatusAccents[option.value] ?? colors.primaryDark } : null,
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

      {route.latitude !== null && route.longitude !== null && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>GPS</Text>
          <Text style={styles.coords}>
            {route.latitude.toFixed(6)}, {route.longitude.toFixed(6)}
          </Text>
          <View style={styles.routeMapWrap}>
            <MapyWebView
              mode="browse"
              height={220}
              centerLatitude={route.latitude}
              centerLongitude={route.longitude}
              zoom={13}
              markers={[
                {
                  id: route.id,
                  title: route.name,
                  latitude: route.latitude,
                  longitude: route.longitude,
                  subtitle: TYPE_LABELS[route.type] || route.type,
                  previewUri: route.photo_uri ?? areaPreviewUri,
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
      )}

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Deník výstupů ({ascents.length})</Text>
          <TouchableOpacity
            style={styles.addAscentBtn}
            onPress={() => navigation.navigate('AddAscent', { routeId: route.id })}
          >
            <Text style={styles.addAscentBtnText}>+ Zaznamenat</Text>
          </TouchableOpacity>
        </View>
        {ascents.length === 0 ? (
          <Text style={styles.emptyAscents}>Zatím žádné výstupy</Text>
        ) : (
          ascents.map((a) => (
            <AscentCard
              key={a.id}
              ascent={a}
              onDelete={() => handleDeleteAscent(a.id)}
            />
          ))
        )}
      </View>

      <View style={styles.section}>
        <TouchableOpacity
          style={styles.collapseHeader}
          onPress={() => setPublishExpanded((current) => !current)}
          activeOpacity={0.7}
        >
          <View style={styles.collapseHeaderCopy}>
            <Text style={styles.sectionTitle}>Otevřená databáze</Text>
            <Text style={styles.collapseHeaderMeta}>{publishStatusLabel}</Text>
          </View>
          <Icon
            name="chevron"
            size={16}
            color={colors.textMuted}
            style={publishExpanded ? styles.chevronOpen : undefined}
          />
        </TouchableOpacity>
        <View style={[styles.publishPanel, !publishExpanded && styles.publishPanelHidden]}>
          <View style={styles.publishPanelHeader}>
            <View style={styles.publishPanelHeaderCopy}>
              <Text style={styles.publishPanelLabel}>Stav zveřejnění</Text>
              <Text style={styles.publishPanelTitle}>{publishStatusLabel}</Text>
            </View>
            <View
              style={[
                styles.publishStatusBadge,
                hasPendingSubmission
                  ? styles.publishStatusBadgeWarning
                  : hasRejectedSubmission
                    ? styles.publishStatusBadgeDanger
                    : route.published_to_catalog
                  ? publishNeedsRefresh
                    ? styles.publishStatusBadgeWarning
                    : styles.publishStatusBadgeSuccess
                  : styles.publishStatusBadgeMuted,
              ]}
            >
              <Text
                style={[
                  styles.publishStatusBadgeText,
                  !route.published_to_catalog && !hasPendingSubmission && !hasRejectedSubmission
                    ? styles.publishStatusBadgeTextMuted
                    : null,
                ]}
              >
                {publishStatusBadgeLabel}
              </Text>
            </View>
          </View>

          <Text style={styles.publishHint}>{publishHint}</Text>

          <View style={styles.publishFactGrid}>
            {route.author_name ? (
              <View style={styles.publishFactCard}>
                <Text style={styles.publishFactLabel}>Autor cesty</Text>
                <Text style={styles.publishFactValue}>{route.author_name}</Text>
              </View>
            ) : null}
            {route.uploaded_by_name ? (
              <View style={styles.publishFactCard}>
                <Text style={styles.publishFactLabel}>Do systému přidal</Text>
                <Text style={styles.publishFactValue}>{route.uploaded_by_name}</Text>
              </View>
            ) : null}
            {route.catalog_route_id ? (
              <View style={styles.publishFactCard}>
                <Text style={styles.publishFactLabel}>Napojený katalogový záznam</Text>
                <Text style={styles.publishFactValue}>{route.catalog_source || 'Open databáze'}</Text>
              </View>
            ) : null}
            <View style={styles.publishFactCard}>
              <Text style={styles.publishFactLabel}>Ověření účtu</Text>
              <Text style={styles.publishFactValue}>
                {isVerifiedPublisher ? 'Ověřený publisher' : 'Čeká na ověření'}
              </Text>
            </View>
            <View style={styles.publishFactCard}>
              <Text style={styles.publishFactLabel}>Poslední zveřejnění</Text>
              <Text style={styles.publishFactValue}>
                {route.published_at ? formatPublishTimestamp(route.published_at) : 'Zatím nikdy'}
              </Text>
            </View>
            {route.publish_submission_updated_at ? (
              <View style={styles.publishFactCard}>
                <Text style={styles.publishFactLabel}>Poslední review změna</Text>
                <Text style={styles.publishFactValue}>
                  {formatPublishTimestamp(route.publish_submission_updated_at)}
                </Text>
              </View>
            ) : null}
            {route.publish_submission_revision ? (
              <View style={styles.publishFactCard}>
                <Text style={styles.publishFactLabel}>Revize submissionu</Text>
                <Text style={styles.publishFactValue}>#{route.publish_submission_revision}</Text>
              </View>
            ) : null}
          </View>

          {(route.publish_review_comment ||
            publishReviewFieldLabels.length > 0 ||
            route.publish_reviewed_at ||
            route.publish_review_outcome) ? (
            <View style={styles.reviewFeedbackCard}>
              <Text style={styles.reviewFeedbackEyebrow}>Feedback moderátora</Text>
              <Text style={styles.reviewFeedbackTitle}>
                {route.publish_submission_status === 'approved'
                  ? 'Poslední review bylo schválené'
                  : route.publish_submission_status === 'changes_requested'
                    ? 'Submission čeká na úpravu'
                    : route.publish_submission_status === 'rejected'
                      ? 'Submission byl zamítnutý'
                      : 'Poslední review'}
              </Text>
              {route.publish_review_outcome ? (
                <Text style={styles.reviewFeedbackMeta}>
                  Výsledek: {formatReviewOutcome(route.publish_review_outcome)}
                </Text>
              ) : null}
              {route.publish_reviewed_at ? (
                <Text style={styles.reviewFeedbackMeta}>
                  Review proběhlo: {formatPublishTimestamp(route.publish_reviewed_at)}
                </Text>
              ) : null}
              {route.publish_review_comment ? (
                <Text style={styles.reviewFeedbackComment}>{route.publish_review_comment}</Text>
              ) : null}
              {publishReviewFieldLabels.length > 0 ? (
                <View style={styles.reviewFeedbackFields}>
                  {publishReviewFieldLabels.map((label) => (
                    <View key={label} style={styles.reviewFeedbackFieldChip}>
                      <Text style={styles.reviewFeedbackFieldChipText}>{label}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {duplicateCandidate ? (
            <View style={styles.duplicateCandidateCard}>
              <Text style={styles.duplicateCandidateEyebrow}>Možná duplicita</Text>
              <Text style={styles.duplicateCandidateTitle}>Tahle cesta už v katalogu nejspíš je</Text>
              <Text style={styles.duplicateCandidateText}>{duplicateCandidate.message}</Text>
              {duplicateCandidateMatchSummary ? (
                <Text style={styles.duplicateCandidateMeta}>{duplicateCandidateMatchSummary}</Text>
              ) : null}
              {duplicateCandidateReasonLabels.length > 0 ? (
                <View style={styles.reviewFeedbackFields}>
                  {duplicateCandidateReasonLabels.map((label) => (
                    <View key={label} style={styles.reviewFeedbackFieldChip}>
                      <Text style={styles.reviewFeedbackFieldChipText}>{label}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              <View style={styles.duplicateCandidateFacts}>
                <Text style={styles.duplicateCandidateFact}>Cesta: {duplicateCandidate.existingItem.route.name}</Text>
                <Text style={styles.duplicateCandidateFact}>Obtížnost: {duplicateCandidate.existingItem.route.grade || '?'}</Text>
                <Text style={styles.duplicateCandidateFact}>Místo: {duplicateCandidateLocation}</Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.duplicateCandidateButton,
                  (!publishAllowed || publishing) ? styles.publishButtonDisabled : null,
                ]}
                onPress={handleMergeIntoExisting}
                disabled={!publishAllowed || publishing}
              >
                <Text style={styles.duplicateCandidateButtonText}>
                  {publishing ? 'Aktualizuji existující záznam...' : 'Aktualizovat existující záznam'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {publishFeedback ? (
            <View
              style={[
                styles.publishNotice,
                publishFeedback.tone === 'success' ? styles.publishNoticeSuccess : styles.publishNoticeError,
              ]}
            >
              {publishFeedback.tone === 'success' ? (
                <View style={styles.publishCelebrationRow}>
                  <Icon name="star" size={15} color={colors.success} />
                  <Text style={styles.publishCelebrationText}>Open databáze +1</Text>
                </View>
              ) : null}
              <Text style={styles.publishNoticeTitle}>{publishFeedback.title}</Text>
              <Text style={styles.publishNoticeText}>{publishFeedback.message}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Info</Text>
        <Text style={styles.info}>Datum vytvoření cesty: {formatRouteDate(route.route_date)}</Text>
        <Text style={styles.info}>Vytvořeno: {new Date(route.created_at).toLocaleDateString('cs-CZ')}</Text>
        <Text style={styles.info}>Upraveno: {new Date(route.updated_at).toLocaleDateString('cs-CZ')}</Text>
        {/*
          Dřív tu stálo „Čeká na synchronizaci", což je stav z pohledu
          serveru, ne z pohledu lezce. Zajímá ho jediné: jestli o zápis
          nepřijde. Zálohování běží samo, takže čekání není chyba.
        */}
        <View style={styles.infoRow}>
          <Icon
            name={route.synced ? 'check' : 'cloud'}
            size={14}
            color={route.synced ? colors.success : colors.textMuted}
          />
          <Text style={styles.info}>
            {route.synced ? 'Zálohováno' : 'Uloženo v telefonu, zálohuje se'}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.editButton}
        onPress={() => navigation.navigate('AddRoute', { routeId: route.id })}
      >
        <Text style={styles.editButtonText}>Upravit cestu</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.publishButton, (!publishAllowed || publishing || requiresEditBeforeResubmit) ? styles.publishButtonDisabled : null]}
        onPress={handlePublish}
        disabled={!publishAllowed || publishing || requiresEditBeforeResubmit}
      >
        <Text style={styles.publishButtonText}>
          {publishButtonLabel}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
        <Text style={styles.deleteButtonText}>Smazat cestu</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    typeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    breadcrumbRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    collapseHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    collapseHeaderCopy: {
      flex: 1,
    },
    collapseHeaderMeta: {
      fontSize: 13,
      color: colors.textMuted,
      marginTop: 2,
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    publishPanelHidden: {
      display: 'none',
    },
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: 40 },
  loading: { flex: 1, padding: 16, backgroundColor: colors.background },
  photo: { width: '100%', height: 250 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', padding: 16, paddingBottom: 8,
  },
  name: { fontSize: 22, fontWeight: '800', color: colors.text, flex: 1, marginRight: 8 },
  gradeBadge: {
    backgroundColor: colors.primary, paddingHorizontal: 14, paddingVertical: 6,
    borderRadius: 8,
  },
  gradeText: { color: colors.textOnDark, fontWeight: '700', fontSize: 15 },
  metaRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', paddingHorizontal: 16, marginBottom: 8,
  },
  typeLabel: { fontSize: 15, color: colors.textMuted },
  contextMetaWrap: { paddingHorizontal: 16, marginBottom: 4 },
  contextMeta: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  section: {
    backgroundColor: colors.surface, marginHorizontal: 16, marginTop: 12,
    borderRadius: 12, padding: 16,
  },
  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 8,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  breadcrumb: { fontSize: 15, color: colors.primaryDark, fontWeight: '500' },
  description: { fontSize: 15, lineHeight: 22, color: colors.text },
  coords: { fontSize: 14, color: colors.primaryDark, fontFamily: 'monospace' },
  routeMapWrap: { marginTop: 12 },
  info: { fontSize: 14, color: colors.textMuted, marginBottom: 4 },
  publishPanel: {
    marginTop: 2,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  publishPanelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  publishPanelHeaderCopy: {
    flex: 1,
  },
  publishPanelLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  publishPanelTitle: {
    marginTop: 4,
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  publishStatusBadge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
  },
  publishStatusBadgeMuted: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  publishStatusBadgeSuccess: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  publishStatusBadgeWarning: {
    backgroundColor: colors.warning,
    borderColor: colors.warning,
  },
  publishStatusBadgeDanger: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  publishStatusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textOnDark,
  },
  publishStatusBadgeTextMuted: {
    color: colors.textMuted,
  },
  publishHint: {
    marginTop: 12,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  publishFactGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 14,
  },
  publishFactCard: {
    flexGrow: 1,
    minWidth: 150,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  publishFactLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  publishFactValue: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  reviewFeedbackCard: {
    marginTop: 14,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  reviewFeedbackEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  reviewFeedbackTitle: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  reviewFeedbackMeta: {
    marginTop: 6,
    fontSize: 12,
    color: colors.textMuted,
  },
  reviewFeedbackComment: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  reviewFeedbackFields: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  reviewFeedbackFieldChip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reviewFeedbackFieldChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  publishNotice: {
    marginTop: 14,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },
  publishNoticeSuccess: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.success,
  },
  publishNoticeError: {
    backgroundColor: colors.surface,
    borderColor: colors.danger,
  },
  publishNoticeTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  publishCelebrationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  publishCelebrationIcon: {
    fontSize: 18,
  },
  publishCelebrationText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.success,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  publishNoticeText: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  duplicateCandidateCard: {
    marginTop: 14,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.surface,
  },
  duplicateCandidateEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.warning,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  duplicateCandidateTitle: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  duplicateCandidateText: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  duplicateCandidateMeta: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    color: colors.warning,
  },
  duplicateCandidateFacts: {
    marginTop: 10,
    gap: 4,
  },
  duplicateCandidateFact: {
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  duplicateCandidateButton: {
    marginTop: 12,
    borderRadius: 12,
    paddingVertical: 12,
    backgroundColor: colors.warning,
    alignItems: 'center',
  },
  duplicateCandidateButtonText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textOnDark,
  },
  favoriteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  favoriteChipActive: {
    backgroundColor: colors.warning,
    borderColor: colors.warning,
  },
  favoriteChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
  },
  favoriteChipTextActive: {
    color: colors.textOnDark,
  },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  statusChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  statusChipText: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  statusChipTextActive: { color: colors.textOnDark },
  addAscentBtn: {
    backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6,
  },
  addAscentBtnText: { color: colors.textOnDark, fontSize: 12, fontWeight: '600' },
  emptyAscents: { fontSize: 14, color: colors.textMuted, textAlign: 'center', paddingVertical: 12 },
  editButton: {
    marginHorizontal: 16, marginTop: 24, paddingVertical: 14,
    backgroundColor: colors.primary, borderRadius: 12, alignItems: 'center',
  },
  editButtonText: { color: colors.textOnDark, fontSize: 16, fontWeight: '700' },
  publishButton: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingVertical: 14,
    backgroundColor: colors.primary,
    borderRadius: 12,
    alignItems: 'center',
  },
  publishButtonDisabled: {
    opacity: 0.55,
  },
  publishButtonText: { color: colors.textOnDark, fontSize: 16, fontWeight: '700' },
  deleteButton: {
    marginHorizontal: 16, marginTop: 12, paddingVertical: 14,
    backgroundColor: colors.danger, borderRadius: 12, alignItems: 'center',
  },
  deleteButtonText: { color: colors.textOnDark, fontSize: 16, fontWeight: '700' },
  });
}

function formatRouteDate(value: string): string {
  if (!value) {
    return 'Neuvedeno';
  }
  return formatStoredDate(value);
}

function getRouteStatusAccents(colors: AppColors): Record<string, string> {
  return {
    wishlist: colors.warning,
    project: colors.labelViolet,
    sent: colors.success,
    retired: colors.labelSlate,
  };
}

function formatPublishTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('cs-CZ');
}

function buildPublicLocationLabel(bundle: PublicRouteBundle): string {
  const parts = [bundle.area?.name, bundle.crag?.name, bundle.sector?.name].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  return parts.length > 0 ? parts.join(' > ') : 'Bez bližší lokace';
}

function getReviewFieldLabel(code: string): string {
  switch (code) {
    case 'route_name':
      return 'Název cesty';
    case 'route_grade':
      return 'Obtížnost';
    case 'route_type':
      return 'Typ cesty';
    case 'route_status':
      return 'Stav cesty';
    case 'location':
      return 'Lokace';
    case 'description':
      return 'Popis';
    case 'author_name':
      return 'Autor cesty';
    case 'uploaded_by':
      return 'Nahrál do aplikace';
    case 'coordinates':
      return 'GPS souřadnice';
    default:
      return code;
  }
}

function formatReviewOutcome(value: string): string {
  switch (value) {
    case 'approved':
      return 'Schváleno';
    case 'merged_into_existing':
      return 'Schváleno jako update existující cesty';
    case 'changes_requested':
      return 'Vyžaduje úpravu';
    case 'duplicate_confirmed':
      return 'Potvrzená duplicita / update existující cesty';
    case 'rejected_invalid':
      return 'Zamítnuto jako neplatné';
    case 'rejected':
      return 'Zamítnuto';
    default:
      return value;
  }
}

function buildDuplicateMatchSummary(match: DuplicateMatchSummary | null | undefined): string | null {
  if (!match) {
    return null;
  }

  const parts: string[] = [];
  const confidenceLabel = formatDuplicateMatchConfidence(match.confidence);
  if (confidenceLabel) {
    parts.push(`${confidenceLabel} shoda`);
  }
  if (typeof match.similarityScore === 'number') {
    parts.push(`score ${Math.round(match.similarityScore)}`);
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

function buildDuplicateMatchSignalSentence(match: DuplicateMatchSummary | null | undefined): string | null {
  if (!match?.reasonLabels || match.reasonLabels.length === 0) {
    return null;
  }

  return `Signály shody: ${match.reasonLabels.slice(0, 3).join(', ')}.`;
}

function formatDuplicateMatchConfidence(value: DuplicateMatchSummary['confidence']): string | null {
  switch (value) {
    case 'high':
      return 'Vysoká';
    case 'medium':
      return 'Střední';
    case 'low':
      return 'Nižší';
    default:
      return null;
  }
}
