/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CANONICAL_ROLES,
  PERMISSION_CODES,
  type BreakGlassGrantRecord,
  type CanonicalRole,
  type PermissionCode,
  type UserAccountRecord
} from './types';

export type PermissionPolicyOutcome = 'allow' | 'bg-only' | 'self-only' | 'deny';

/**
 * Authoritative PF-08 RBAC Permission Matrix (27 permission codes across 7 canonical roles).
 * Default is strictly fail-closed (`deny`).
 *
 * Role-policy notes:
 * - `platform_admin` has NO ambient access to tenant datasets (`bg-only` requires an active,
 *   ticketed, time-bounded break-glass grant <= 4 hours).
 * - `platform_admin` MAY manage platform accounts and bootstrap initial org roles (`org:members:manage`,
 *   `org:roles:assign` in single-deployment PF-01; multi-tenant scoping enforced in PF-02).
 * - `reviewer_a` / `reviewer_b` have strict slot isolation and are denied export, AI suggestions,
 *   and E3 pattern downloads during open review.
 * - `adjudicator` is denied annotation authoring and subject to strict 3-person SoD (`OD-04`).
 * - `read_only_auditor` is strictly read-only across all mutations.
 */
export const RBAC_PERMISSION_MATRIX: Readonly<
  Record<PermissionCode, Readonly<Record<CanonicalRole, PermissionPolicyOutcome>>>
> = Object.freeze({
  'platform:orgs:manage': {
    platform_admin: 'allow',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'platform:break_glass:request': {
    platform_admin: 'allow',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'org:members:manage': {
    platform_admin: 'allow',
    org_admin: 'allow',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'org:roles:assign': {
    platform_admin: 'allow',
    org_admin: 'allow',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'org:sessions:revoke': {
    platform_admin: 'allow',
    org_admin: 'allow',
    dataset_admin: 'deny',
    reviewer_a: 'self-only',
    reviewer_b: 'self-only',
    adjudicator: 'self-only',
    read_only_auditor: 'self-only'
  },
  'dataset:read': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'allow',
    reviewer_b: 'allow',
    adjudicator: 'allow',
    read_only_auditor: 'allow'
  },
  'dataset:collections:write': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'garment:write': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'garment:delete_empty': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'evidence:e1:upload': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'evidence:media:read': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'allow',
    reviewer_b: 'allow',
    adjudicator: 'allow',
    read_only_auditor: 'allow'
  },
  'pattern:e3:write': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'pattern:e3:read': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'allow',
    read_only_auditor: 'allow'
  },
  'review:assign': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'annotation:slot_a:write': {
    platform_admin: 'deny',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'allow',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'annotation:slot_b:write': {
    platform_admin: 'deny',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'allow',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'adjudication:resolve': {
    platform_admin: 'deny',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'allow',
    read_only_auditor: 'deny'
  },
  'graph:layout:write_own': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'allow',
    reviewer_b: 'allow',
    adjudicator: 'allow',
    read_only_auditor: 'deny'
  },
  'graph:layout:write_shared': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'graph:edges:write': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'benchmark:partitions:write': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'benchmark:snapshots:create': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'integrity:verify': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'allow'
  },
  'dataset:export': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'allow'
  },
  'ai_suggestion:generate': {
    platform_admin: 'bg-only',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  },
  'audit:org:read': {
    platform_admin: 'allow',
    org_admin: 'allow',
    dataset_admin: 'allow',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'allow'
  },
  'audit:platform:read': {
    platform_admin: 'allow',
    org_admin: 'deny',
    dataset_admin: 'deny',
    reviewer_a: 'deny',
    reviewer_b: 'deny',
    adjudicator: 'deny',
    read_only_auditor: 'deny'
  }
});

export function isValidCanonicalRole(value: unknown): value is CanonicalRole {
  return typeof value === 'string' && (CANONICAL_ROLES as readonly string[]).includes(value);
}

export function isBreakGlassGrantActive(
  grant: BreakGlassGrantRecord | null | undefined,
  nowMs = Date.now(),
  targetOrganizationId?: string | null
): boolean {
  if (!grant) return false;
  if (grant.revokedAt !== null) return false;
  if (targetOrganizationId && grant.organizationId !== targetOrganizationId) {
    return false;
  }
  return Date.parse(grant.expiresAt) > nowMs;
}

export interface PermissionEvaluationOptions {
  readonly roles: readonly CanonicalRole[];
  readonly permission: PermissionCode;
  readonly activeBreakGlass?: BreakGlassGrantRecord | null;
  readonly targetOrganizationId?: string | null;
  readonly actorUserId?: string;
  readonly targetUserId?: string;
  readonly nowMs?: number;
}

export interface PermissionEvaluationResult {
  readonly allowed: boolean;
  readonly viaBreakGlass: boolean;
  readonly reason: string;
}

/**
 * Deterministic fail-closed RBAC evaluator matching PF-08.
 */
