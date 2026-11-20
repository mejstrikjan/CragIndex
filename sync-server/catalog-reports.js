const { query } = require('./db');
const { createId } = require('./auth-crypto');
const {
  notifyModeratorsAboutReport,
  notifyReportResolved,
} = require('./notification-events');

const ALLOWED_REASON_CODES = new Set(['incorrect', 'unsafe', 'duplicate', 'closed', 'other']);
const ALLOWED_STATUS_CODES = new Set(['open', 'reviewing', 'resolved', 'rejected']);

function normalizeReasonCode(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!ALLOWED_REASON_CODES.has(normalized)) {
    throw new CatalogRouteReportError('Neplatný důvod nahlášení.', 400);
  }
  return normalized;
}

function normalizeOptionalComment(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (normalized.length > 2000) {
    throw new CatalogRouteReportError('Detail nahlášení je příliš dlouhý.', 400);
  }
  return normalized || null;
}

async function createCatalogRouteReport({ catalogRouteId, reporterUserId, reasonCode, comment = null }) {
  const normalizedRouteId =
    typeof catalogRouteId === 'string' && catalogRouteId.trim() ? catalogRouteId.trim() : null;
  const normalizedReporterId =
    typeof reporterUserId === 'string' && reporterUserId.trim() ? reporterUserId.trim().toLowerCase() : null;
  if (!normalizedRouteId || !normalizedReporterId) {
    throw new CatalogRouteReportError('Nahlášení vyžaduje platný catalogRouteId a reporterUserId.', 400);
  }

  const normalizedReasonCode = normalizeReasonCode(reasonCode);
  const normalizedComment = normalizeOptionalComment(comment);

  const routeResult = await query(
    `
      SELECT id, name
      FROM catalog_routes
      WHERE id = $1
      LIMIT 1
    `,
    [normalizedRouteId]
  );
  if (routeResult.rowCount === 0) {
    throw new CatalogRouteReportError(`Katalogová cesta "${normalizedRouteId}" nebyla nalezena.`, 404);
  }
  const reportedRouteName = routeResult.rows[0]?.name || normalizedRouteId;

  const id = createId('catalog-report');
  const result = await query(
    `
      INSERT INTO catalog_route_reports (
        id,
        catalog_route_id,
        reporter_user_id,
        reason_code,
        comment,
        status,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, 'open', NOW(), NOW())
      RETURNING *
    `,
    [id, normalizedRouteId, normalizedReporterId, normalizedReasonCode, normalizedComment]
  );

  await insertCatalogRouteReportHistoryEntry({
    id: createId('catalog-report-history'),
    reportId: id,
    action: 'created',
    fromStatus: null,
    toStatus: 'open',
    note: normalizedComment,
    actorUserId: normalizedReporterId,
    createdAt: result.rows[0]?.created_at || null,
  });

  // O12: moderátoři se o reportu dozví sami, nemusí kontrolovat frontu.
  // Selhání notifikace nesmí shodit uložené nahlášení.
  try {
    await notifyModeratorsAboutReport({
      reportId: id,
      catalogRouteId: normalizedRouteId,
      routeName: reportedRouteName,
      reasonCode: normalizedReasonCode,
    });
  } catch (error) {
    console.error('[catalog-reports] failed to notify moderators:', error.message);
  }

  return mapCatalogRouteReportRow(result.rows[0]);
}

