class CatalogValidationError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.name = 'CatalogValidationError';
    this.statusCode = statusCode;
    if (details && typeof details === 'object') {
      Object.assign(this, details);
    }
  }
}

const { recordCatalogRouteVersion } = require('./catalog-history');

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

const DUPLICATE_SUGGESTION_MIN_SCORE = 45;
const DUPLICATE_CONFLICT_MIN_SCORE = 65;

function buildCatalogSelectQuery(whereClause = '', options = {}) {
  const myRatingSelect =
    options.myRatingParam
      ? `my_rating.rating AS my_user_rating`
      : `NULL::INTEGER AS my_user_rating`;
  const myRatingJoin =
    options.myRatingParam
      ? `
    LEFT JOIN catalog_route_ratings my_rating
      ON my_rating.catalog_route_id = route.id
     AND my_rating.user_id = ${options.myRatingParam}`
      : '';
  // O6: vlastní komunitní signály se přibalí k bundlu, aby mobil nemusel
  // dělat druhý request jen kvůli tomu, co uživatel u cesty už odklikl.
  const myValidationSelect =
    options.myRatingParam
      ? `
      my_validations.my_existence_verdict,
      my_validations.my_grade_verdict,
      my_validations.my_location_verdict,
      my_validations.my_existence_note,
      my_validations.my_grade_note,
      my_validations.my_location_note`
      : `
      NULL::TEXT AS my_existence_verdict,
      NULL::TEXT AS my_grade_verdict,
      NULL::TEXT AS my_location_verdict,
      NULL::TEXT AS my_existence_note,
      NULL::TEXT AS my_grade_note,
      NULL::TEXT AS my_location_note`;
  const myValidationJoin =
    options.myRatingParam
      ? `
    LEFT JOIN (
      SELECT
        catalog_route_id,
        MAX(verdict) FILTER (WHERE signal = 'existence') AS my_existence_verdict,
        MAX(verdict) FILTER (WHERE signal = 'grade') AS my_grade_verdict,
        MAX(verdict) FILTER (WHERE signal = 'location') AS my_location_verdict,
        MAX(note) FILTER (WHERE signal = 'existence') AS my_existence_note,
        MAX(note) FILTER (WHERE signal = 'grade') AS my_grade_note,
        MAX(note) FILTER (WHERE signal = 'location') AS my_location_note
      FROM catalog_route_validations
      WHERE user_id = ${options.myRatingParam}
      GROUP BY catalog_route_id
    ) my_validations ON my_validations.catalog_route_id = route.id`
      : '';
  return `
    SELECT
      route.id,
      route.route_id,
      route.source,
      route.source_url,
      route.name AS route_name,
      route.grade,
      route.grade_system,
      route.grade_index,
      route.type AS route_type,
      route.description,
      route.rating,
      route.latitude AS route_latitude,
      route.longitude AS route_longitude,
      route.photo_uri,
      route.rock_type,
      route.indoor_color,
      route.author_name,
      route.uploaded_by_name,
      route.owner_user_id,
      owner_user.verification_status AS owner_verification_status,
      owner_user.verified_at AS owner_verified_at,
      route.route_date,
      route.route_status,
      route.favorite AS route_favorite,
      route.last_ascent_date,
      route.ascent_count,
      route.created_at AS route_created_at,
      route.updated_at AS route_updated_at,
      route.synced AS route_synced,
      rating_stats.average_rating,
      rating_stats.rating_count,
      ${myRatingSelect},
      quality_versions.approved_edit_count,
      quality_versions.last_quality_check_at,
      quality_submissions.community_confirmation_count,
      validation_stats.existence_confirm_count,
      validation_stats.existence_dispute_count,
      validation_stats.grade_confirm_count,
      validation_stats.grade_dispute_count,
      validation_stats.location_confirm_count,
      validation_stats.location_dispute_count,
      ${myValidationSelect},
      area.id AS area_id,
      area.name AS area_name,
      area.type AS area_type,
      area.favorite AS area_favorite,
      area.preview_uri AS area_preview_uri,
      area.latitude AS area_latitude,
      area.longitude AS area_longitude,
      area.created_at AS area_created_at,
      area.updated_at AS area_updated_at,
      area.synced AS area_synced,
      crag.id AS crag_id,
      crag.name AS crag_name,
      crag.latitude AS crag_latitude,
      crag.longitude AS crag_longitude,
      crag.created_at AS crag_created_at,
      crag.updated_at AS crag_updated_at,
      crag.synced AS crag_synced,
      sector.id AS sector_id,
      sector.name AS sector_name,
      sector.latitude AS sector_latitude,
      sector.longitude AS sector_longitude,
      sector.created_at AS sector_created_at,
      sector.updated_at AS sector_updated_at,
      sector.synced AS sector_synced
    FROM catalog_routes route
    LEFT JOIN app_users owner_user ON owner_user.user_id = route.owner_user_id
    LEFT JOIN (
      SELECT
        catalog_route_id,
        ROUND(AVG(rating)::numeric, 2) AS average_rating,
        COUNT(*)::INTEGER AS rating_count
      FROM catalog_route_ratings
      GROUP BY catalog_route_id
    ) rating_stats ON rating_stats.catalog_route_id = route.id
    ${myRatingJoin}
    LEFT JOIN (
      SELECT
        catalog_route_id,
        COUNT(*) FILTER (WHERE action <> 'created' AND action <> 'deleted')::INTEGER AS approved_edit_count,
        MAX(created_at) AS last_quality_check_at
      FROM catalog_route_versions
      GROUP BY catalog_route_id
    ) quality_versions ON quality_versions.catalog_route_id = route.id
    LEFT JOIN (
      SELECT
        approved_catalog_id AS catalog_route_id,
        COUNT(*) FILTER (WHERE submission_status = 'approved')::INTEGER AS community_confirmation_count
      FROM pending_catalog_submissions
      WHERE approved_catalog_id IS NOT NULL
      GROUP BY approved_catalog_id
    ) quality_submissions ON quality_submissions.catalog_route_id = route.id
    LEFT JOIN (
      SELECT
        catalog_route_id,
        COUNT(*) FILTER (WHERE signal = 'existence' AND verdict = 'confirm')::INTEGER AS existence_confirm_count,
        COUNT(*) FILTER (WHERE signal = 'existence' AND verdict = 'dispute')::INTEGER AS existence_dispute_count,
        COUNT(*) FILTER (WHERE signal = 'grade' AND verdict = 'confirm')::INTEGER AS grade_confirm_count,
        COUNT(*) FILTER (WHERE signal = 'grade' AND verdict = 'dispute')::INTEGER AS grade_dispute_count,
        COUNT(*) FILTER (WHERE signal = 'location' AND verdict = 'confirm')::INTEGER AS location_confirm_count,
        COUNT(*) FILTER (WHERE signal = 'location' AND verdict = 'dispute')::INTEGER AS location_dispute_count
      FROM catalog_route_validations
      GROUP BY catalog_route_id
    ) validation_stats ON validation_stats.catalog_route_id = route.id
    ${myValidationJoin}
    INNER JOIN catalog_areas area ON area.id = route.area_id
    LEFT JOIN catalog_crags crag ON crag.id = route.crag_id
    LEFT JOIN catalog_sectors sector ON sector.id = route.sector_id
    ${whereClause}
  `;
}