export function evaluatePermission(
  options: PermissionEvaluationOptions
): PermissionEvaluationResult {
  const row = RBAC_PERMISSION_MATRIX[options.permission];
  if (!row || options.roles.length === 0) {
    return {
      allowed: false,
      viaBreakGlass: false,
      reason: 'Denied by default: no matching permission grant.'
    };
  }

  let sawBgOnly = false;
  let sawSelfOnly = false;

  for (const role of options.roles) {
    const rule = row[role];
    if (rule === 'allow') {
      return {
        allowed: true,
        viaBreakGlass: false,
        reason: `Allowed by role "${role}".`
      };
    }
    if (rule === 'bg-only') {
      sawBgOnly = true;
    }
    if (rule === 'self-only') {
      sawSelfOnly = true;
    }
  }

  if (sawBgOnly) {
    if (
      isBreakGlassGrantActive(
        options.activeBreakGlass,
        options.nowMs,
        options.targetOrganizationId
      )
    ) {
      return {
        allowed: true,
        viaBreakGlass: true,
        reason: `Allowed via active audited break-glass grant "${options.activeBreakGlass!.ticketRef}" for organization ${options.activeBreakGlass!.organizationId}.`
      };
    }
    return {
      allowed: false,
      viaBreakGlass: false,
      reason:
        'Platform Administrators have no ambient access to tenant datasets without an active audited break-glass grant scoped to the target organization.'
    };
  }

  if (sawSelfOnly) {
    if (
      options.actorUserId &&
      options.targetUserId &&
      options.actorUserId === options.targetUserId
    ) {
      return {
        allowed: true,
        viaBreakGlass: false,
        reason: 'Allowed for own user account (self-only scope).'
      };
    }
    return {
      allowed: false,
      viaBreakGlass: false,
      reason: 'Denied: operation restricted to own account only.'
    };
  }

  return {
    allowed: false,
    viaBreakGlass: false,
    reason: `Denied: roles [${options.roles.join(', ')}] do not grant "${options.permission}".`
  };
}

export function computeEffectivePermissions(
  roles: readonly CanonicalRole[],
  activeBreakGlass?: BreakGlassGrantRecord | null,
  nowMs = Date.now(),
  targetOrganizationId?: string | null
): readonly PermissionCode[] {
  const granted: PermissionCode[] = [];
  for (const permission of PERMISSION_CODES) {
    const result = evaluatePermission({
      roles,
      permission,
      activeBreakGlass,
      targetOrganizationId,
      nowMs
    });
    if (result.allowed) {
      granted.push(permission);
    }
  }
  return granted;
}

export interface RoleAssignmentValidationResult {
  readonly ok: boolean;
  readonly errorCode?: string;
  readonly message?: string;
}

/**
 * Enforces PF-02 §6.1 Role Assignment Authority & Anti-Self-Escalation:
 * - Only `platform_admin` may grant or revoke `platform_admin`.
 * - `org_admin` may assign org/dataset/reviewer/adjudicator/auditor roles only.
 * - No user may self-escalate their own roles.
 * - Cannot remove the last active `platform_admin` or last active `org_admin`.
 */
export function validateRoleAssignmentChange(params: {
  readonly actorUserId: string;
  readonly actorRoles: readonly CanonicalRole[];
  readonly targetUser: UserAccountRecord | null; // null on createUser
  readonly desiredRoles: readonly CanonicalRole[];
  readonly allUsers: readonly UserAccountRecord[];
}): RoleAssignmentValidationResult {
  const { actorUserId, actorRoles, targetUser, desiredRoles, allUsers } = params;

  if (desiredRoles.length === 0) {
    return {
      ok: false,
      errorCode: 'INVALID_ROLES',
      message: 'Every account must hold at least one canonical role.'
    };
  }

  const isPlatformAdmin = actorRoles.includes('platform_admin');
  const isOrgAdmin = actorRoles.includes('org_admin');

  if (!isPlatformAdmin && !isOrgAdmin) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN',
      message: 'Insufficient authority to assign or modify roles.'
    };
  }

  // Anti-self-escalation: cannot expand own role set
  if (targetUser && targetUser.id === actorUserId) {
    const addedRoles = desiredRoles.filter(r => !targetUser.roles.includes(r));
    if (addedRoles.length > 0) {
      return {
        ok: false,
        errorCode: 'SELF_ESCALATION_BLOCKED',
        message: 'Self-service privilege escalation is prohibited.'
      };
    }
  }

  // org_admin cannot grant or revoke platform_admin or modify a platform_admin user
  if (!isPlatformAdmin) {
    if (desiredRoles.includes('platform_admin')) {
      return {
        ok: false,
        errorCode: 'FORBIDDEN_ROLE_GRANT',
        message: 'Only a Platform Administrator may assign the platform_admin role.'
      };
    }
    if (targetUser?.roles.includes('platform_admin')) {
      return {
        ok: false,
        errorCode: 'FORBIDDEN_ROLE_GRANT',
        message: 'Organization Administrators cannot modify Platform Administrator accounts.'
      };
    }
  }

  // Last-admin lockout prevention on updates
  if (targetUser && targetUser.status === 'active') {
    const activePlatformAdmins = allUsers.filter(
      u => u.status === 'active' && u.roles.includes('platform_admin')
    );
    if (
      targetUser.roles.includes('platform_admin') &&
      !desiredRoles.includes('platform_admin') &&
      activePlatformAdmins.length <= 1
    ) {
      return {
        ok: false,
        errorCode: 'LAST_ADMIN_PROTECTED',
        message: 'Cannot remove platform_admin from the sole active Platform Administrator.'
      };
    }

    const activeOrgAdmins = allUsers.filter(
      u => u.status === 'active' && u.roles.includes('org_admin')
    );
    if (
      targetUser.roles.includes('org_admin') &&
      !desiredRoles.includes('org_admin') &&
      activeOrgAdmins.length <= 1
    ) {
      return {
        ok: false,
        errorCode: 'LAST_ADMIN_PROTECTED',
        message: 'Cannot remove org_admin from the sole active Organization Administrator.'
      };
    }
  }

  return { ok: true };
}
