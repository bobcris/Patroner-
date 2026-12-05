/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import { startServer } from '../../server';
import { createEmptyObservationMap } from '../../src/features/dataset-atelier/domain/rules';
import { computeTotpCode } from '../auth/crypto';
import { CONTROLLED_ORG_ID, CONTROLLED_ORG_SLUG } from '../db/constants';
import {
  startEphemeralPg16Cluster,
  type EphemeralPgCluster
} from './helpers/pg-test-cluster';

const FAST_ARGON2 = { m: 512, t: 1, p: 1, dkLen: 32 } as const;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildValidTestPng(seedByte = 0x55): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rawScanlines = Buffer.from([
    0, seedByte, 0x40, 0x90, 0xff, seedByte, 0x50, 0xa0, 0xff,
    0, 0x20, seedByte, 0x70, 0xff, 0x30, seedByte, 0x60, 0xff
  ]);
  const idat = zlib.deflateSync(rawScanlines);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('tEXt', Buffer.from('Software\0TenantIsolationTest')),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

class CookieSessionClient {
  private readonly baseUrl: string;
  private cookieHeader = '';
  private csrfToken = '';

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private captureCookies(res: Response): void {
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    if (setCookies.length === 0) return;

    const jar = new Map<string, string>();
    for (const part of this.cookieHeader.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
    }
    for (const sc of setCookies) {
      const first = sc.split(';')[0]?.trim();
      if (!first) continue;
      const eq = first.indexOf('=');
      if (eq <= 0) continue;
      const name = first.slice(0, eq);
      const val = first.slice(eq + 1);
      if (val === '' || sc.toLowerCase().includes('max-age=0')) {
        jar.delete(name);
      } else {
        jar.set(name, val);
      }
    }
    this.cookieHeader = Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async json<T = any>(
    method: string,
    pathname: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<{ status: number; data: T }> {
    const isFormData = body instanceof FormData;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Origin: this.baseUrl,
      ...extraHeaders
    };
    if (this.cookieHeader) {
      headers.Cookie = this.cookieHeader;
    }
    if (body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase()) && this.csrfToken) {
      headers['X-Patroner-CSRF'] = this.csrfToken;
    }

    const res = await fetch(`${this.baseUrl}${pathname}`, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body)
    });
    this.captureCookies(res);
    const data = (await res.json().catch(() => null)) as T;
    if (data && typeof (data as Record<string, unknown>).csrfToken === 'string') {
      this.csrfToken = (data as Record<string, unknown>).csrfToken as string;
    }
    return { status: res.status, data };
  }

  async raw(
    method: string,
    pathname: string,
    extraHeaders: Record<string, string> = {}
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Origin: this.baseUrl,
      ...extraHeaders
    };
    if (this.cookieHeader) {
      headers.Cookie = this.cookieHeader;
    }
    const res = await fetch(`${this.baseUrl}${pathname}`, { method, headers });
    this.captureCookies(res);
    return res;
  }
}

