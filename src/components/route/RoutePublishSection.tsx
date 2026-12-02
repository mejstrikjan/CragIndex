import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ClimbingRoute, PublicRouteBundle } from '../../types';
import { getSyncAccount, refreshSyncSession } from '../../database/syncRepository';
import { DuplicateCatalogCandidateError, publishRouteToCatalog } from '../../services/syncService';
import type { DuplicateMatchSummary } from '../../services/syncService';
import { Icon } from '../Icon';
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

  return (
    <>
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

      <TouchableOpacity
        style={[styles.publishButton, (!publishAllowed || publishing || requiresEditBeforeResubmit) ? styles.publishButtonDisabled : null]}
        onPress={handlePublish}
        disabled={!publishAllowed || publishing || requiresEditBeforeResubmit}
      >
        <Text style={styles.publishButtonText}>
          {publishButtonLabel}
        </Text>
      </TouchableOpacity>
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
      padding: spacing.lg,
    },
    sectionTitle: {
      ...typography.cardTitle,
      color: colors.text,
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
    publishPanel: {
      marginTop: 2,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    publishPanelHidden: {
      display: 'none',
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
    publishButton: {
      paddingVertical: 14,
      backgroundColor: colors.primary,
      borderRadius: radius.control,
      alignItems: 'center',
    },
    publishButtonDisabled: {
      opacity: 0.55,
    },
    publishButtonText: { color: colors.textOnDark, fontSize: 16, fontWeight: '700' },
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