/**
 * Komunitní signály (O6) z agregovaných sloupců katalogového selectu.
 *
 * Tvar musí odpovídat `buildValidationSummary` v `catalog-validations.js`,
 * aby mobil zpracovával odpověď z detailu i z hlasování stejně.
 */
function mapCommunitySignals(row) {
  const signals = {
    existence: {
      confirm_count: toNonNegativeInteger(row.existence_confirm_count),
      dispute_count: toNonNegativeInteger(row.existence_dispute_count),
      my_verdict: normalizeVerdictValue(row.my_existence_verdict),
      my_note: row.my_existence_note || null,
    },
    grade: {
      confirm_count: toNonNegativeInteger(row.grade_confirm_count),
      dispute_count: toNonNegativeInteger(row.grade_dispute_count),
      my_verdict: normalizeVerdictValue(row.my_grade_verdict),
      my_note: row.my_grade_note || null,
    },
    location: {
      confirm_count: toNonNegativeInteger(row.location_confirm_count),
      dispute_count: toNonNegativeInteger(row.location_dispute_count),
      my_verdict: normalizeVerdictValue(row.my_location_verdict),
      my_note: row.my_location_note || null,
    },
  };

  const confirmTotal = Object.values(signals).reduce((total, item) => total + item.confirm_count, 0);
  const disputeTotal = Object.values(signals).reduce((total, item) => total + item.dispute_count, 0);

  return {
    signals,
    confirm_total: confirmTotal,
    dispute_total: disputeTotal,
    disputed: disputeTotal > 0 && disputeTotal >= confirmTotal,
  };
}

function normalizeVerdictValue(value) {
  return value === 'confirm' || value === 'dispute' ? value : null;
}

