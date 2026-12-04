/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { startServer } from '../../server';
import { LocalDevFileIdentityRepository } from '../auth/adapters';
import { createEmptyObservationMap } from '../../src/features/dataset-atelier/domain/rules';

const FAST_ARGON2 = { m: 512, t: 1, p: 1, dkLen: 32 } as const;

// Minimal valid 2x2 RGBA PNG builder with IEEE CRC-32 so it passes strict magic-byte + CRC validation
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

function buildValidTestPng(seedByte = 0x80): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); // width = 2
  ihdr.writeUInt32BE(2, 4); // height = 2
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rawScanlines = Buffer.from([
    0, seedByte, 0x40, 0x90, 0xff, seedByte, 0x50, 0xa0, 0xff,
    0, 0x20, seedByte, 0x70, 0xff, 0x30, seedByte, 0x60, 0xff
  ]);
  const idat = zlib.deflateSync(rawScanlines);
  // Include a tEXt metadata chunk so we verify EXIF/text metadata stripping on preview vs unmodified original
  const textChunk = pngChunk('tEXt', Buffer.from('Software\0TestCameraExif'));
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    textChunk,
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

class SessionClient {
  baseOrigin: string;
  cookie = '';
  csrfToken: string | null = null;

  constructor(port: number) {
    this.baseOrigin = `http://127.0.0.1:${port}`;
  }

  retarget(port: number) {
    this.baseOrigin = `http://127.0.0.1:${port}`;
  }

  async fetch(urlPath: string, init: RequestInit = {}): Promise<Response> {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    if (init.headers) {
      Object.assign(headers, init.headers);
    }
    if (this.cookie) {
      headers.Cookie = this.cookie;
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers.Origin = this.baseOrigin;
      if (this.csrfToken) {
        headers['X-Patroner-CSRF'] = this.csrfToken;
      }
    }
    const res = await fetch(`${this.baseOrigin}${urlPath}`, { ...init, method, headers });
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    const fallback = res.headers.get('set-cookie');
    const cookies = rawList.length > 0 ? rawList : fallback ? [fallback] : [];
    for (const sc of cookies) {
      const pair = sc.split(';')[0];
      if (pair.includes('=')) {
        this.cookie = pair;
      }
    }
    return res;
  }

  async json(urlPath: string, init: RequestInit = {}): Promise<{ res: Response; data: any }> {
    const res = await this.fetch(urlPath, init);
    const data = await res.json().catch(() => null);
    if (res.ok && data && typeof data.csrfToken === 'string') {
      this.csrfToken = data.csrfToken;
    }
    return { res, data };
  }
}

