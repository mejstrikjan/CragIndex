function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

async function recordCatalogRouteVersion(
  client,
  {
    routeId,
    snapshot,
    previousSnapshot = null,
    action = null,
    actorAdminId = null,
    actorUserId = null,
    sourceKind = null,
    sourceSubmissionId = null,
    sourceReviewId = null,
    sourceReason = null,
    createdAt = null,
  } = {}
) {
  const normalizedRouteId = normalizeNullableText(routeId) || normalizeNullableText(snapshot?.id);
  if (!normalizedRouteId || !snapshot) {
    return null;
  }

  const versionNumberResult = await client.query(
    `
      SELECT COALESCE(MAX(version_number), 0)::INTEGER + 1 AS next_version_number
      FROM catalog_route_versions
      WHERE catalog_route_id = $1
    `,
    [normalizedRouteId]
  );
  const versionNumber = Number(versionNumberResult.rows[0]?.next_version_number || 1);
  const normalizedSnapshot = cloneValue(snapshot);
  const diff = buildCatalogRouteVersionDiff(previousSnapshot, normalizedSnapshot);
  const resolvedAction = resolveCatalogVersionAction(previousSnapshot, normalizedSnapshot, action);

  await client.query(
    `
      INSERT INTO catalog_route_versions (
        id,
        catalog_route_id,
        version_number,
        action,
        snapshot_json,
        diff_json,
        actor_admin_id,
        actor_user_id,
        source_kind,
        source_submission_id,
        source_review_id,
        source_reason,
        created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    `,
    [
      createEntityId('catalog-version'),
      normalizedRouteId,
      versionNumber,
      resolvedAction,
      JSON.stringify(normalizedSnapshot),
      JSON.stringify(diff),
      normalizeNullableText(actorAdminId),
      normalizeNullableText(actorUserId),
      normalizeNullableText(sourceKind),
      normalizeNullableText(sourceSubmissionId),
      normalizeNullableText(sourceReviewId),
      normalizeNullableText(sourceReason),
      createdAt || normalizedSnapshot.route?.updated_at || new Date().toISOString(),
    ]
  );

  return {
    catalogRouteId: normalizedRouteId,
    versionNumber,
    action: resolvedAction,
    snapshot: normalizedSnapshot,
    diff,
  };
}

async function listCatalogRouteVersions(executor, routeId, { limit = 20 } = {}) {
  const normalizedRouteId = normalizeNullableText(routeId);
  if (!normalizedRouteId) {
    return [];
  }

  const result = await executor.query(
    `
      SELECT *
      FROM catalog_route_versions
      WHERE catalog_route_id = $1
      ORDER BY version_number DESC, created_at DESC
      LIMIT $2
    `,
    [normalizedRouteId, Math.max(Number(limit) || 20, 1)]
  );

  return result.rows;
}

function buildCatalogRouteVersionDiff(previousSnapshot, nextSnapshot) {
  return [
    buildDiffEntry('route_name', 'Nazev cesty', previousSnapshot?.route?.name, nextSnapshot?.route?.name),
    buildDiffEntry('route_grade', 'Obtiznost', previousSnapshot?.route?.grade, nextSnapshot?.route?.grade),
    buildDiffEntry('route_type', 'Typ cesty', previousSnapshot?.route?.type, nextSnapshot?.route?.type),
    buildDiffEntry(
      'route_status',
      'Stav cesty',
      formatRouteStatusLabel(previousSnapshot?.route?.route_status),
      formatRouteStatusLabel(nextSnapshot?.route?.route_status)
    ),
    buildDiffEntry('location', 'Lokace', buildLocationLabel(previousSnapshot), buildLocationLabel(nextSnapshot)),
    buildDiffEntry('description', 'Popis', previousSnapshot?.route?.description, nextSnapshot?.route?.description),
    buildDiffEntry('author_name', 'Autor cesty', previousSnapshot?.route?.author_name, nextSnapshot?.route?.author_name),
    buildDiffEntry(
      'uploaded_by',
      'Nahral do aplikace',
      previousSnapshot?.route?.uploaded_by_name,
      nextSnapshot?.route?.uploaded_by_name
    ),
    buildDiffEntry(
      'coordinates',
      'GPS souradnice',
      buildCoordinateLabel(previousSnapshot?.route),
      buildCoordinateLabel(nextSnapshot?.route)
    ),
  ].filter((entry) => entry.changed);
}

function resolveCatalogVersionAction(previousSnapshot, nextSnapshot, explicitAction = null) {
  const normalizedExplicitAction = normalizeNullableText(explicitAction);
  if (normalizedExplicitAction) {
    return normalizedExplicitAction;
  }

  if (!previousSnapshot) {
    return nextSnapshot?.route?.route_status === 'retired' ? 'retired' : 'created';
  }

  const previousStatus = normalizeNullableText(previousSnapshot?.route?.route_status) || '';
  const nextStatus = normalizeNullableText(nextSnapshot?.route?.route_status) || '';
  if (previousStatus !== 'retired' && nextStatus === 'retired') {
    return 'retired';
  }
  if (previousStatus === 'retired' && nextStatus !== 'retired') {
    return 'reactivated';
  }
  return 'updated';
}

function buildDiffEntry(fieldCode, label, previousValue, nextValue) {
  const normalizedPrevious = normalizeComparableValue(previousValue);
  const normalizedNext = normalizeComparableValue(nextValue);
  return {
    fieldCode,
    label,
    previousValue: normalizedPrevious,
    nextValue: normalizedNext,
    changed: normalizedPrevious !== normalizedNext,
  };
}

function buildLocationLabel(bundleLike) {
  const parts = [bundleLike?.area?.name, bundleLike?.crag?.name, bundleLike?.sector?.name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  return parts.length > 0 ? parts.join(' > ') : null;
}

function buildCoordinateLabel(routeLike) {
  if (
    !routeLike ||
    routeLike.latitude === null ||
    routeLike.latitude === undefined ||
    routeLike.longitude === null ||
    routeLike.longitude === undefined
  ) {
    return null;
  }

  return `${Number(routeLike.latitude).toFixed(5)}, ${Number(routeLike.longitude).toFixed(5)}`;
}

function formatRouteStatusLabel(value) {
  if (value === 'wishlist') {
    return 'Wishlist';
  }
  if (value === 'project') {
    return 'Projekt';
  }
  if (value === 'sent') {
    return 'Vylezeno';
  }
  if (value === 'retired') {
    return 'Retired';
  }
  return normalizeNullableText(value);
}

function normalizeComparableValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value).trim();
  return text || null;
}

function normalizeNullableText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function createEntityId(prefix) {
  return `${prefix}-xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const resolved = character === 'x' ? random : (random & 0x3) | 0x8;
    return resolved.toString(16);
  });
}

module.exports = {
  buildCatalogRouteVersionDiff,
  listCatalogRouteVersions,
  recordCatalogRouteVersion,
};