function mapCatalogRow(row) {
  const communitySignals = mapCommunitySignals(row);
  const ratingAverage = toNullableNumber(row.average_rating);
  const ratingCount = toNonNegativeInteger(row.rating_count) || (row.rating !== null && row.rating !== undefined ? 1 : 0);
  const myRating = toNullableInteger(row.my_user_rating);
  const area = {
    id: row.area_id,
    name: row.area_name,
    type: row.area_type,
    favorite: Boolean(row.area_favorite),
    preview_uri: row.area_preview_uri || null,
    latitude: toNullableNumber(row.area_latitude),
    longitude: toNullableNumber(row.area_longitude),
    created_at: toIsoString(row.area_created_at),
    updated_at: toIsoString(row.area_updated_at),
    synced: Boolean(row.area_synced),
  };

  const crag = row.crag_id
    ? {
        id: row.crag_id,
        name: row.crag_name,
        area_id: row.area_id,
        latitude: toNullableNumber(row.crag_latitude),
        longitude: toNullableNumber(row.crag_longitude),
        created_at: toIsoString(row.crag_created_at),
        updated_at: toIsoString(row.crag_updated_at),
        synced: Boolean(row.crag_synced),
      }
    : null;

  const sector = row.sector_id
    ? {
        id: row.sector_id,
        name: row.sector_name,
        area_id: row.area_id,
        crag_id: row.crag_id || null,
        latitude: toNullableNumber(row.sector_latitude),
        longitude: toNullableNumber(row.sector_longitude),
        created_at: toIsoString(row.sector_created_at),
        updated_at: toIsoString(row.sector_updated_at),
        synced: Boolean(row.sector_synced),
      }
    : null;

  return {
    id: row.id,
    source: row.source,
    source_url: row.source_url,
    rating_summary: {
      average_rating: ratingAverage ?? toNullableInteger(row.rating),
      rating_count: ratingCount,
      my_rating: myRating,
    },
    quality: {
      approved_edit_count: toNonNegativeInteger(row.approved_edit_count),
      community_confirmation_count: toNonNegativeInteger(row.community_confirmation_count),
      last_quality_check_at: toIsoString(row.last_quality_check_at) || toIsoString(row.route_updated_at),
      publisher_verification_status: row.owner_verification_status === 'verified' ? 'verified' : 'unverified',
      publisher_verified_at: toIsoString(row.owner_verified_at),
      // O6: lehká validace komunity. Sčítá se přes všechny signály, aby
      // badge "potvrzeno komunitou" nestála jen na schválených úpravách.
      community_validation_count: communitySignals.confirm_total,
      community_dispute_count: communitySignals.dispute_total,
    },
    community_signals: communitySignals,
    area,
    crag,
    sector,
    route: {
      id: row.route_id,
      name: row.route_name,
      grade: row.grade || '',
      grade_system: row.grade_system || '',
      grade_index: toNullableInteger(row.grade_index),
      type: row.route_type,
      description: row.description || '',
      rating:
        ratingAverage !== null
          ? Math.max(1, Math.min(5, Math.round(ratingAverage)))
          : toNullableInteger(row.rating),
      latitude: toNullableNumber(row.route_latitude),
      longitude: toNullableNumber(row.route_longitude),
      area_id: row.area_id,
      crag_id: row.crag_id || null,
      sector_id: row.sector_id || null,
      photo_uri: row.photo_uri || null,
      rock_type: row.rock_type || '',
      indoor_color: row.indoor_color || '',
      author_name: row.author_name || '',
      uploaded_by_name: row.uploaded_by_name || '',
      route_date: toDateText(row.route_date),
      route_status: row.route_status || '',
      favorite: Boolean(row.route_favorite),
      last_ascent_date: toDateText(row.last_ascent_date),
      ascent_count: toNonNegativeInteger(row.ascent_count),
      created_at: toIsoString(row.route_created_at),
      updated_at: toIsoString(row.route_updated_at),
      synced: Boolean(row.route_synced),
    },
  };
}