async function listCatalogRouteReports({ status = 'open', queryText = '' } = {}) {
  const params = [];
  const clauses = [];

  if (status && status !== 'all') {
    params.push(status);
    clauses.push(`report.status = $${params.length}`);
  }

  if (typeof queryText === 'string' && queryText.trim()) {
    params.push(`%${queryText.trim()}%`);
    const queryParam = `$${params.length}`;
    clauses.push(`(
      report.id ILIKE ${queryParam}
      OR report.reason_code ILIKE ${queryParam}
      OR COALESCE(report.comment, '') ILIKE ${queryParam}
      OR COALESCE(route.name, '') ILIKE ${queryParam}
      OR COALESCE(area.name, '') ILIKE ${queryParam}
      OR COALESCE(crag.name, '') ILIKE ${queryParam}
      OR COALESCE(sector.name, '') ILIKE ${queryParam}
      OR COALESCE(reporter.username, '') ILIKE ${queryParam}
      OR COALESCE(reporter.email, '') ILIKE ${queryParam}
    )`);
  }

  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(
    `
      SELECT
        report.*,
        route.name AS route_name,
        route.grade AS route_grade,
        route.type AS route_type,
        area.name AS area_name,
        crag.name AS crag_name,
        sector.name AS sector_name,
        reporter.username AS reporter_username,
        reporter.email AS reporter_email,
        resolver.name AS resolved_by_admin_name
      FROM catalog_route_reports report
      INNER JOIN catalog_routes route ON route.id = report.catalog_route_id
      INNER JOIN catalog_areas area ON area.id = route.area_id
      LEFT JOIN catalog_crags crag ON crag.id = route.crag_id
      LEFT JOIN catalog_sectors sector ON sector.id = route.sector_id
      INNER JOIN app_users reporter ON reporter.user_id = report.reporter_user_id
      LEFT JOIN admin_users resolver ON resolver.id = report.resolved_by_admin_id
      ${whereClause}
      ORDER BY
        CASE report.status
          WHEN 'open' THEN 0
          WHEN 'reviewing' THEN 1
          WHEN 'resolved' THEN 2
          ELSE 3
        END ASC,
        report.created_at DESC,
        report.id DESC
    `,
    params
  );

  return result.rows.map(mapCatalogRouteReportRow);
}

async function updateCatalogRouteReportStatus({
  reportId,
  status,
  resolutionNote = null,
  actorAdminId = null,
}) {
  const normalizedReportId = typeof reportId === 'string' && reportId.trim() ? reportId.trim() : null;
  const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
  if (!normalizedReportId) {
    throw new CatalogRouteReportError('Chybí ID reportu.', 400);
  }
  if (!ALLOWED_STATUS_CODES.has(normalizedStatus)) {
    throw new CatalogRouteReportError('Neplatný stav reportu.', 400);
  }

  const normalizedResolutionNote = normalizeOptionalComment(resolutionNote);
  const existingResult = await query(
    `
      SELECT id, status
      FROM catalog_route_reports
      WHERE id = $1
      LIMIT 1
    `,
    [normalizedReportId]
  );
  if (existingResult.rowCount === 0) {
    throw new CatalogRouteReportError(`Report "${normalizedReportId}" nebyl nalezen.`, 404);
  }
  const previousStatus = existingResult.rows[0].status || 'open';
  const result = await query(
    `
      UPDATE catalog_route_reports
      SET
        status = $2,
        updated_at = NOW(),
        resolved_at = CASE WHEN $2 IN ('resolved', 'rejected') THEN NOW() ELSE NULL END,
        resolved_by_admin_id = CASE WHEN $2 IN ('resolved', 'rejected') THEN $3 ELSE NULL END,
        resolution_note = CASE WHEN $2 IN ('resolved', 'rejected') THEN $4 ELSE NULL END
      WHERE id = $1
      RETURNING *
    `,
    [normalizedReportId, normalizedStatus, actorAdminId, normalizedResolutionNote]
  );

  if (previousStatus !== normalizedStatus) {
    await insertCatalogRouteReportHistoryEntry({
      id: createId('catalog-report-history'),
      reportId: normalizedReportId,
      action: 'status_changed',
      fromStatus: previousStatus,
      toStatus: normalizedStatus,
      note: normalizedResolutionNote,
      actorAdminId,
      createdAt: result.rows[0]?.updated_at || null,
    });

    // Notify reporter when report is resolved or rejected
    if (normalizedStatus === 'resolved' || normalizedStatus === 'rejected') {
      const reportRow = result.rows[0];
      try {
        const routeResult = await query(
          `SELECT r.id, r.name FROM catalog_routes r WHERE r.id = $1 LIMIT 1`,
          [reportRow.catalog_route_id]
        );
        const routeName = routeResult.rows[0]?.name || 'Neznámá cesta';
        await notifyReportResolved({
          userId: reportRow.reporter_user_id,
          reportId: normalizedReportId,
          catalogRouteId: reportRow.catalog_route_id,
          routeName,
          status: normalizedStatus,
          resolutionNote: normalizedResolutionNote,
        });
      } catch (notificationError) {
        console.error('[catalog-reports] failed to send notification:', notificationError.message);
      }
    }
  }

  const list = await listCatalogRouteReports({ status: 'all' });
  return list.find((item) => item.id === normalizedReportId) || mapCatalogRouteReportRow(result.rows[0]);
}

