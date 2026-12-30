import type { PoolClient } from 'pg';
import type { StaffAccess } from '../panel/staff';
import type { AdminContext } from './core';

export async function loadStaffLocations(
  client: PoolClient,
  ctx: AdminContext,
): Promise<{ id: string; name: string; timezone: string }[]> {
  ctx.require('staff.manage');
  const res = await client.query<{ id: string; name: string; timezone: string }>(
    `SELECT id, name, timezone FROM locations
      WHERE organization_id = $1 AND is_active ORDER BY sort_order, name`,
    [ctx.organizationId],
  );
  return res.rows;
}

export function staffAccess(
  ctx: AdminContext,
  locations: { id: string; name: string; timezone: string }[],
): StaffAccess {
  return {
    organizationId: ctx.organizationId,
    actor: ctx.actor,
    locations,
    require(permission) {
      ctx.require(permission);
    },
    locationsFor() {
      return locations;
    },
  };
}