async function upsertCatalogEntry(client, input, existingItem = null, requestedExistingId = null) {
  const normalizedRequestedId =
    typeof requestedExistingId === 'string' && requestedExistingId.trim() ? requestedExistingId.trim() : null;
  const normalized = normalizeCatalogEntry(input, existingItem, normalizedRequestedId);
  const persistedOwnerUserId =
    (await getCatalogRouteOwnerUserId(client, normalizedRequestedId)) ||
    (await getCatalogRouteOwnerUserId(client, normalized.id)) ||
    null;
  const ownerUserId = normalizeOwnerUserId(input?.owner_user_id) || persistedOwnerUserId;

  const duplicateResult = await client.query(
    `
      SELECT id
      FROM catalog_routes
      WHERE id = $1 AND ($2::TEXT IS NULL OR id <> $2)
    `,
    [normalized.id, normalizedRequestedId]
  );

  if (duplicateResult.rowCount > 0) {
    throw new CatalogValidationError(`Catalog route "${normalized.id}" already exists.`);
  }

  const conflictingRoute = await findCatalogDuplicateCandidate(client, normalized, normalizedRequestedId, {
    minimumScore: DUPLICATE_CONFLICT_MIN_SCORE,
  });
  if (conflictingRoute) {
    throw new CatalogValidationError(buildCatalogDuplicateMessage(conflictingRoute), 409, {
      code: 'duplicate_candidate',
      existingItem: cloneValue(conflictingRoute.item),
      duplicateMatch: {
        similarityScore: conflictingRoute.similarityScore,
        confidence: conflictingRoute.confidence,
        reasonLabels: conflictingRoute.reasonLabels,
      },
    });
  }

  await client.query(
    `
      INSERT INTO catalog_areas (
        id,
        name,
        type,
        favorite,
        preview_uri,
        latitude,
        longitude,
        created_at,
        updated_at,
        synced
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (id)
      DO UPDATE SET
        name = EXCLUDED.name,
        type = EXCLUDED.type,
        favorite = EXCLUDED.favorite,
        -- Zveřejnění bez ikony nesmí smazat ikonu, kterou oblast už má.
        preview_uri = COALESCE(EXCLUDED.preview_uri, catalog_areas.preview_uri),
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        updated_at = EXCLUDED.updated_at,
        synced = EXCLUDED.synced
    `,
    [
      normalized.area.id,
      normalized.area.name,
      normalized.area.type,
      normalized.area.favorite,
      normalized.area.preview_uri,
      normalized.area.latitude,
      normalized.area.longitude,
      normalized.area.created_at,
      normalized.area.updated_at,
      normalized.area.synced,
    ]
  );

  if (normalized.crag) {
    await client.query(
      `
        INSERT INTO catalog_crags (
          id,
          area_id,
          name,
          latitude,
          longitude,
          created_at,
          updated_at,
          synced
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (id)
        DO UPDATE SET
          area_id = EXCLUDED.area_id,
          name = EXCLUDED.name,
          latitude = EXCLUDED.latitude,
          longitude = EXCLUDED.longitude,
          updated_at = EXCLUDED.updated_at,
          synced = EXCLUDED.synced
      `,
      [
        normalized.crag.id,
        normalized.crag.area_id,
        normalized.crag.name,
        normalized.crag.latitude,
        normalized.crag.longitude,
        normalized.crag.created_at,
        normalized.crag.updated_at,
        normalized.crag.synced,
      ]
    );
  }

  if (normalized.sector) {
    await client.query(
      `
        INSERT INTO catalog_sectors (
          id,
          area_id,
          crag_id,
          name,
          latitude,
          longitude,
          created_at,
          updated_at,
          synced
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (id)
        DO UPDATE SET
          area_id = EXCLUDED.area_id,
          crag_id = EXCLUDED.crag_id,
          name = EXCLUDED.name,
          latitude = EXCLUDED.latitude,
          longitude = EXCLUDED.longitude,
          updated_at = EXCLUDED.updated_at,
          synced = EXCLUDED.synced
      `,
      [
        normalized.sector.id,
        normalized.sector.area_id,
        normalized.sector.crag_id,
        normalized.sector.name,
        normalized.sector.latitude,
        normalized.sector.longitude,
        normalized.sector.created_at,
        normalized.sector.updated_at,
        normalized.sector.synced,
      ]
    );
  }

  await client.query(
    `
      INSERT INTO catalog_routes (
        id,
        route_id,
        source,
        source_url,
        area_id,
        crag_id,
        sector_id,
        name,
        grade,
        grade_system,
        grade_index,
        type,
        description,
        rating,
        latitude,
        longitude,
        photo_uri,
        rock_type,
        indoor_color,
        author_name,
        uploaded_by_name,
        owner_user_id,
        route_date,
        route_status,
        favorite,
        last_ascent_date,
        ascent_count,
        created_at,
        updated_at,
        synced
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30
      )
      ON CONFLICT (id)
      DO UPDATE SET
        route_id = EXCLUDED.route_id,
        source = EXCLUDED.source,
        source_url = EXCLUDED.source_url,
        area_id = EXCLUDED.area_id,
        crag_id = EXCLUDED.crag_id,
        sector_id = EXCLUDED.sector_id,
        name = EXCLUDED.name,
        grade = EXCLUDED.grade,
        grade_system = EXCLUDED.grade_system,
        grade_index = EXCLUDED.grade_index,
        type = EXCLUDED.type,
        description = EXCLUDED.description,
        rating = EXCLUDED.rating,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        photo_uri = EXCLUDED.photo_uri,
        rock_type = EXCLUDED.rock_type,
        indoor_color = EXCLUDED.indoor_color,
        author_name = EXCLUDED.author_name,
        uploaded_by_name = EXCLUDED.uploaded_by_name,
        owner_user_id = EXCLUDED.owner_user_id,
        route_date = EXCLUDED.route_date,
        route_status = EXCLUDED.route_status,
        favorite = EXCLUDED.favorite,
        last_ascent_date = EXCLUDED.last_ascent_date,
        ascent_count = EXCLUDED.ascent_count,
        updated_at = EXCLUDED.updated_at,
        synced = EXCLUDED.synced
    `,
    [
      normalized.id,
      normalized.route.id,
      normalized.source,
      normalized.source_url,
      normalized.area.id,
      normalized.crag?.id || null,
      normalized.sector?.id || null,
      normalized.route.name,
      normalized.route.grade,
      normalized.route.grade_system,
      normalized.route.grade_index,
      normalized.route.type,
      normalized.route.description,
      normalized.route.rating,
      normalized.route.latitude,
      normalized.route.longitude,
      normalized.route.photo_uri,
      normalized.route.rock_type,
      normalized.route.indoor_color,
      normalized.route.author_name,
      normalized.route.uploaded_by_name,
      ownerUserId,
      normalized.route.route_date,
      normalized.route.route_status,
      normalized.route.favorite,
      normalized.route.last_ascent_date,
      normalized.route.ascent_count,
      normalized.route.created_at,
      normalized.route.updated_at,
      normalized.route.synced,
    ]
  );

  if (normalizedRequestedId && normalizedRequestedId !== normalized.id) {
    // Komunitní fotky patří cestě, ne jejímu ID. Při přeznačení je musíme
    // přesunout na nové ID — jinak by je vzal s sebou kaskádový DELETE níž.
    // Případné duplikáty (stejný checksum u obou ID) by narazily na unikátní
    // index, tak ty staré nejdřív zahodíme.
    await client.query(
      `
        DELETE FROM catalog_photos AS stale
        WHERE stale.catalog_route_id = $1
          AND EXISTS (
            SELECT 1
            FROM catalog_photos AS kept
            WHERE kept.catalog_route_id = $2
              AND kept.checksum = stale.checksum
          )
      `,
      [normalizedRequestedId, normalized.id]
    );
    await client.query(
      `
        UPDATE catalog_photos
        SET catalog_route_id = $2,
            updated_at = NOW()
        WHERE catalog_route_id = $1
      `,
      [normalizedRequestedId, normalized.id]
    );
    await client.query(`DELETE FROM catalog_routes WHERE id = $1`, [normalizedRequestedId]);
  }

  await cleanupCatalogOrphans(client, {
    areaIds: [existingItem?.area?.id],
    cragIds: [existingItem?.crag?.id],
    sectorIds: [existingItem?.sector?.id],
  });

  if (input?.skip_version_recording !== true) {
    await recordCatalogRouteVersion(client, {
      routeId: normalized.id,
      snapshot: normalized,
      previousSnapshot: existingItem || null,
      action: typeof input?.version_action === 'string' ? input.version_action : null,
      actorAdminId: typeof input?.version_actor_admin_id === 'string' ? input.version_actor_admin_id : null,
      actorUserId: typeof input?.version_actor_user_id === 'string' ? input.version_actor_user_id : null,
      sourceKind: typeof input?.version_source_kind === 'string' ? input.version_source_kind : null,
      sourceSubmissionId: typeof input?.version_submission_id === 'string' ? input.version_submission_id : null,
      sourceReviewId: typeof input?.version_review_id === 'string' ? input.version_review_id : null,
      sourceReason: typeof input?.version_reason === 'string' ? input.version_reason : null,
      createdAt: normalized.route?.updated_at || null,
    });
  }

  return cloneValue(normalized);
}