async function listCatalogRouteReportHistory(reportId) {
  const normalizedReportId = typeof reportId === 'string' && reportId.trim() ? reportId.trim() : null;
  if (!normalizedReportId) {
    throw new CatalogRouteReportError('Chybí ID reportu.', 400);
  }

  const result = await query(
    `
      SELECT
        history.*,
        admin_actor.name AS actor_admin_name,
        user_actor.username AS actor_username,
        user_actor.email AS actor_email
      FROM catalog_route_report_history history
      LEFT JOIN admin_users admin_actor ON admin_actor.id = history.actor_admin_id
      LEFT JOIN app_users user_actor ON user_actor.user_id = history.actor_user_id
      WHERE history.report_id = $1
      ORDER BY history.created_at DESC, history.id DESC
    `,
    [normalizedReportId]
  );

  return result.rows.map(mapCatalogRouteReportHistoryRow);
}

async function insertCatalogRouteReportHistoryEntry({
  id,
  reportId,
  action,
  fromStatus = null,
  toStatus,
  note = null,
  actorAdminId = null,
  actorUserId = null,
  createdAt = null,
}) {
  await query(
    `
      INSERT INTO catalog_route_report_history (
        id,
        report_id,
        action,
        from_status,
        to_status,
        note,
        actor_admin_id,
        actor_user_id,
        created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        COALESCE($9::timestamptz, NOW())
      )
    `,
    [id, reportId, action, fromStatus, toStatus, note, actorAdminId, actorUserId, createdAt]
  );
}

function mapCatalogRouteReportRow(row) {
  const locationParts = [row.area_name, row.crag_name, row.sector_name].filter(
    (value) => typeof value === 'string' && value.trim()
  );
  return {
    id: row.id,
    catalogRouteId: row.catalog_route_id,
    reporterUserId: row.reporter_user_id,
    reporterUsername: row.reporter_username || row.reporter_user_id,
    reporterEmail: row.reporter_email || '',
    routeName: row.route_name || '',
    routeGrade: row.route_grade || '',
    routeType: row.route_type || '',
    locationLabel: locationParts.length > 0 ? locationParts.join(' > ') : 'Bez bližší lokace',
    reasonCode: row.reason_code,
    comment: row.comment || null,
    status: row.status || 'open',
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    resolvedAt: toIsoString(row.resolved_at),
    resolvedByAdminId: row.resolved_by_admin_id || null,
    resolvedByAdminName: row.resolved_by_admin_name || null,
    resolutionNote: row.resolution_note || null,
  };
}

function mapCatalogRouteReportHistoryRow(row) {
  return {
    id: row.id,
    reportId: row.report_id,
    action: row.action,
    fromStatus: row.from_status || null,
    toStatus: row.to_status || 'open',
    note: row.note || null,
    actorAdminId: row.actor_admin_id || null,
    actorAdminName: row.actor_admin_name || null,
    actorUserId: row.actor_user_id || null,
    actorUsername: row.actor_username || null,
    actorEmail: row.actor_email || null,
    createdAt: toIsoString(row.created_at),
  };
}

function toIsoString(value) {
  if (!value) {
    return null;
  }
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

class CatalogRouteReportError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'CatalogRouteReportError';
    this.statusCode = statusCode;
  }
}

module.exports = {
  CatalogRouteReportError,
  createCatalogRouteReport,
  listCatalogRouteReportHistory,
  listCatalogRouteReports,
  updateCatalogRouteReportStatus,
};
