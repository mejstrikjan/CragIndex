import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import {
  createPublicRouteComment,
  createPublicRouteReport,
  fetchPublicRouteComments,
  fetchPublicRouteHistory,
  PublicRouteVersion,
  ratePublicRoute,
  submitPublicRouteValidation,
  withdrawPublicRouteValidation,
} from '../../services/syncService';
import {
  PublicRouteBundle,
  PublicRouteComment,
  PublicRouteReportReasonCode,
  PublicRouteValidationSignal,
  PublicRouteValidationVerdict,
} from '../../types';
import { AppColors, useAppTheme, useThemedStyles } from '../../theme';
import { radius, spacing, typography } from '../../theme/tokens';
import { SectionHint, SectionLabel } from '../Screen';
import { BottomSheet } from '../BottomSheet';
import { Button } from '../Button';
import { Chip, ChipRow } from '../Chip';
import { ListGroup, ListRow } from '../ListRow';
import { StarRating } from '../StarRating';
import { PhotoGallery } from '../PhotoGallery';
import { useToast } from '../../ui/toast';
import {
  buildCatalogVersionActorLabel,
  COMMUNITY_SIGNAL_LABELS,
  COMMUNITY_SIGNAL_ORDER,
  formatCatalogTimestamp,
  formatCatalogVersionAction,
  formatCommunityRatingMeta,
  formatCommunitySignalMeta,
  getCommunitySignals,
} from '../../utils/catalog';

/**
 * Veřejná část cesty: hodnocení, potvrzení od komunity, zdroj, historie,
 * fotky, komentáře a nahlášení problému.
 *
 * Žije v komponentě, ne v obrazovce, protože detail cesty je jeden pro cestu
 * vlastní i katalogovou. Tyhle sekce se ukážou jen tehdy, když cesta má svůj
 * záznam v otevřené databázi — u čistě vlastní cesty není co hodnotit ani
 * komentovat.
 *
 * Stav si drží sama a o změnách záznamu dává vědět přes `onBundleChange`:
 * hodnocení i potvrzení vrací ze serveru celý aktualizovaný záznam, takže
 * obrazovka nad tím nemusí nic přepočítávat.
 */

const REPORT_REASON_OPTIONS: Array<{ value: PublicRouteReportReasonCode; label: string }> = [
  { value: 'incorrect', label: 'Chybné údaje' },
  { value: 'unsafe', label: 'Nevhodné / nebezpečné' },
  { value: 'duplicate', label: 'Duplicitní cesta' },
  { value: 'closed', label: 'Zavřené / retired' },
  { value: 'other', label: 'Jiný problém' },
];

interface RouteCommunitySectionsProps {
  bundle: PublicRouteBundle;
  /** Je po ruce přihlášený sync účet? Bez něj jsou hlasování a komentáře zamčené. */
  accountConfigured: boolean;
  onBundleChange: (bundle: PublicRouteBundle) => void;
}

