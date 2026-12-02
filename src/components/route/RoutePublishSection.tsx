import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ClimbingRoute, PublicRouteBundle } from '../../types';
import { getSyncAccount, refreshSyncSession } from '../../database/syncRepository';
import { DuplicateCatalogCandidateError, publishRouteToCatalog } from '../../services/syncService';
import type { DuplicateMatchSummary } from '../../services/syncService';
import { Icon, IconName } from '../Icon';
import { Button } from '../Button';
import { AppColors, useAppTheme, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import {
  hasChangesRequestedPublishSubmission,
  getRoutePublishStatusLabel,
  hasPendingPublishSubmission,
  hasRejectedPublishSubmission,
  routeNeedsPublishRefresh,
  routeNeedsSubmissionRefresh,
} from '../../utils/publishState';

/**
 * Sekce "Otevřená databáze" u vlastní cesty: stav zveřejnění, feedback
 * z review, možná duplicita a tlačítko, kterým se cesta posílá do katalogu.
 *
 * Je to nejdelší blok detailu cesty, ale zajímá hlavně autory cest — proto je
 * sbalený a proto žije ve vlastní komponentě. Detail cesty je po sjednocení
 * jeden pro cestu vlastní i katalogovou a bez tohohle oddělení by v jednom
 * souboru skončilo přes dva tisíce řádků.
 *
 * Stav zveřejňování si drží sama. O to, že se cesta změnila (po zveřejnění
 * se k ní doplní katalogové ID a stav submissionu), dává vědět přes
 * `onRouteChanged`, aby si obrazovka cestu znovu načetla.
 */

interface RoutePublishSectionProps {
  route: ClimbingRoute;
  /** Zavolá se po každém dokončeném zveřejnění; obrazovka si má cestu znovu načíst. */
  onRouteChanged: () => void | Promise<void>;
}

export function RoutePublishSection({ route, onRouteChanged }: RoutePublishSectionProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  const [publishExpanded, setPublishExpanded] = useState(false);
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
  const [publishVerificationStatus, setPublishVerificationStatus] = useState<'unverified' | 'verified'>(
    'unverified'
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Nejdřív lokálně uložený stav, ať se sekce neukáže jako „nepřihlášen",
      // než odpoví server. Ověření se serverem ho pak jen zpřesní.
      const apply = (account: Awaited<ReturnType<typeof getSyncAccount>>) => {
        if (cancelled) {
          return;
        }
        setPublishAllowed(account.isAuthenticated);
        setPublishVerificationStatus(
          account.profile?.verification_status === 'verified' ? 'verified' : 'unverified'
        );
      };
      try {
        apply(await getSyncAccount());
        apply(await refreshSyncSession());
      } catch {
        // Bez sítě zůstává lokální stav.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [route.id]);

  // Hlášky z minulého pokusu nemají přežít přepnutí na jinou cestu.
  useEffect(() => {
    setPublishFeedback(null);
    setDuplicateCandidate(null);
  }, [route.id]);

  const runPublish = useCallback(
    async (targetCatalogId?: string | null) => {
      if (publishing) {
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
        await onRouteChanged();
        if (result.mode === 'pending_review') {
          const duplicateSignalSentence = buildDuplicateMatchSignalSentence(result.submission.duplicateMatch);
          const isExistingRouteUpdate = Boolean(result.submission.targetCatalogId);
          setPublishFeedback({
            tone: 'success',
            title: wasPublished ? 'Aktualizace čeká na schválení' : 'Žádost o zveřejnění byla odeslaná',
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
    },
    [onRouteChanged, publishing, route.catalog_route_id, route.id, route.published_catalog_id, route.published_to_catalog]
  );

  const handlePublish = useCallback(async () => {
    if (!publishAllowed) {
      setPublishFeedback({
        tone: 'error',
        title: 'Zveřejnění je zamčené',
        message: 'Nejdřív se v profilu přihlaste ke svému sync účtu.',
      });
      return;
    }

    await runPublish();
  }, [publishAllowed, runPublish]);

  const handleMergeIntoExisting = useCallback(async () => {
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
  }, [duplicateCandidate, publishAllowed, runPublish]);

  const publishNeedsRefresh = routeNeedsPublishRefresh(route);
  const hasPendingSubmission = hasPendingPublishSubmission(route);
  const hasChangesRequestedSubmission = hasChangesRequestedPublishSubmission(route);
  const hasRejectedSubmission = hasRejectedPublishSubmission(route);
  const submissionNeedsRefresh = routeNeedsSubmissionRefresh(route);
  const requiresEditBeforeResubmit =
    (hasChangesRequestedSubmission || hasRejectedSubmission) && !submissionNeedsRefresh;
  const isVerifiedPublisher = publishVerificationStatus === 'verified';
  /**
   * Cesta stažená z katalogu: v otevřené databázi už je, ale nezveřejnil ji
   * tenhle uživatel. Akce tady proto není "zveřejnit", ale "navrhnout úpravu".
   *
   * Dřív se to nepoznalo, protože se rozhodovalo jen podle
   * `published_to_catalog`, a na stažené cestě tak svítilo "Zveřejnit
   * v otevřené databázi" u cesty, která odtamtud přišla.
   */
  const linkedFromCatalog = Boolean(route.catalog_route_id && !route.published_to_catalog);
  const publishStatusLabel = getRoutePublishStatusLabel(route);
  const publishButtonLabel = publishing
    ? 'Zveřejňuji...'
    : hasPendingSubmission
      ? 'Žádost čeká na schválení'
      : requiresEditBeforeResubmit
        ? 'Uprav cestu a pošli znovu'
        : hasChangesRequestedSubmission || hasRejectedSubmission
          ? 'Poslat žádost znovu'
          : linkedFromCatalog
            ? publishNeedsRefresh
              ? 'Navrhnout moje úpravy do katalogu'
              : 'Navrhnout úpravu v katalogu'
            : route.published_to_catalog
            ? publishNeedsRefresh
              ? 'Aktualizovat v otevřené databázi'
              : 'Znovu zveřejnit'
            : 'Zveřejnit v otevřené databázi';
  const publishStatusBadgeLabel = hasPendingSubmission
    ? 'Čeká na schválení'
    : hasChangesRequestedSubmission
      ? 'Vyžaduje úpravu'
      : hasRejectedSubmission
        ? 'Zamítnuto'
        : linkedFromCatalog
          ? publishNeedsRefresh
            ? 'Napojeno, mám vlastní úpravy'
            : 'Napojeno na katalog'
          : route.published_to_catalog
          ? publishNeedsRefresh
            ? 'Je potřeba aktualizovat'
            : 'Zveřejněno'
          : 'Zatím nezveřejněno';
  const publishHint = !publishAllowed
    ? 'Zveřejňování vyžaduje přihlášený sync účet. Přihlaste se v profilu.'
    : hasPendingSubmission
      ? 'Žádost už je ve frontě na schválení. Moderátor ji projde a dá vědět.'
      : hasChangesRequestedSubmission
        ? requiresEditBeforeResubmit
          ? 'Moderátor poslal cestu k úpravě. Nejdřív ji uprav podle jeho poznámky, pak ji můžeš poslat znovu.'
          : 'Cesta je upravená podle poznámky moderátora. Teď ji můžeš poslat znovu.'
        : hasRejectedSubmission
          ? requiresEditBeforeResubmit
            ? 'Předchozí žádost byla zamítnutá. Uprav cestu podle poznámky moderátora a zkus to znovu.'
            : 'Cesta je od zamítnutí upravená. Zkus poslat žádost znovu.'
          : linkedFromCatalog
            ? 'Tuhle cestu máte z katalogu. Vaše úpravy se do něj nepropíšou samy — pošlou se jako návrh změny a projdou review.'
            : isVerifiedPublisher
              ? 'Ověřený účet publikuje rovnou do katalogu, bez čekání na review.'
              : 'Cesta půjde do review fronty. Po schválení se objeví v otevřené databázi.';
  const publishReviewFieldLabels = (route.publish_review_field_codes ?? []).map((code) =>
    getReviewFieldLabel(code)
  );
  const duplicateCandidateLocation = duplicateCandidate
    ? buildPublicLocationLabel(duplicateCandidate.existingItem)
    : '';
  const duplicateCandidateMatchSummary = duplicateCandidate
    ? buildDuplicateMatchSummary(duplicateCandidate.duplicateMatch)
    : null;
  const duplicateCandidateReasonLabels = duplicateCandidate?.duplicateMatch?.reasonLabels || [];

  // Stav jako barevná ikona, ne pilulka s výplní (redesign 12/2026).
  const statusTone: { icon: IconName; color: string } = hasPendingSubmission
    ? { icon: 'history', color: colors.warning }
    : hasRejectedSubmission
      ? { icon: 'ban', color: colors.danger }
      : hasChangesRequestedSubmission
        ? { icon: 'pencil', color: colors.warning }
        : route.published_to_catalog || linkedFromCatalog
          ? publishNeedsRefresh
            ? { icon: 'sync', color: colors.warning }
            : { icon: 'cloud', color: colors.primary }
          : { icon: 'upload', color: colors.textMuted };

  const facts: Array<{ label: string; value: string }> = [
    ...(route.author_name ? [{ label: 'Autor cesty', value: route.author_name }] : []),
    ...(route.uploaded_by_name ? [{ label: 'Do systému přidal', value: route.uploaded_by_name }] : []),
    ...(route.catalog_route_id
      ? [{ label: 'Katalogový záznam', value: route.catalog_source || 'Open databáze' }]
      : []),
    { label: 'Ověření účtu', value: isVerifiedPublisher ? 'Ověřený publisher' : 'Čeká na ověření' },
    {
      label: 'Poslední zveřejnění',
      value: route.published_at ? formatPublishTimestamp(route.published_at) : 'Zatím nikdy',
    },
    ...(route.publish_submission_updated_at
      ? [{ label: 'Poslední změna review', value: formatPublishTimestamp(route.publish_submission_updated_at) }]
      : []),
    ...(route.publish_submission_revision
      ? [{ label: 'Revize žádosti', value: `#${route.publish_submission_revision}` }]
      : []),
  ];

  return (
    <>
      <View style={styles.section}>
        <TouchableOpacity
          style={styles.collapseHeader}
          onPress={() => setPublishExpanded((current) => !current)}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityState={{ expanded: publishExpanded }}
        >
          <View style={styles.statusTile}>
            <Icon name={statusTone.icon} size={18} color={statusTone.color} />
          </View>
          <View style={styles.collapseHeaderCopy}>
            <Text style={styles.sectionTitle}>Otevřená databáze</Text>
            <Text style={[styles.collapseHeaderMeta, { color: statusTone.color }]} numberOfLines={2}>
              {publishStatusBadgeLabel}
            </Text>
          </View>
          <Icon
            name="chevron"
            size={14}
            color={colors.textMuted}
            style={publishExpanded ? styles.chevronOpen : undefined}
          />
        </TouchableOpacity>

        {publishExpanded ? (
          <View style={styles.panel}>
            {publishStatusLabel !== publishStatusBadgeLabel ? (
              <Text style={styles.panelTitle}>{publishStatusLabel}</Text>
            ) : null}
            <Text style={styles.hint}>{publishHint}</Text>

            <View style={styles.facts}>
              {facts.map((fact, index) => (
                <View key={fact.label} style={[styles.factRow, index > 0 && styles.factRowDivided]}>
                  <Text style={styles.factLabel}>{fact.label}</Text>
                  <Text style={styles.factValue} numberOfLines={2}>
                    {fact.value}
                  </Text>
                </View>
              ))}
            </View>

            {(route.publish_review_comment ||
              publishReviewFieldLabels.length > 0 ||
              route.publish_reviewed_at ||
              route.publish_review_outcome) ? (
              <View style={styles.callout}>
                <View style={styles.calloutHeader}>
                  <Icon name="comment" size={14} color={colors.primary} />
                  <Text style={styles.calloutTitle}>
                    {route.publish_submission_status === 'approved'
                      ? 'Poslední review bylo schválené'
                      : route.publish_submission_status === 'changes_requested'
                        ? 'Moderátor žádá úpravu'
                        : route.publish_submission_status === 'rejected'
                          ? 'Žádost byla zamítnutá'
                          : 'Poslední review'}
                  </Text>
                </View>
                {route.publish_review_outcome ? (
                  <Text style={styles.calloutMeta}>
                    Výsledek: {formatReviewOutcome(route.publish_review_outcome)}
                  </Text>
                ) : null}
                {route.publish_reviewed_at ? (
                  <Text style={styles.calloutMeta}>
                    Review proběhlo: {formatPublishTimestamp(route.publish_reviewed_at)}
                  </Text>
                ) : null}
                {route.publish_review_comment ? (
                  <Text style={styles.calloutText}>{route.publish_review_comment}</Text>
                ) : null}
                {publishReviewFieldLabels.length > 0 ? (
                  <Text style={styles.calloutMeta}>K úpravě: {publishReviewFieldLabels.join(', ')}</Text>
                ) : null}
              </View>
            ) : null}

            {duplicateCandidate ? (
              <View style={[styles.callout, styles.calloutWarning]}>
                <View style={styles.calloutHeader}>
                  <Icon name="warning" size={14} color={colors.warning} />
                  <Text style={styles.calloutTitle}>Tahle cesta už v katalogu nejspíš je</Text>
                </View>
                <Text style={styles.calloutText}>{duplicateCandidate.message}</Text>
                {duplicateCandidateMatchSummary ? (
                  <Text style={styles.calloutMeta}>{duplicateCandidateMatchSummary}</Text>
                ) : null}
                {duplicateCandidateReasonLabels.length > 0 ? (
                  <Text style={styles.calloutMeta}>Shoda: {duplicateCandidateReasonLabels.join(', ')}</Text>
                ) : null}
                <Text style={styles.calloutMeta}>
                  {duplicateCandidate.existingItem.route.name} ·{' '}
                  {duplicateCandidate.existingItem.route.grade || '?'} · {duplicateCandidateLocation}
                </Text>
                <Button
                  title={publishing ? 'Aktualizuji existující záznam...' : 'Aktualizovat existující záznam'}
                  onPress={handleMergeIntoExisting}
                  disabled={!publishAllowed || publishing}
                  variant="secondary"
                  fullWidth
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {publishFeedback ? (
          <View
            style={[
              styles.callout,
              publishFeedback.tone === 'success' ? styles.calloutSuccess : styles.calloutDanger,
            ]}
          >
            <View style={styles.calloutHeader}>
              <Icon
                name={publishFeedback.tone === 'success' ? 'star' : 'warning'}
                size={14}
                color={publishFeedback.tone === 'success' ? colors.success : colors.danger}
              />
              <Text style={styles.calloutTitle}>
                {publishFeedback.tone === 'success' ? `Open databáze +1 · ${publishFeedback.title}` : publishFeedback.title}
              </Text>
            </View>
            <Text style={styles.calloutText}>{publishFeedback.message}</Text>
          </View>
        ) : null}
      </View>

      <Button
        title={publishButtonLabel}
        onPress={handlePublish}
        disabled={!publishAllowed || publishing || requiresEditBeforeResubmit}
        loading={publishing}
        variant={route.published_to_catalog && !publishNeedsRefresh ? 'secondary' : 'primary'}
        fullWidth
      />
      {/* Při rozbalené sekci je stejná věta v panelu, dvakrát pod sebou by rušila. */}
      {!publishAllowed && !publishExpanded ? <Text style={styles.belowButtonHint}>{publishHint}</Text> : null}
    </>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    // Sekce i tlačítko sedí uvnitř `Screen`, který sám drží postranní
    // odsazení a mezery mezi bloky. Vlastní margin by se s ním sečetl.
    section: {
      backgroundColor: colors.surface,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    collapseHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      minHeight: 64,
    },
    statusTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    collapseHeaderCopy: {
      flex: 1,
      gap: 2,
    },
    sectionTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    collapseHeaderMeta: {
      ...typography.caption,
      fontWeight: '600',
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    panel: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      padding: spacing.lg,
      gap: spacing.md,
    },
    panelTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    hint: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
    },
    facts: {
      borderRadius: radius.control,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: spacing.md,
    },
    factRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    factRowDivided: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    factLabel: {
      ...typography.caption,
      color: colors.textMuted,
    },
    factValue: {
      ...typography.caption,
      fontWeight: '600',
      color: colors.text,
      flexShrink: 1,
      textAlign: 'right',
    },
    callout: {
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radius.control,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    calloutWarning: {
      gap: spacing.sm,
    },
    calloutSuccess: {
      margin: spacing.lg,
      marginTop: 0,
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    calloutDanger: {
      margin: spacing.lg,
      marginTop: 0,
      borderColor: colors.danger,
    },
    calloutHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    calloutTitle: {
      ...typography.rowTitle,
      fontSize: 14,
      color: colors.text,
      flex: 1,
    },
    calloutMeta: {
      ...typography.caption,
      fontSize: 12,
      color: colors.textMuted,
    },
    calloutText: {
      ...typography.body,
      color: colors.text,
      lineHeight: 20,
    },
    belowButtonHint: {
      ...typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: -spacing.sm,
    },
  });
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