describe('PF-02 End-to-End Multi-Tenant API Isolation over Real PostgreSQL 16.16 RLS', () => {
  let cluster: EphemeralPgCluster;
  let started: Awaited<ReturnType<typeof startServer>>;
  let tmpBlobDir: string;
  let baseUrl: string;
  let clockMs = Date.UTC(2026, 11, 4, 12, 0, 0);

  let platformAdmin: CookieSessionClient;
  let orgBId = '';

  let orgAAdmin: CookieSessionClient;
  let orgADatasetAdmin: CookieSessionClient;
  let orgAReviewerA: CookieSessionClient;
  let orgAReviewerB: CookieSessionClient;
  let orgAAdjudicator: CookieSessionClient;
  let orgBDatasetAdmin: CookieSessionClient;
  let orgBReviewerA: CookieSessionClient;

  let orgAReviewerAId = '';
  let orgAReviewerBId = '';
  let orgBReviewerAId = '';
  let orgAGarmentId = '';
  let orgAEvidenceId = '';
  let orgAPatternUrl = '';
  let orgAEvidencePreviewUrl = '';

  before(async () => {
    cluster = await startEphemeralPg16Cluster();
    tmpBlobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-mt-api-blobs-'));
    started = await startServer(0, {
      host: '127.0.0.1',
      mode: 'test',
      postgresPool: cluster.appPool,
      auth: {
        argon2Params: FAST_ARGON2,
        now: () => clockMs
      },
      datasetAtelier: {
        storageDir: tmpBlobDir
      }
    });
    baseUrl = `http://127.0.0.1:${started.port}`;
  });

  after(async () => {
    if (started) await started.close();
    if (cluster) await cluster.close();
    if (tmpBlobDir) fs.rmSync(tmpBlobDir, { recursive: true, force: true });
  });

  it('bootstraps platform_admin with org_patroner_atelier active, PostgreSQL RLS true, and ZERO ambient dataset access', async () => {
    platformAdmin = new CookieSessionClient(baseUrl);

    const status = await platformAdmin.json('GET', '/api/v1/auth/bootstrap-status');
    assert.equal(status.status, 200);
    assert.equal(status.data.bootstrapRequired, true);
    assert.equal(status.data.identityAdapterMode, 'postgres');
    assert.equal(status.data.controlledOrganizationSlug, CONTROLLED_ORG_SLUG);
    assert.equal(status.data.securityPosture.postgresRlsActive, true);
    assert.equal(status.data.securityPosture.tenantIsolationImplemented, true);
    assert.equal(status.data.securityPosture.productionReady, false);
    assert.equal(status.data.securityPosture.certified, false);

    const boot = await platformAdmin.json('POST', '/api/v1/auth/bootstrap', {
      email: 'platform@patroner.test',
      displayName: 'Platform Owner',
      password: 'PlatformStrongPassword1!'
    });
    assert.equal(boot.status, 201);
    assert.deepEqual(boot.data.user.roles, ['platform_admin']);
    assert.equal(boot.data.activeOrganization.id, CONTROLLED_ORG_ID);
    assert.equal(boot.data.activeOrganization.slug, CONTROLLED_ORG_SLUG);

    // Platform Admin MUST NOT have ambient access to tenant Dataset Atelier data
    const ambientRead = await platformAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(ambientRead.status, 403);
  });

  it('provisions Tenant B via /api/v1/platform/orgs and isolates users & memberships per organization', async () => {
    const listBefore = await platformAdmin.json('GET', '/api/v1/platform/orgs');
    assert.equal(listBefore.status, 200);
    assert.deepEqual(
      listBefore.data.organizations.map((o: any) => o.slug),
      [CONTROLLED_ORG_SLUG]
    );

    const createB = await platformAdmin.json('POST', '/api/v1/platform/orgs', {
      slug: 'org_maison_beta',
      displayName: 'Maison Beta Atelier'
    });
    assert.equal(createB.status, 201);
    orgBId = createB.data.organization.id;
    assert.notEqual(orgBId, CONTROLLED_ORG_ID);

    const mkUser = async (
      email: string,
      displayName: string,
      roles: string[],
      organizationId: string
    ) => {
      const res = await platformAdmin.json('POST', '/api/v1/admin/users', {
        email,
        displayName,
        password: 'OperatorStrongPassword1!',
        roles,
        organizationId
      });
      assert.equal(res.status, 201, `Failed creating ${email}: ${JSON.stringify(res.data)}`);
      return res.data.user.id as string;
    };

    await mkUser('org-a-admin@patroner.test', 'Org A Admin', ['org_admin'], CONTROLLED_ORG_ID);
    await mkUser('org-a-ds@patroner.test', 'Org A Dataset Admin', ['dataset_admin'], CONTROLLED_ORG_ID);
    orgAReviewerAId = await mkUser('org-a-reva@patroner.test', 'Org A Reviewer A', ['reviewer_a'], CONTROLLED_ORG_ID);
    orgAReviewerBId = await mkUser('org-a-revb@patroner.test', 'Org A Reviewer B', ['reviewer_b'], CONTROLLED_ORG_ID);
    await mkUser('org-a-adj@patroner.test', 'Org A Adjudicator', ['adjudicator'], CONTROLLED_ORG_ID);

    await mkUser('org-b-ds@maisonbeta.test', 'Org B Dataset Admin', ['dataset_admin'], orgBId);
    orgBReviewerAId = await mkUser('org-b-reva@maisonbeta.test', 'Org B Reviewer A', ['reviewer_a'], orgBId);

    const loginAs = async (email: string) => {
      const client = new CookieSessionClient(baseUrl);
      const res = await client.json('POST', '/api/v1/auth/login', {
        email,
        password: 'OperatorStrongPassword1!'
      });
      assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
      return client;
    };

    orgAAdmin = await loginAs('org-a-admin@patroner.test');
    orgADatasetAdmin = await loginAs('org-a-ds@patroner.test');
    orgAReviewerA = await loginAs('org-a-reva@patroner.test');
    orgAReviewerB = await loginAs('org-a-revb@patroner.test');
    orgAAdjudicator = await loginAs('org-a-adj@patroner.test');
    orgBDatasetAdmin = await loginAs('org-b-ds@maisonbeta.test');
    orgBReviewerA = await loginAs('org-b-reva@maisonbeta.test');

    // Non-platform admin cannot list platform orgs
    const forbiddenOrgs = await orgAAdmin.json('GET', '/api/v1/platform/orgs');
    assert.equal(forbiddenOrgs.status, 403);

    // Org A Admin ONLY sees Org A users, never Org B users
    const orgAUsers = await orgAAdmin.json('GET', '/api/v1/admin/users');
    assert.equal(orgAUsers.status, 200);
    const orgAEmails = orgAUsers.data.users.map((u: any) => u.email);
    assert.ok(orgAEmails.includes('org-a-ds@patroner.test'));
    assert.ok(!orgAEmails.includes('org-b-ds@maisonbeta.test'));
  });

  it('enforces complete Dataset Atelier isolation across garments, evidence media, technical patterns, exports, and review assignments', async () => {
    const stateA0 = await orgADatasetAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(stateA0.status, 200);
    assert.equal(stateA0.data.storageMode, 'postgresql-rls');
    assert.equal(stateA0.data.organizationId, CONTROLLED_ORG_ID);
    assert.equal(stateA0.data.store.garments.length, 0);

    const stateB0 = await orgBDatasetAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(stateB0.status, 200);
    assert.equal(stateB0.data.organizationId, orgBId);
    assert.equal(stateB0.data.store.garments.length, 0);

    // Create garment, E1 evidence photo, and E3 technical pattern in Org A
    const createGA = await orgADatasetAdmin.json('POST', '/api/v1/dataset-atelier/garments', {
      category: 'dresses',
      subtype: 'Couture Dress',
      displayName: 'Org A Private Couture Dress',
      rightsClearanceState: 'cleared-owned'
    });
    assert.equal(createGA.status, 201);
    orgAGarmentId = createGA.data.garment.id;
    assert.equal(orgAGarmentId, 'PGQ-001-DR-001');

    const evForm = new FormData();
    evForm.append('viewType', 'front');
    evForm.append('rightsDeclaration', 'cleared-owned');
    evForm.append('sourceIdentity', 'Org A Lightbox');
    evForm.append('captureDate', '2026-12-01');
    evForm.append(
      'files',
      new Blob([new Uint8Array(buildValidTestPng(0x41))], { type: 'image/png' }),
      'org-a-front.png'
    );
    const uploadEvA = await orgADatasetAdmin.json(
      'POST',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/evidence`,
      evForm
    );
    assert.equal(uploadEvA.status, 201);
    orgAEvidenceId = uploadEvA.data.evidenceImages[0].id;
    orgAEvidencePreviewUrl = uploadEvA.data.evidenceImages[0].previewUrl;

    const patForm = new FormData();
    patForm.append('classification', 'original-approved-production');
    patForm.append('sourceFormat', 'pdf');
    patForm.append('originalFileName', 'org-a-master.pdf');
    patForm.append('approvalState', 'approved');
    patForm.append(
      'file',
      new Blob(['%PDF-1.4\n%Org A Pattern\n%%EOF'], { type: 'application/pdf' }),
      'org-a-master.pdf'
    );
    const uploadPatA = await orgADatasetAdmin.json(
      'POST',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/patterns`,
      patForm
    );
    assert.equal(uploadPatA.status, 201);
    orgAPatternUrl = uploadPatA.data.pattern.fileUrl;

    // Create garment in Org B (also gets PGQ-001-DR-001 in its own tenant namespace!)
    const createGB = await orgBDatasetAdmin.json('POST', '/api/v1/dataset-atelier/garments', {
      category: 'dresses',
      subtype: 'Evening Gown',
      displayName: 'Org B Secret Evening Gown',
      rightsClearanceState: 'cleared-owned'
    });
    assert.equal(createGB.status, 201);
    assert.equal(createGB.data.garment.id, 'PGQ-001-DR-001');

    // Org B sees ONLY Org B garment
    const stateB = await orgBDatasetAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.deepEqual(
      stateB.data.store.garments.map((g: any) => g.displayName),
      ['Org B Secret Evening Gown']
    );

    // Org B CANNOT fetch Org A's evidence image or technical pattern file!
    const crossMedia = await orgBDatasetAdmin.raw('GET', orgAEvidencePreviewUrl);
    assert.equal(crossMedia.status, 404);

    const crossPattern = await orgBDatasetAdmin.raw('GET', orgAPatternUrl);
    assert.equal(crossPattern.status, 404);

    // Org A CAN fetch its own evidence & pattern
    const ownMedia = await orgADatasetAdmin.raw('GET', orgAEvidencePreviewUrl);
    assert.equal(ownMedia.status, 200);
    const ownPattern = await orgADatasetAdmin.raw('GET', orgAPatternUrl);
    assert.equal(ownPattern.status, 200);

    // Org A export contains ONLY Org A garment, never Org B
    const exportA = await orgADatasetAdmin.json('GET', '/api/v1/dataset-atelier/export');
    assert.equal(exportA.status, 200);
    const exportedNames = (exportA.data.garments ?? exportA.data.manifest?.garments ?? []).map(
      (g: any) => g.displayName
    );
    assert.deepEqual(exportedNames, ['Org A Private Couture Dress']);

    // Cross-tenant review assignment forgery is REJECTED (Org B reviewer into Org A garment)
    const crossAssign = await orgADatasetAdmin.json(
      'PUT',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/review-assignment`,
      {
        reviewerAUserId: orgBReviewerAId,
        reviewerBUserId: orgAReviewerBId
      }
    );
    assert.equal(crossAssign.status, 400);
  });

  it('rejects client-supplied organization spoofing headers/query params and unauthorized active-org switching', async () => {
    const spoofHeader = await orgADatasetAdmin.json(
      'GET',
      '/api/v1/dataset-atelier/state',
      undefined,
      { 'X-Patroner-Org-Id': orgBId }
    );
    assert.equal(spoofHeader.status, 403);
    assert.equal(spoofHeader.data.errorCode, 'TENANT_CONTEXT_DENIED');

    const spoofQuery = await orgADatasetAdmin.json(
      'GET',
      `/api/v1/dataset-atelier/state?organizationId=${encodeURIComponent(orgBId)}`
    );
    assert.equal(spoofQuery.status, 403);
    assert.equal(spoofQuery.data.errorCode, 'TENANT_CONTEXT_DENIED');

    const badSwitch = await orgADatasetAdmin.json('POST', '/api/v1/auth/active-organization', {
      organizationId: orgBId
    });
    assert.equal(badSwitch.status, 403);
    assert.equal(badSwitch.data.errorCode, 'TENANT_ACCESS_DENIED');
  });

  it('preserves blind dual-review isolation and OD-04 3-person adjudicator SoD over PostgreSQL RLS', async () => {
    const assignOk = await orgADatasetAdmin.json(
      'PUT',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/review-assignment`,
      {
        reviewerAUserId: orgAReviewerAId,
        reviewerBUserId: orgAReviewerBId
      }
    );
    assert.equal(assignOk.status, 200);

    const obsA = createEmptyObservationMap();
    obsA.garmentCategory = {
      value: 'Dress',
      status: 'observed',
      confidence: 'high',
      evidenceIds: [orgAEvidenceId],
      note: ''
    };
    obsA.silhouette = {
      value: 'Wrap',
      status: 'observed',
      confidence: 'high',
      evidenceIds: [orgAEvidenceId],
      note: ''
    };

    const submitA = await orgAReviewerA.json(
      'PUT',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/annotations/reviewer-a`,
      {
        action: 'submit',
        observations: obsA,
        regionMarkers: [],
        reviewerComments: 'Reviewer A independent structural inspection'
      }
    );
    assert.equal(submitA.status, 200);

    // Blind isolation: Reviewer B CANNOT see Reviewer A's submitted annotation before submitting B
    const stateRevB = await orgAReviewerB.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(stateRevB.status, 200);
    assert.equal(stateRevB.data.store.annotations.length, 0);

    const obsB = createEmptyObservationMap();
    obsB.garmentCategory = {
      value: 'Dress',
      status: 'observed',
      confidence: 'high',
      evidenceIds: [orgAEvidenceId],
      note: ''
    };
    obsB.silhouette = {
      value: 'A-line',
      status: 'observed',
      confidence: 'medium',
      evidenceIds: [orgAEvidenceId],
      note: ''
    };

    const submitB = await orgAReviewerB.json(
      'PUT',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/annotations/reviewer-b`,
      {
        action: 'submit',
        observations: obsB,
        regionMarkers: [],
        reviewerComments: 'Reviewer B independent structural inspection'
      }
    );
    assert.equal(submitB.status, 200);

    // Independent 3rd-person Adjudicator resolves consensus
    const resolveAdj = await orgAAdjudicator.json(
      'POST',
      `/api/v1/dataset-atelier/garments/${encodeURIComponent(orgAGarmentId)}/adjudication`,
      {
        summaryJustification: 'Verified wrap silhouette from front photograph.',
        decisions: {
          silhouette: {
            finalValue: 'Wrap',
            finalStatus: 'observed',
            resolutionSource: 'reviewer-a',
            justification: 'Clear front wrap seam.'
          }
        }
      }
    );
    assert.equal(resolveAdj.status, 200);
  });

  it('scopes Platform Break-Glass strictly to ONE target organization with MFA step-up and immediate revocation', async () => {
    const bgNoMfa = await platformAdmin.json('POST', '/api/v1/platform/break-glass', {
      organizationId: CONTROLLED_ORG_ID,
      ticketRef: 'INC-2026-100',
      reason: 'Emergency integrity inspection for Org A',
      ttlMinutes: 30
    });
    assert.equal(bgNoMfa.status, 403);
    assert.equal(bgNoMfa.data.errorCode, 'MFA_ENROLLMENT_REQUIRED');

    const enroll = await platformAdmin.json('POST', '/api/v1/auth/mfa/enroll', {});
    assert.equal(enroll.status, 200);
    const secret = enroll.data.secretBase32 as string;
    const confirmCode = computeTotpCode(secret, clockMs);
    const confirm = await platformAdmin.json('POST', '/api/v1/auth/mfa/confirm', {
      totpCode: confirmCode
    });
    assert.equal(confirm.status, 200);

    clockMs += 31_000;
    const stepUpCode = computeTotpCode(secret, clockMs);

    const bgGrant = await platformAdmin.json('POST', '/api/v1/platform/break-glass', {
      organizationId: CONTROLLED_ORG_ID,
      ticketRef: 'INC-2026-101',
      reason: 'Emergency PGQ-001 storage check for Org A',
      ttlMinutes: 30,
      totpCode: stepUpCode
    });
    assert.equal(bgGrant.status, 201);
    assert.equal(bgGrant.data.grant.organizationId, CONTROLLED_ORG_ID);

    // Platform Admin CAN read Org A dataset
    const readOrgA = await platformAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(readOrgA.status, 200);
    assert.equal(readOrgA.data.organizationId, CONTROLLED_ORG_ID);
    assert.deepEqual(
      readOrgA.data.store.garments.map((g: any) => g.displayName),
      ['Org A Private Couture Dress']
    );

    // Switch Platform Admin active org to Org B -> Org A Break-Glass grant MUST NOT apply to Org B!
    const switchToB = await platformAdmin.json('POST', '/api/v1/auth/active-organization', {
      organizationId: orgBId
    });
    assert.equal(switchToB.status, 200);
    const readOrgB = await platformAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(readOrgB.status, 403);

    // Switch back to Org A, revoke break-glass -> immediately 403 again
    await platformAdmin.json('POST', '/api/v1/auth/active-organization', {
      organizationId: CONTROLLED_ORG_ID
    });
    const revoke = await platformAdmin.json('DELETE', '/api/v1/platform/break-glass');
    assert.equal(revoke.status, 200);
    const afterRevoke = await platformAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(afterRevoke.status, 403);
  });

  it('immediately fails closed when an organization is suspended or a membership is suspended', async () => {
    const suspendB = await platformAdmin.json(
      'PATCH',
      `/api/v1/platform/orgs/${encodeURIComponent(orgBId)}/status`,
      { status: 'suspended', reason: 'Security audit freeze' }
    );
    assert.equal(suspendB.status, 200);

    const deniedSuspendedOrg = await orgBDatasetAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(deniedSuspendedOrg.status, 403);

    const reactivateB = await platformAdmin.json(
      'PATCH',
      `/api/v1/platform/orgs/${encodeURIComponent(orgBId)}/status`,
      { status: 'active', reason: 'Audit cleared' }
    );
    assert.equal(reactivateB.status, 200);
    const restoredB = await orgBDatasetAdmin.json('GET', '/api/v1/dataset-atelier/state');
    assert.equal(restoredB.status, 200);

    const suspendMember = await platformAdmin.json(
      'PATCH',
      `/api/v1/platform/orgs/${encodeURIComponent(orgBId)}/memberships/${encodeURIComponent(orgBReviewerAId)}`,
      { status: 'suspended', reason: 'Offboarded reviewer' }
    );
    assert.equal(suspendMember.status, 200);

    const deniedMember = await orgBReviewerA.json('GET', '/api/v1/dataset-atelier/state');
    assert.ok(deniedMember.status === 401 || deniedMember.status === 403);
  });
});