export function RouteCommunitySections({
  bundle,
  accountConfigured,
  onBundleChange,
}: RouteCommunitySectionsProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const toast = useToast();

  const [rating, setRating] = useState(false);
  const [validatingSignal, setValidatingSignal] = useState<PublicRouteValidationSignal | null>(null);

  const [history, setHistory] = useState<PublicRouteVersion[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');

  const [comments, setComments] = useState<PublicRouteComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  const [reportSheetVisible, setReportSheetVisible] = useState(false);
  const [reportReason, setReportReason] = useState<PublicRouteReportReasonCode>('incorrect');
  const [reportDraft, setReportDraft] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const communitySignals = getCommunitySignals(bundle);

  // Historie a komentáře se načtou hned při otevření detailu. V seznamu to
  // dřív znamenalo request na každé rozbalení karty.
  useEffect(() => {
    let cancelled = false;
    setHistoryLoading(true);
    setCommentsLoading(true);
    setHistoryError('');
    setCommentsError('');

    fetchPublicRouteHistory(bundle.id, 8)
      .then((items) => {
        if (!cancelled) {
          setHistory(items);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setHistoryError(String(error));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      });

    fetchPublicRouteComments(bundle.id)
      .then((items) => {
        if (!cancelled) {
          setComments(items);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setCommentsError(String(error));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCommentsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [bundle.id]);

  const handleRate = useCallback(
    async (nextRating: number) => {
      if (!accountConfigured) {
        toast.show({
          title: 'Hodnocení je zamčené',
          message: 'Pro hodnocení veřejných cest se nejdřív přihlaste ke svému sync účtu v profilu.',
          variant: 'info',
          durationMs: 4200,
        });
        return;
      }

      setRating(true);
      try {
        const updated = await ratePublicRoute(bundle.id, nextRating);
        onBundleChange(updated);
        toast.show({
          title: 'Hodnocení uložené',
          message: `Vaše hodnocení cesty "${updated.route.name}" je ${nextRating}/5.`,
          variant: 'success',
        });
      } catch (error) {
        toast.show({
          title: 'Hodnocení se nepovedlo uložit',
          message: String(error),
          variant: 'error',
          durationMs: 5200,
        });
      } finally {
        setRating(false);
      }
    },
    [accountConfigured, bundle.id, onBundleChange, toast]
  );

  /**
   * Lehká validace (O6). Druhý klik na už aktivní hlas ho odebere - uživatel
   * tak nepotřebuje zvlášť akci "zrušit můj hlas".
   */
  const handleValidate = useCallback(
    async (signal: PublicRouteValidationSignal, verdict: PublicRouteValidationVerdict) => {
      if (!accountConfigured) {
        toast.show({
          title: 'Potvrzování je zamčené',
          message: 'Pro potvrzení údajů se nejdřív přihlaste ke svému sync účtu v profilu.',
          variant: 'info',
          durationMs: 4200,
        });
        return;
      }

      const current = getCommunitySignals(bundle).signals[signal].my_verdict;
      const withdrawing = current === verdict;

      setValidatingSignal(signal);
      try {
        const updated = withdrawing
          ? await withdrawPublicRouteValidation(bundle.id, signal)
          : await submitPublicRouteValidation(bundle.id, signal, verdict);
        onBundleChange(updated);
        toast.show({
          title: withdrawing ? 'Hlas odebraný' : 'Děkujeme za zpětnou vazbu',
          message: withdrawing
            ? `Váš hlas u "${COMMUNITY_SIGNAL_LABELS[signal].title.toLowerCase()}" jsme odebrali.`
            : verdict === 'confirm'
              ? 'Potvrzení jsme uložili. Pomáhá to ostatním poznat, že je záznam v pořádku.'
              : 'Rozpor jsme uložili. Moderátoři si záznam projdou.',
          variant: 'success',
        });
      } catch (error) {
        toast.show({
          title: 'Hlas se nepovedlo uložit',
          message: String(error),
          variant: 'error',
          durationMs: 5200,
        });
      } finally {
        setValidatingSignal(null);
      }
    },
    [accountConfigured, bundle, onBundleChange, toast]
  );

  const handleSubmitComment = useCallback(async () => {
    const draft = commentDraft.trim();
    if (!draft) {
      toast.show({
        title: 'Komentář je prázdný',
        message: 'Napište nejdřív text komentáře k veřejné cestě.',
        variant: 'info',
      });
      return;
    }
    if (!accountConfigured) {
      toast.show({
        title: 'Komentáře jsou zamčené',
        message: 'Pro přidání komentáře se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setCommentSubmitting(true);
    try {
      const created = await createPublicRouteComment(bundle.id, draft);
      setComments((current) => [created, ...current]);
      setCommentDraft('');
      toast.show({
        title: 'Komentář uložený',
        message: `Komentář k cestě "${bundle.route.name}" je zveřejněný.`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({
        title: 'Komentář se nepovedlo uložit',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setCommentSubmitting(false);
    }
  }, [accountConfigured, bundle.id, bundle.route.name, commentDraft, toast]);

  const handleSubmitReport = useCallback(async () => {
    if (!accountConfigured) {
      toast.show({
        title: 'Nahlášení je zamčené',
        message: 'Pro nahlášení problému se nejdřív přihlaste ke svému sync účtu v profilu.',
        variant: 'info',
        durationMs: 4200,
      });
      return;
    }

    setReportSubmitting(true);
    try {
      await createPublicRouteReport(bundle.id, reportReason, reportDraft);
      setReportDraft('');
      setReportSheetVisible(false);
      toast.show({
        title: 'Nahlášení uložené',
        message: `Problém u cesty "${bundle.route.name}" jsme poslali do review.`,
        variant: 'success',
        durationMs: 5200,
      });
    } catch (error) {
      toast.show({
        title: 'Nahlášení se nepovedlo uložit',
        message: String(error),
        variant: 'error',
        durationMs: 5200,
      });
    } finally {
      setReportSubmitting(false);
    }
  }, [accountConfigured, bundle.id, bundle.route.name, reportDraft, reportReason, toast]);

  return (
    <>
      <SectionLabel>Hodnocení v katalogu</SectionLabel>
      <View style={styles.card}>
        <View style={styles.ratingHeader}>
          <Text style={styles.cardTitle}>
            {formatCommunityRatingMeta(bundle.rating_summary.average_rating, bundle.rating_summary.rating_count)}
          </Text>
        </View>
        <View style={styles.ratingRow}>
          <StarRating
            rating={bundle.rating_summary.my_rating ?? 0}
            onRate={rating ? undefined : handleRate}
            size={26}
            readonly={!accountConfigured || rating}
            label="Moje hodnocení cesty"
          />
          <Text style={styles.ratingHint}>
            {rating
              ? 'Ukládám…'
              : bundle.rating_summary.my_rating
                ? `Vaše hodnocení: ${bundle.rating_summary.my_rating}/5`
                : accountConfigured
                  ? 'Ohodnoťte cestu'
                  : 'Přihlaste se pro hlasování'}
          </Text>
        </View>
      </View>

      <SectionLabel>Potvrzení od komunity</SectionLabel>
      <View style={styles.card}>
        <Text style={styles.signalIntro}>
          Jedním klikem řekněte, jestli údaje u cesty sedí. Nemusíte kvůli tomu podávat návrh
          úpravy.
        </Text>
        {COMMUNITY_SIGNAL_ORDER.map((signal, index) => {
          const summary = communitySignals.signals[signal];
          const labels = COMMUNITY_SIGNAL_LABELS[signal];
          const busy = validatingSignal === signal;
          return (
            <View key={signal} style={[styles.signalBlock, index > 0 && styles.signalBlockSpaced]}>
              <View style={styles.signalHeader}>
                <Text style={styles.signalTitle}>{labels.title}</Text>
                <Text style={styles.signalMeta}>
                  {busy ? 'Ukládám…' : formatCommunitySignalMeta(summary)}
                </Text>
              </View>
              <ChipRow>
                <Chip
                  label={labels.confirm}
                  active={summary.my_verdict === 'confirm'}
                  onPress={busy ? undefined : () => handleValidate(signal, 'confirm')}
                />
                <Chip
                  label={labels.dispute}
                  active={summary.my_verdict === 'dispute'}
                  onPress={busy ? undefined : () => handleValidate(signal, 'dispute')}
                />
              </ChipRow>
            </View>
          );
        })}
        {!accountConfigured ? (
          <Text style={styles.signalHint}>Potvrzování vyžaduje přihlášený sync účet.</Text>
        ) : communitySignals.disputed ? (
          <Text style={styles.signalWarning}>
            U této cesty je víc rozporů než potvrzení. Záznam je ve frontě na kontrolu moderátorů.
          </Text>
        ) : null}
      </View>

      <SectionLabel>Autoři a zdroj</SectionLabel>
      <ListGroup>
        {bundle.route.author_name ? (
          <ListRow title="Autor cesty" value={bundle.route.author_name} hideChevron />
        ) : null}
        {bundle.route.uploaded_by_name ? (
          <ListRow title="Do katalogu nahrál" value={bundle.route.uploaded_by_name} hideChevron />
        ) : null}
        <ListRow title="Zdroj" value={bundle.source} hideChevron />
      </ListGroup>

      <SectionLabel>Historie změn v katalogu</SectionLabel>
      {historyLoading ? (
        <SectionHint>Načítám historii…</SectionHint>
      ) : historyError ? (
        <SectionHint>{historyError}</SectionHint>
      ) : history.length === 0 ? (
        <SectionHint>U této cesty zatím není zaznamenaná žádná změna.</SectionHint>
      ) : (
        <View style={styles.card}>
          {history.map((version, index) => {
            const actor = buildCatalogVersionActorLabel(version);
            return (
              <View key={version.id} style={[styles.historyEntry, index > 0 && styles.historyEntrySpaced]}>
                <Text style={styles.historyTitle}>{formatCatalogVersionAction(version.action)}</Text>
                <Text style={styles.historyMeta}>
                  {formatCatalogTimestamp(version.createdAt)}
                  {actor ? ` · ${actor}` : ''}
                </Text>
                {version.sourceReason ? (
                  <Text style={styles.historyReason}>{version.sourceReason}</Text>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <PhotoGallery targetKind="route" targetId={bundle.id} label="Fotky z katalogu" />

      <SectionLabel>Komentáře</SectionLabel>
      {commentsLoading ? (
        <SectionHint>Načítám komentáře…</SectionHint>
      ) : commentsError ? (
        <SectionHint>{commentsError}</SectionHint>
      ) : comments.length === 0 ? (
        <SectionHint>Zatím tu není žádný komentář. Buďte první.</SectionHint>
      ) : (
        <View style={styles.card}>
          {comments.map((comment, index) => (
            <View key={comment.id} style={[styles.comment, index > 0 && styles.commentSpaced]}>
              <View style={styles.commentHeader}>
                <Text style={styles.commentAuthor} numberOfLines={1}>
                  {comment.username || 'Anonym'}
                  {comment.verificationStatus === 'verified' ? ' · ověřený' : ''}
                </Text>
                <Text style={styles.commentMeta}>
                  {comment.createdAt ? formatCatalogTimestamp(comment.createdAt) : 'teď'}
                </Text>
              </View>
              <Text style={styles.commentBody}>{comment.comment}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.composer}>
        <TextInput
          style={styles.commentInput}
          value={commentDraft}
          onChangeText={setCommentDraft}
          placeholder="Napsat komentář..."
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />
        <Button
          title={commentSubmitting ? 'Odesílám...' : 'Přidat komentář'}
          onPress={handleSubmitComment}
          loading={commentSubmitting}
          disabled={!accountConfigured || commentSubmitting}
          fullWidth
        />
        {!accountConfigured ? (
          <SectionHint>Komentáře vyžadují přihlášený sync účet.</SectionHint>
        ) : null}
      </View>

      <ListGroup>
        <ListRow
          icon="info"
          title="Nahlásit problém"
          subtitle="Chybné údaje, duplicita nebo zavřená cesta"
          onPress={() => setReportSheetVisible(true)}
          destructive
        />
      </ListGroup>

      <BottomSheet
        visible={reportSheetVisible}
        title="Nahlásit problém"
        subtitle="Nahlášení projde review moderátorů katalogu."
        onClose={() => setReportSheetVisible(false)}
        footer={
          <>
            <Button
              title="Zrušit"
              onPress={() => setReportSheetVisible(false)}
              variant="secondary"
              style={styles.footerButton}
            />
            <Button
              title={reportSubmitting ? 'Odesílám...' : 'Odeslat'}
              onPress={handleSubmitReport}
              loading={reportSubmitting}
              disabled={!accountConfigured || reportSubmitting}
              style={styles.footerButton}
            />
          </>
        }
      >
        <View>
          <Text style={styles.groupLabel}>Důvod</Text>
          <ChipRow>
            {REPORT_REASON_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                active={reportReason === option.value}
                onPress={() => setReportReason(option.value)}
              />
            ))}
          </ChipRow>
        </View>
        <View>
          <Text style={styles.groupLabel}>Doplňující popis</Text>
          <TextInput
            style={styles.reportInput}
            value={reportDraft}
            onChangeText={setReportDraft}
            placeholder="Co je s cestou špatně?"
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
        </View>
      </BottomSheet>
    </>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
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
    ratingHeader: {
      marginBottom: spacing.md,
    },
    ratingRow: {
      gap: spacing.sm,
    },
    ratingHint: {
      ...typography.caption,
      color: colors.textMuted,
    },
    signalIntro: {
      ...typography.caption,
      color: colors.textMuted,
      lineHeight: 19,
      marginBottom: spacing.md,
    },
    signalBlock: {
      gap: spacing.sm,
    },
    signalBlockSpaced: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    signalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    signalTitle: {
      ...typography.rowTitle,
      color: colors.text,
      flex: 1,
    },
    signalMeta: {
      ...typography.caption,
      color: colors.textMuted,
    },
    signalHint: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: spacing.md,
    },
    signalWarning: {
      ...typography.caption,
      color: colors.warning,
      lineHeight: 19,
      marginTop: spacing.md,
    },
    historyEntry: {
      paddingTop: 0,
    },
    historyEntrySpaced: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    historyTitle: {
      ...typography.rowTitle,
      color: colors.text,
    },
    historyMeta: {
      ...typography.caption,
      color: colors.textMuted,
      marginTop: 2,
    },
    historyReason: {
      ...typography.caption,
      color: colors.text,
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    comment: {
      paddingTop: 0,
    },
    commentSpaced: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    commentHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    commentAuthor: {
      ...typography.caption,
      fontWeight: '800',
      color: colors.text,
      flex: 1,
    },
    commentMeta: {
      fontSize: 11,
      color: colors.textMuted,
    },
    commentBody: {
      ...typography.caption,
      color: colors.text,
      marginTop: spacing.xs,
      lineHeight: 19,
    },
    composer: {
      gap: spacing.md,
    },
    commentInput: {
      backgroundColor: colors.surface,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      minHeight: 80,
      fontSize: 14,
      color: colors.text,
    },
    groupLabel: {
      ...typography.overline,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: spacing.md,
    },
    reportInput: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      minHeight: 96,
      fontSize: 14,
      color: colors.text,
    },
    footerButton: {
      flex: 1,
    },
  });
}