async function getCatalogRouteOwnerUserId(client, routeId) {
  if (typeof routeId !== 'string' || !routeId.trim()) {
    return null;
  }

  const result = await client.query(
    `
      SELECT owner_user_id
      FROM catalog_routes
      WHERE id = $1
      LIMIT 1
    `,
    [routeId.trim()]
  );

  return normalizeOwnerUserId(result.rows[0]?.owner_user_id);
}

async function findConflictingCatalogRoute(client, normalized, excludedId = null) {
  const duplicate = await findCatalogDuplicateCandidate(client, normalized, excludedId, {
    minimumScore: DUPLICATE_CONFLICT_MIN_SCORE,
  });
  return duplicate?.item || null;
}

async function findCatalogDuplicateCandidate(client, input, excludedId = null, { minimumScore = DUPLICATE_SUGGESTION_MIN_SCORE } = {}) {
  const normalized = normalizeCatalogEntry(input, null, excludedId);
  const locationKeys = buildCatalogLocationUniquenessKeys(normalized.route);
  const result = await client.query(
    buildCatalogSelectQuery(`
      WHERE route.type = $1
        AND ($2::TEXT IS NULL OR route.id <> $2)
        AND (
          LOWER(TRIM(route.name)) = LOWER(TRIM($3))
          OR ($4::TEXT <> '' AND COALESCE(route.area_id, '') = $4)
          OR ($5::TEXT <> '' AND COALESCE(route.crag_id, '') = $5)
          OR ($6::TEXT <> '' AND COALESCE(route.sector_id, '') = $6)
          OR (
            $7::numeric IS NOT NULL
            AND $8::numeric IS NOT NULL
            AND route.latitude IS NOT NULL
            AND route.longitude IS NOT NULL
            AND ABS(route.latitude::numeric - $7::numeric) <= 0.0015
            AND ABS(route.longitude::numeric - $8::numeric) <= 0.0015
          )
        )
      ORDER BY route.updated_at DESC, route.id ASC
      LIMIT 25
    `),
    [
      normalized.route.type,
      excludedId,
      normalized.route.name,
      locationKeys.areaKey,
      locationKeys.cragKey,
      locationKeys.sectorKey,
      locationKeys.latitudeKey,
      locationKeys.longitudeKey,
    ]
  );

  const duplicateMatches = result.rows
    .map((row) => buildCatalogDuplicateMatch(normalized, mapCatalogRow(row)))
    .filter((item) => item && item.similarityScore >= minimumScore)
    .sort((left, right) => {
      if (right.similarityScore !== left.similarityScore) {
        return right.similarityScore - left.similarityScore;
      }
      return String(left.item.id || '').localeCompare(String(right.item.id || ''), 'cs');
    });

  return duplicateMatches[0] || null;
}

