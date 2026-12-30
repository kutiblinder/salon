import type { PoolClient } from 'pg';
import { ACTION_LABELS, AUDIT_PAGE_SIZE, OBJECT_TYPE_LABELS, type AuditLogItem } from './audit-types';
import type { AdminContext } from './core';
import { WEEKDAYS } from '../panel/schedule-types';

export type { AuditLogItem } from './audit-types';
export { ACTION_LABELS, AUDIT_PAGE_SIZE, OBJECT_TYPE_LABELS } from './audit-types';

const SECRET_KEYS = new Set([
  'password',
  'password_hash',
  'token',
  'manage_token_hash',
  'access_token',
  'refresh_token',
]);

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function objectTypeLabel(objectType: string): string {
  return OBJECT_TYPE_LABELS[objectType] ?? objectType;
}

export function formatAuditAt(date: Date, timeZone = 'Europe/Belgrade'): string {
  return new Intl.DateTimeFormat('sr-Latn-RS', {
    timeZone,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function actorLabel(name: string | null, email: string | null): string {
  if (name && email) return `${name} · ${email}`;
  return name || email || 'Sistem';
}

export function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, nested]) => [
        key,
        SECRET_KEYS.has(key) ? '[sakriveno]' : redactAuditValue(nested),
      ]),
    );
  }
  return value;
}

export function formatAuditValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return JSON.stringify(redactAuditValue(value), null, 2);
}

/** "12:0" / "12:2026-11-02": uz ime radnika ide i dan na koji se izmena odnosi. */
function withDay(name: string, objectType: string, objectId: string | null): string {
  const day = objectId?.split(':')[1];
  if (!day) return name;
  if (objectType === 'weekly_schedule') {
    const weekday = WEEKDAYS.find((d) => String(d.value) === day);
    return weekday ? `${name}, ${weekday.label.toLowerCase()}` : name;
  }
  if (objectType !== 'schedule_exception') return name;
  const [y, m, d] = day.split('-').map(Number);
  return `${name}, ${d}.${m}.${y}.`;
}

export async function listAuditLogs(
  client: PoolClient,
  ctx: AdminContext,
  limit = AUDIT_PAGE_SIZE,
): Promise<AuditLogItem[]> {
  const res = await client.query<{
    id: string;
    created_at: Date;
    action: string;
    object_type: string;
    object_id: string | null;
    old_value: unknown;
    new_value: unknown;
    actor_name: string | null;
    actor_email: string | null;
    object_name: string | null;
  }>(
    `SELECT a.id, a.created_at, a.action, a.object_type, a.object_id, a.old_value, a.new_value,
            u.full_name AS actor_name, u.email::text AS actor_email,
            coalesce(
              CASE a.object_type
                WHEN 'service' THEN (SELECT name FROM services WHERE id = k.id AND organization_id = a.organization_id)
                WHEN 'location' THEN (SELECT name FROM locations WHERE id = k.id AND organization_id = a.organization_id)
                WHEN 'location_hour_period' THEN (SELECT name FROM locations WHERE id = k.location_id AND organization_id = a.organization_id)
                WHEN 'shift_template' THEN (SELECT t.name FROM shift_templates t JOIN locations l ON l.id = t.location_id
                                             WHERE t.id = k.id AND l.organization_id = a.organization_id)
                WHEN 'appointment' THEN (SELECT p.service_name_snapshot || ', ' ||
                                                to_char(p.starts_at AT TIME ZONE l.timezone, 'FMDD.FMMM.YYYY. HH24:MI')
                                           FROM appointments p JOIN locations l ON l.id = p.location_id
                                          WHERE p.id = k.id AND p.organization_id = a.organization_id)
                WHEN 'user' THEN (SELECT full_name FROM users WHERE id = k.id AND organization_id = a.organization_id)
                WHEN 'organization' THEN (SELECT name FROM organizations WHERE id = k.id)
                WHEN 'staff' THEN k.staff_name
                WHEN 'time_off' THEN k.staff_name
                WHEN 'weekly_schedule' THEN k.staff_name
                WHEN 'schedule_exception' THEN k.staff_name
              END,
              a.new_value->>'name', a.old_value->>'name', a.new_value->>'altText', a.new_value->>'body', a.old_value->>'body',
              CASE WHEN a.object_type = 'organization_domain' THEN a.object_id END
            ) AS object_name
       FROM audit_log a
       -- object_id je tekst: "12", ali i "12:2026-11-02" (radnik i dan); odsustvo i radno vreme nose ID u vrednosti
       CROSS JOIN LATERAL (
         SELECT x.id, x.location_id,
                (SELECT display_name FROM staff WHERE id = x.staff_id AND organization_id = a.organization_id) AS staff_name
           FROM (SELECT substring(a.object_id FROM '^\\d{1,18}(?=:|$)')::bigint AS id,
                        substring(coalesce(a.new_value, a.old_value)->>'locationId' FROM '^\\d{1,18}$')::bigint AS location_id,
                        CASE WHEN a.object_type = 'time_off'
                             THEN substring(coalesce(a.new_value, a.old_value)->>'staffId' FROM '^\\d{1,18}$')
                             ELSE substring(a.object_id FROM '^\\d{1,18}(?=:|$)') END::bigint AS staff_id) x
       ) k
       LEFT JOIN users u ON u.id = a.user_id
      WHERE a.organization_id = $1
      ORDER BY a.id DESC
      LIMIT $2`,
    [ctx.organizationId, limit],
  );
  return res.rows.map((row) => ({
    id: row.id,
    at: row.created_at,
    action: row.action,
    objectType: row.object_type,
    objectId: row.object_id,
    objectName: row.object_name && withDay(row.object_name, row.object_type, row.object_id),
    oldValue: row.old_value,
    newValue: row.new_value,
    actorName: row.actor_name,
    actorEmail: row.actor_email,
  }));
}
