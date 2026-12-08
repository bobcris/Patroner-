/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SystemOpsSnapshotPayload } from '../../../server/admin/ops-router';

export type SystemOpsSnapshot = SystemOpsSnapshotPayload;

export async function fetchSystemOpsSnapshot(signal?: AbortSignal): Promise<SystemOpsSnapshot> {
  const res = await fetch('/api/v1/admin/system-ops', {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload || payload.ok !== true) {
    const message =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Failed to load runtime system operations (${res.status})`;
    throw new Error(message);
  }
  return payload as SystemOpsSnapshot;
}