function buildCatalogDuplicateMatch(input, existingItem) {
  if (!input || !existingItem?.route) {
    return null;
  }

  const normalizedInput = normalizeCatalogEntry(input, null, input?.id || null);
  const normalizedInputName = normalizeCatalogDuplicateText(normalizedInput.route?.name);
  const normalizedExistingName = normalizeCatalogDuplicateText(existingItem.route?.name);
  const reasonLabels = [];
  let similarityScore = 0;

  if (normalizedInput.route?.type && normalizedInput.route.type === existingItem.route?.type) {
    similarityScore += 6;
  }

  if (normalizedInputName && normalizedExistingName) {
    if (normalizedInputName === normalizedExistingName) {
      similarityScore += 42;
      reasonLabels.push('Stejný název');
    } else {
      const tokenOverlap = computeCatalogDuplicateTokenOverlap(normalizedInputName, normalizedExistingName);
      if (tokenOverlap >= 0.75) {
        similarityScore += 24;
        reasonLabels.push('Velmi podobný název');
      } else if (
        tokenOverlap >= 0.5 ||
        normalizedInputName.includes(normalizedExistingName) ||
        normalizedExistingName.includes(normalizedInputName)
      ) {
        similarityScore += 14;
        reasonLabels.push('Podobný název');
      }
    }
  }

  if (normalizedInput.route?.sector_id && normalizedInput.route.sector_id === existingItem.route?.sector_id) {
    similarityScore += 26;
    reasonLabels.push('Stejný sektor');
  } else if (normalizedInput.route?.crag_id && normalizedInput.route.crag_id === existingItem.route?.crag_id) {
    similarityScore += 18;
    reasonLabels.push('Stejná skála');
  } else if (normalizedInput.route?.area_id && normalizedInput.route.area_id === existingItem.route?.area_id) {
    similarityScore += 10;
    reasonLabels.push('Stejná oblast');
  }

  const coordinateDistanceMeters = computeCatalogDuplicateDistanceMeters(normalizedInput.route, existingItem.route);
  if (coordinateDistanceMeters !== null) {
    if (coordinateDistanceMeters <= 12) {
      similarityScore += 18;
      reasonLabels.push('Téměř stejné GPS');
    } else if (coordinateDistanceMeters <= 60) {
      similarityScore += 10;
      reasonLabels.push('Blízké GPS');
    }
  }

  const sameGradeSystem =
    normalizedInput.route?.grade_system &&
    existingItem.route?.grade_system &&
    normalizedInput.route.grade_system === existingItem.route.grade_system;
  if (sameGradeSystem && normalizedInput.route?.grade && normalizedInput.route.grade === existingItem.route?.grade) {
    similarityScore += 12;
    reasonLabels.push('Stejná obtížnost');
  } else if (
    sameGradeSystem &&
    Number.isInteger(normalizedInput.route?.grade_index) &&
    Number.isInteger(existingItem.route?.grade_index) &&
    Math.abs(normalizedInput.route.grade_index - existingItem.route.grade_index) <= 1
  ) {
    similarityScore += 8;
    reasonLabels.push('Podobná obtížnost');
  }

  if (
    normalizedInput.route?.author_name &&
    existingItem.route?.author_name &&
    normalizeCatalogDuplicateText(normalizedInput.route.author_name) ===
      normalizeCatalogDuplicateText(existingItem.route.author_name)
  ) {
    similarityScore += 4;
    reasonLabels.push('Stejný autor');
  }

  return {
    item: cloneValue(existingItem),
    similarityScore,
    confidence: similarityScore >= 80 ? 'high' : similarityScore >= DUPLICATE_CONFLICT_MIN_SCORE ? 'medium' : 'low',
    reasonLabels: Array.from(new Set(reasonLabels)),
  };
}

function buildCatalogLocationUniquenessKeys(route) {
  const areaKey = route.area_id || '';
  const cragKey = route.crag_id || '';
  const sectorKey = route.sector_id || '';
  const hasHierarchyLocation = areaKey !== '' || cragKey !== '' || sectorKey !== '';

  return {
    areaKey,
    cragKey,
    sectorKey,
    latitudeKey: hasHierarchyLocation || route.latitude === null ? null : Number(route.latitude.toFixed(5)),
    longitudeKey: hasHierarchyLocation || route.longitude === null ? null : Number(route.longitude.toFixed(5)),
  };
}

function buildCatalogDuplicateMessage(duplicateMatch) {
  const item = duplicateMatch?.item || duplicateMatch;
  const locationParts = [item.area?.name, item.crag?.name, item.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );

  const locationLabel = locationParts.length > 0
    ? locationParts.join(' > ')
    : item.route?.latitude !== null && item.route?.longitude !== null
      ? `GPS ${Number(item.route.latitude).toFixed(5)}, ${Number(item.route.longitude).toFixed(5)}`
      : '';

  const reasonSuffix =
    Array.isArray(duplicateMatch?.reasonLabels) && duplicateMatch.reasonLabels.length > 0
      ? ` Signály shody: ${duplicateMatch.reasonLabels.slice(0, 3).join(', ')}.`
      : '';

  return locationLabel
    ? `V otevřené databázi už nejspíš existuje cesta "${item.route.name}" v lokaci ${locationLabel}.${reasonSuffix}`
    : `V otevřené databázi už nejspíš existuje cesta "${item.route.name}" na stejném místě.${reasonSuffix}`;
}

function normalizeCatalogDuplicateText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function computeCatalogDuplicateTokenOverlap(leftText, rightText) {
  const leftTokens = new Set(String(leftText || '').split(' ').filter((token) => token.length >= 2));
  const rightTokens = new Set(String(rightText || '').split(' ').filter((token) => token.length >= 2));
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }

  let sharedCount = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      sharedCount += 1;
    }
  }

  return sharedCount / Math.max(leftTokens.size, rightTokens.size);
}

function computeCatalogDuplicateDistanceMeters(leftRoute, rightRoute) {
  if (
    leftRoute?.latitude === null ||
    leftRoute?.latitude === undefined ||
    leftRoute?.longitude === null ||
    leftRoute?.longitude === undefined ||
    rightRoute?.latitude === null ||
    rightRoute?.latitude === undefined ||
    rightRoute?.longitude === null ||
    rightRoute?.longitude === undefined
  ) {
    return null;
  }

  const latitudeDelta = Number(leftRoute.latitude) - Number(rightRoute.latitude);
  const longitudeDelta = Number(leftRoute.longitude) - Number(rightRoute.longitude);
  const latitudeMeters = latitudeDelta * 111_320;
  const longitudeMeters =
    longitudeDelta * 111_320 * Math.cos(((Number(leftRoute.latitude) + Number(rightRoute.latitude)) / 2) * (Math.PI / 180));

  return Math.sqrt(latitudeMeters ** 2 + longitudeMeters ** 2);
}