test('Dataset Atelier API: End-to-end persistence, PF-01 RBAC, E1/E2/E3 separation, blind review, adjudication, layout isolation, and disk integrity', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-da-test-'));
  const authDir = path.join(tempDir, 'auth');
  let handle = await startServer(0, {
    mode: 'test',
    datasetAtelier: { storageDir: tempDir },
    auth: {
      repository: new LocalDevFileIdentityRepository(authDir),
      argon2Params: FAST_ARGON2
    }
  });

  try {
    // 0. Bootstrap Platform Admin and provision Dataset Admin, Reviewer A, Reviewer B, Adjudicator
    const platformAdmin = new SessionClient(handle.port);
    const boot = await platformAdmin.json('/api/v1/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@patroner.test',
        displayName: 'Platform Admin',
        password: 'AdminPassword2026!'
      })
    });
    assert.equal(boot.res.status, 201);

    const provision = async (email: string, displayName: string, roles: string[]) => {
      const created = await platformAdmin.json('/api/v1/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, displayName, password: 'OperatorPassword2026!', roles })
      });
      assert.equal(created.res.status, 201);
      const client = new SessionClient(handle.port);
      const login = await client.json('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'OperatorPassword2026!' })
      });
      assert.equal(login.res.status, 200);
      return { user: created.data.user, client };
    };

    const datasetAdmin = await provision('curator@patroner.test', 'Atelier Curator', ['dataset_admin']);
    const reviewerA = await provision('alice@patroner.test', 'Alice', ['reviewer_a']);
    const reviewerB = await provision('bob@patroner.test', 'Bob', ['reviewer_b']);
    const adjudicator = await provision('lead@patroner.test', 'Lead Curator', ['adjudicator']);

    // 1. Honest initial empty state (PF-01 authenticated & server-enforced RBAC, PF-02 multi-tenancy deferred)
    const { res: initRes, data: initJson } = await datasetAdmin.client.json('/api/v1/dataset-atelier/state');
    assert.equal(initRes.status, 200);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.storageMode, 'local-development-file-store');
    assert.equal(initJson.securityPosture.authenticationImplemented, true);
    assert.equal(initJson.securityPosture.serverEnforcedRbac, true);
    assert.equal(initJson.securityPosture.tenantIsolationImplemented, false);
    assert.equal(initJson.store.dataset.id, 'PGQ-001');
    assert.equal(initJson.store.garments.length, 0);
    assert.equal(initJson.integrity.qualificationEstablished, false);

    // 2. Create Collection + Garment
    const { res: colRes, data: colJson } = await datasetAdmin.client.json('/api/v1/dataset-atelier/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Atelier Core', code: 'AC-01' })
    });
    assert.equal(colRes.status, 201);

    const { res: gRes, data: gJson } = await datasetAdmin.client.json('/api/v1/dataset-atelier/garments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'dresses',
        subtype: 'Wrap Midi Dress',
        displayName: 'Navy Wool Wrap Dress',
        collectionId: colJson.collection.id,
        rightsClearanceState: 'cleared-owned'
      })
    });
    assert.equal(gRes.status, 201);
    const garmentId: string = gJson.garment.id;
    assert.equal(garmentId, 'PGQ-001-DR-001');
    assert.equal(gJson.garment.recordVersion, 1);

    // 3. Reject spoofed SVG disguised as PNG on E1 upload
    const badForm = new FormData();
    badForm.append('viewType', 'front');
    badForm.append(
      'files',
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
        type: 'image/png'
      }),
      'spoofed.png'
    );
    const badUpload = await datasetAdmin.client.fetch(`/api/v1/dataset-atelier/garments/${garmentId}/evidence`, {
      method: 'POST',
      body: badForm
    });
    assert.ok(badUpload.status === 400 || badUpload.status === 415);

    // 4. Upload 3 valid E1 PNG photos (Front, Back, Detail) with tEXt chunk to verify original vs preview stripping
    const views = ['front', 'back', 'detail'] as const;
    const uploadedIds: string[] = [];
    for (let i = 0; i < views.length; i++) {
      const form = new FormData();
      form.append('viewType', views[i]);
      form.append('rightsDeclaration', 'cleared-owned');
      form.append('sourceIdentity', 'Studio Lightbox');
      form.append('captureDate', '2026-12-01');
      const pngBytes = new Uint8Array(buildValidTestPng(0x30 + i * 0x20));
      form.append('files', new Blob([pngBytes], { type: 'image/png' }), `${views[i]}.png`);

      const { res: upRes, data: upJson } = await datasetAdmin.client.json(
        `/api/v1/dataset-atelier/garments/${garmentId}/evidence`,
        { method: 'POST', body: form }
      );
      assert.equal(upRes.status, 201);
      const ev = upJson.evidenceImages[0];
      uploadedIds.push(ev.id);
      assert.equal(ev.previewMetadataStripped, true);
      assert.notEqual(ev.originalSha256, ev.previewSha256);

      // Authenticated safe preview stream includes nosniff
      const prevRes = await datasetAdmin.client.fetch(ev.previewUrl);
      assert.equal(prevRes.status, 200);
      assert.equal(prevRes.headers.get('x-content-type-options'), 'nosniff');
    }

    // 5. Hard delete must be blocked once evidence is attached
    const delBlocked = await datasetAdmin.client.fetch(`/api/v1/dataset-atelier/garments/${garmentId}?confirm=true`, {
      method: 'DELETE'
    });
    assert.equal(delBlocked.status, 409);

    // 6. Technical Pattern Vault: Original Approved PDF vs AI Reconstruction & safe attachment download
    const pdfForm = new FormData();
    pdfForm.append('classification', 'original-approved-production');
    pdfForm.append('sourceFormat', 'pdf');
    pdfForm.append('originalFileName', 'PGQ-001-DR-001-master.pdf');
    pdfForm.append('approvalState', 'approved');
    pdfForm.append(
      'file',
      new Blob(['%PDF-1.4\n%Patroner Test Pattern\n%%EOF'], { type: 'application/pdf' }),
      'master.pdf'
    );
    const { res: pdfRes, data: pdfJson } = await datasetAdmin.client.json(
      `/api/v1/dataset-atelier/garments/${garmentId}/patterns`,
      { method: 'POST', body: pdfForm }
    );
    assert.equal(pdfRes.status, 201);
    assert.equal(pdfJson.pattern.authorityLevel, 'E3_ORIGINAL_APPROVED');
    assert.equal(pdfJson.pattern.isE3GroundTruth, true);
    assert.equal(pdfJson.pattern.nativePreviewSupported, false);

    // Download pattern file must have attachment disposition, nosniff, and private no-store
    const patDl = await datasetAdmin.client.fetch(pdfJson.pattern.fileUrl);
    assert.equal(patDl.status, 200);
    assert.equal(patDl.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(patDl.headers.get('cache-control'), 'private, no-store');
    assert.match(patDl.headers.get('content-disposition') ?? '', /^attachment;/);

    // AI Reconstruction pattern must NEVER become E3 ground truth
    const { res: aiPatRes, data: aiPatJson } = await datasetAdmin.client.json(
      `/api/v1/dataset-atelier/garments/${garmentId}/patterns`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classification: 'ai-generated-reconstruction',
          sourceFormat: 'svg',
          originalFileName: 'ai-draft.svg',
          approvalState: 'approved' // Server must coerce to not-applicable & non-E3!
        })
      }
    );
    assert.equal(aiPatRes.status, 201);
    assert.equal(aiPatJson.pattern.isE3GroundTruth, false);
    assert.equal(aiPatJson.pattern.authorityLevel, 'AI_RECONSTRUCTION_NON_GROUND_TRUTH');
    assert.equal(aiPatJson.pattern.approvalState, 'not-applicable');

    // 7. Assign Reviewer A & Reviewer B, then enforce blind dual-review isolation + locking + 3-person adjudication
    const assignRes = await datasetAdmin.client.fetch(
      `/api/v1/dataset-atelier/garments/${garmentId}/review-assignment`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewerAUserId: reviewerA.user.id,
          reviewerBUserId: reviewerB.user.id
        })
      }
    );
    assert.equal(assignRes.status, 200);

    const obsA = createEmptyObservationMap();
    obsA.garmentCategory = { value: 'Dress', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };
    obsA.silhouette = { value: 'Wrap', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };

    // Reviewer A saves draft
    const draftA = await reviewerA.client.fetch(
      `/api/v1/dataset-atelier/garments/${garmentId}/annotations/reviewer-a`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-draft',
          observations: obsA,
          regionMarkers: [],
          reviewerComments: 'Draft A'
        })
      }
    );
    assert.equal(draftA.status, 200);

    // Reviewer B queries state -> must NOT see Reviewer A's draft!
    const { data: blindJson } = await reviewerB.client.json('/api/v1/dataset-atelier/state');
    assert.equal(blindJson.store.annotations.length, 0);

    // Reviewer A submits & locks
    const submitA = await reviewerA.client.fetch(
      `/api/v1/dataset-atelier/garments/${garmentId}/annotations/reviewer-a`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit',
          observations: obsA,
          regionMarkers: [],
          reviewerComments: 'Final A'
        })
      }
    );
    assert.equal(submitA.status, 200);

    // In-place edit on locked revision must fail with 409
    const lockedEdit = await reviewerA.client.fetch(
      `/api/v1/dataset-atelier/garments/${garmentId}/annotations/reviewer-a`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-draft',
          observations: obsA,
          regionMarkers: [],
          reviewerComments: 'Should fail'
        })
      }
    );
    assert.equal(lockedEdit.status, 409);

    // Reviewer B submits independently
    const obsB = createEmptyObservationMap();
    obsB.garmentCategory = { value: 'Dress', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };
    obsB.silhouette = { value: 'A-line', status: 'observed', confidence: 'medium', evidenceIds: [uploadedIds[0]], note: '' };
    const submitB = await reviewerB.client.fetch(
      `/api/v1/dataset-atelier/garments/${garmentId}/annotations/reviewer-b`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit',
          observations: obsB,
          regionMarkers: [],
          reviewerComments: 'Final B'
        })
      }
    );
    assert.equal(submitB.status, 200);

    // Independent 3rd Adjudicator resolves consensus -> preserves both original A and B submissions
    const { res: adjRes, data: adjJson } = await adjudicator.client.json(
      `/api/v1/dataset-atelier/garments/${garmentId}/adjudication`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summaryJustification: 'Confirmed wrap silhouette from front and detail views.',
          decisions: {
            silhouette: {
              finalValue: 'Wrap',
              finalStatus: 'observed',
              resolutionSource: 'reviewer-a',
              justification: 'Overlap tie clearly visible in front view.'
            }
          }
        })
      }
    );
    assert.equal(adjRes.status, 200);
    assert.equal(adjJson.adjudication.status, 'resolved');
    assert.equal(adjJson.adjudication.adjudicatorName, 'Lead Curator');
    assert.equal(adjJson.workspace.integrity.garmentsEligibleForBenchmark, 1);
    assert.equal(adjJson.workspace.store.annotations.length, 2);

    // 8. Graph layout persistence is strictly separate and does NOT bump garment recordVersion
    const layoutRes = await datasetAdmin.client.fetch('/api/v1/dataset-atelier/graph-layout', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        activePreset: 'manual',
        nodePositions: { [`garment:${garmentId}`]: { x: 420, y: 210 } },
        viewport: { x: 10, y: 20, zoom: 1.1 }
      })
    });
    assert.equal(layoutRes.status, 200);

    // Semantic edge validation rejects E1 -> E3 edge
    const badEdge = await datasetAdmin.client.fetch('/api/v1/dataset-atelier/graph-edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceNodeId: `evidence:${uploadedIds[0]}`,
        sourceKind: 'evidence-image',
        targetNodeId: `pattern:${pdfJson.pattern.id}`,
        targetKind: 'technical-pattern'
      })
    });
    assert.equal(badEdge.status, 422);

    // 9. Benchmark partition, Snapshot & Export Manifest
    const partRes = await datasetAdmin.client.fetch('/api/v1/dataset-atelier/benchmark/partitions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partitions: { [garmentId]: 'qualification' } })
    });
    assert.equal(partRes.status, 200);

    const { res: snapRes, data: snapJson } = await datasetAdmin.client.json(
      '/api/v1/dataset-atelier/benchmark/snapshots',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'PGQ-001 Test Snap' })
      }
    );
    assert.equal(snapRes.status, 201);
    assert.match(snapJson.snapshot.manifestSha256, /^[a-f0-9]{64}$/);
    assert.equal(snapJson.snapshot.qualificationClaimed, false);

    // Live disk integrity verification passes
    const { res: verifyRes, data: verifyJson } = await datasetAdmin.client.json(
      '/api/v1/dataset-atelier/integrity/verify',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyJson.verificationSummary.checkedEvidenceCount, 3);
    assert.equal(verifyJson.verificationSummary.missingEvidenceIds.length, 0);
    assert.equal(verifyJson.verificationSummary.mismatchedEvidenceIds.length, 0);

    // Export manifest returns valid JSON with SHA-256 and never leaks filesystem paths
    const exportRes = await datasetAdmin.client.fetch('/api/v1/dataset-atelier/export');
    assert.equal(exportRes.status, 200);
    const exportText = await exportRes.text();
    assert.equal(exportText.includes(tempDir), false);
    const exportJson = JSON.parse(exportText);
    assert.match(exportJson.manifestSha256, /^[a-f0-9]{64}$/);

    // 10. Restart server against same tempDir & authDir -> verify BOTH dataset AND session persistence!
    await handle.close();
    handle = await startServer(0, {
      mode: 'test',
      datasetAtelier: { storageDir: tempDir },
      auth: {
        repository: new LocalDevFileIdentityRepository(authDir),
        argon2Params: FAST_ARGON2
      }
    });
    datasetAdmin.client.retarget(handle.port);

    const { res: afterRestartRes, data: afterRestart } = await datasetAdmin.client.json(
      '/api/v1/dataset-atelier/state'
    );
    assert.equal(afterRestartRes.status, 200);
    assert.equal(afterRestart.store.garments.length, 1);
    assert.equal(afterRestart.store.garments[0].recordVersion, 1);
    assert.equal(afterRestart.graphLayout.activePreset, 'manual');
    assert.deepEqual(afterRestart.graphLayout.nodePositions[`garment:${garmentId}`], {
      x: 420,
      y: 210
    });
    assert.equal(afterRestart.store.snapshots.length, 1);
  } finally {
    await handle.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