async function cleanupCatalogOrphans(client, { areaIds = [], cragIds = [], sectorIds = [] } = {}) {
  const normalizedSectorIds = uniqueIds(sectorIds);
  const normalizedCragIds = uniqueIds(cragIds);
  const normalizedAreaIds = uniqueIds(areaIds);

  for (const sectorId of normalizedSectorIds) {
    await client.query(
      `
        DELETE FROM catalog_sectors
        WHERE id = $1
          AND NOT EXISTS (
            SELECT 1 FROM catalog_routes WHERE sector_id = $1
          )
      `,
      [sectorId]
    );
  }

  for (const cragId of normalizedCragIds) {
    await client.query(
      `
        DELETE FROM catalog_crags
        WHERE id = $1
          AND NOT EXISTS (
            SELECT 1 FROM catalog_routes WHERE crag_id = $1
          )
          AND NOT EXISTS (
            SELECT 1 FROM catalog_sectors WHERE crag_id = $1
          )
      `,
      [cragId]
    );
  }

  for (const areaId of normalizedAreaIds) {
    await client.query(
      `
        DELETE FROM catalog_areas
        WHERE id = $1
          -- Oblast zveřejněná samostatně není sirotek, i když je prázdná.
          AND created_by_user_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM catalog_routes WHERE area_id = $1
          )
          AND NOT EXISTS (
            SELECT 1 FROM catalog_crags WHERE area_id = $1
          )
          AND NOT EXISTS (
            SELECT 1 FROM catalog_sectors WHERE area_id = $1
          )
      `,
      [areaId]
    );
  }
}

function normalizeCatalogEntry(input, existingItem, requestedExistingId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new CatalogValidationError('Catalog route body must be an object.');
  }

  const now = new Date().toISOString();
  const existing = existingItem || null;
  const areaRaw = ensureRecordObject(input.area, 'Catalog route area');
  const routeRaw = ensureRecordObject(input.route, 'Catalog route route');
  const cragRaw = normalizeOptionalRecord(input.crag);
  const sectorRaw = normalizeOptionalRecord(input.sector);

  const areaName = requireNonEmptyText(areaRaw.name, 'Area name');
  const areaType = requireNonEmptyText(areaRaw.type, 'Area type');
  const routeName = requireNonEmptyText(routeRaw.name, 'Route name');
  const routeType = normalizeText(routeRaw.type) || normalizeText(existing?.route?.type) || areaType;

  const entryId =
    normalizeId(input.id) ||
    normalizeId(existing?.id) ||
    normalizeId(requestedExistingId) ||
    `open-${toSlug(areaName)}-${toSlug(routeName)}`;

  const areaId = normalizeId(areaRaw.id) || normalizeId(existing?.area?.id) || `open-area-${toSlug(areaName)}`;
  const cragId =
    cragRaw && hasMeaningfulRecord(cragRaw)
      ? normalizeId(cragRaw.id) || normalizeId(existing?.crag?.id) || `open-crag-${toSlug(cragRaw.name)}`
      : null;
  const sectorId =
    sectorRaw && hasMeaningfulRecord(sectorRaw)
      ? normalizeId(sectorRaw.id) || normalizeId(existing?.sector?.id) || `open-sector-${toSlug(sectorRaw.name)}`
      : null;

  const area = {
    id: areaId,
    name: areaName,
    type: areaType,
    favorite: Boolean(areaRaw.favorite ?? existing?.area?.favorite ?? false),
    preview_uri: normalizeNullableText(areaRaw.preview_uri, existing?.area?.preview_uri),
    latitude: normalizeNullableNumber(areaRaw.latitude, existing?.area?.latitude),
    longitude: normalizeNullableNumber(areaRaw.longitude, existing?.area?.longitude),
    created_at: normalizeText(areaRaw.created_at) || existing?.area?.created_at || now,
    updated_at: now,
    synced: true,
  };

  const crag =
    cragId && cragRaw && hasMeaningfulRecord(cragRaw)
      ? {
          id: cragId,
          name: requireNonEmptyText(cragRaw.name, 'Crag name'),
          area_id: area.id,
          latitude: normalizeNullableNumber(cragRaw.latitude, existing?.crag?.latitude),
          longitude: normalizeNullableNumber(cragRaw.longitude, existing?.crag?.longitude),
          created_at: normalizeText(cragRaw.created_at) || existing?.crag?.created_at || now,
          updated_at: now,
          synced: true,
        }
      : null;

  const sector =
    sectorId && sectorRaw && hasMeaningfulRecord(sectorRaw)
      ? {
          id: sectorId,
          name: requireNonEmptyText(sectorRaw.name, 'Sector name'),
          crag_id: crag?.id || null,
          area_id: area.id,
          latitude: normalizeNullableNumber(sectorRaw.latitude, existing?.sector?.latitude),
          longitude: normalizeNullableNumber(sectorRaw.longitude, existing?.sector?.longitude),
          created_at: normalizeText(sectorRaw.created_at) || existing?.sector?.created_at || now,
          updated_at: now,
          synced: true,
        }
      : null;

  const route = {
    id: normalizeId(routeRaw.id) || normalizeId(existing?.route?.id) || `open-route-${toSlug(routeName)}`,
    name: routeName,
    grade: normalizeText(routeRaw.grade) || normalizeText(existing?.route?.grade) || '',
    grade_system: normalizeText(routeRaw.grade_system) || normalizeText(existing?.route?.grade_system) || '',
    grade_index: normalizeNullableInteger(routeRaw.grade_index, existing?.route?.grade_index),
    type: routeType,
    description: normalizeText(routeRaw.description) || normalizeText(existing?.route?.description) || '',
    rating: normalizeNullableInteger(routeRaw.rating, existing?.route?.rating),
    latitude: normalizeNullableNumber(routeRaw.latitude, existing?.route?.latitude),
    longitude: normalizeNullableNumber(routeRaw.longitude, existing?.route?.longitude),
    area_id: area.id,
    crag_id: crag?.id || null,
    sector_id: sector?.id || null,
    photo_uri: normalizeNullableText(routeRaw.photo_uri, existing?.route?.photo_uri),
    rock_type: normalizeText(routeRaw.rock_type) || normalizeText(existing?.route?.rock_type) || '',
    indoor_color: normalizeText(routeRaw.indoor_color) || normalizeText(existing?.route?.indoor_color) || '',
    author_name: normalizeText(routeRaw.author_name) || normalizeText(existing?.route?.author_name) || '',
    uploaded_by_name: normalizeText(routeRaw.uploaded_by_name) || normalizeText(existing?.route?.uploaded_by_name) || '',
    route_date: normalizeNullableDate(routeRaw.route_date, existing?.route?.route_date || now.slice(0, 10)),
    route_status: normalizeText(routeRaw.route_status) || normalizeText(existing?.route?.route_status) || '',
    favorite: Boolean(routeRaw.favorite ?? existing?.route?.favorite ?? false),
    last_ascent_date: normalizeNullableDate(routeRaw.last_ascent_date, existing?.route?.last_ascent_date),
    ascent_count: normalizeNonNegativeInteger(routeRaw.ascent_count, existing?.route?.ascent_count),
    created_at: normalizeText(routeRaw.created_at) || existing?.route?.created_at || now,
    updated_at: now,
    synced: true,
  };

  return {
    id: entryId,
    source: normalizeText(input.source) || normalizeText(existing?.source) || 'Open Climb DB',
    source_url:
      normalizeText(input.source_url) ||
      normalizeText(existing?.source_url) ||
      `https://local.open-climb-db/catalog/${entryId}`,
    area,
    crag,
    sector,
    route,
  };
}

function ensureRecordObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CatalogValidationError(`${label} must be an object.`);
  }
  return value;
}

function normalizeOptionalRecord(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new CatalogValidationError('Optional catalog records must be objects or null.');
  }
  return value;
}

function hasMeaningfulRecord(record) {
  return Boolean(
    normalizeText(record.name) ||
      normalizeId(record.id) ||
      normalizeNullableNumber(record.latitude) !== null ||
      normalizeNullableNumber(record.longitude) !== null
  );
}

function requireNonEmptyText(value, label) {
  const normalized = normalizeText(value);
  if (!normalized) {
    throw new CatalogValidationError(`${label} must be a non-empty string.`);
  }
  return normalized;
}

function normalizeText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeNullableText(value, fallback = null) {
  const normalized = normalizeText(value);
  if (normalized) {
    return normalized;
  }
  if (fallback === null || fallback === undefined || fallback === '') {
    return null;
  }
  return String(fallback);
}

function normalizeId(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function normalizeOwnerUserId(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;
}

function normalizeNullableNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback ?? null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new CatalogValidationError(`Value "${value}" must be a valid number.`);
  }

  return parsed;
}

function normalizeNullableInteger(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback ?? null;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new CatalogValidationError(`Value "${value}" must be a valid integer.`);
  }

  return parsed;
}

function normalizeNullableDate(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback || null;
  }

  const normalized = String(value).trim();
  if (!normalized) {
    return fallback || null;
  }

  return normalized;
}

function normalizeNonNegativeInteger(value, fallback = 0) {
  const normalized = normalizeNullableInteger(value, fallback);
  if (normalized === null) {
    return 0;
  }
  if (normalized < 0) {
    throw new CatalogValidationError('Value must not be negative.');
  }
  return normalized;
}

function toSlug(value) {
  const normalized = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized || 'item';
}

function uniqueIds(values) {
  return Array.from(
    new Set(values.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim()))
  );
}

function toIsoString(value) {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function toDateText(value) {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  return String(value);
}

function toNullableNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

function toNullableInteger(value) {
  return value === null || value === undefined ? null : Number(value);
}

function toNonNegativeInteger(value) {
  return value === null || value === undefined ? 0 : Math.max(Number(value), 0);
}

module.exports = {
  CatalogValidationError,
  buildCatalogDuplicateMatch,
  buildCatalogSelectQuery,
  cleanupCatalogOrphans,
  findCatalogDuplicateCandidate,
  findConflictingCatalogRoute,
  getCatalogRouteOwnerUserId,
  mapCatalogRow,
  normalizeCatalogEntry,
  upsertCatalogEntry,
};
