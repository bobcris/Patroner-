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
import { createEmptyObservationMap } from '../../src/features/dataset-atelier/domain/rules';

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

test('Dataset Atelier API: End-to-end persistence, security, E1/E2/E3 separation, blind review, adjudication, layout isolation, and disk integrity', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-da-test-'));
  let handle = await startServer(0, {
    mode: 'production',
    datasetAtelier: { storageDir: tempDir }
  });
  let baseUrl = `http://127.0.0.1:${handle.port}/api/v1/dataset-atelier`;

  try {
    // 1. Honest initial empty state
    const initRes = await fetch(`${baseUrl}/state`);
    assert.equal(initRes.status, 200);
    const initJson = (await initRes.json()) as any;
    assert.equal(initJson.ok, true);
    assert.equal(initJson.storageMode, 'local-development-file-store');
    assert.equal(initJson.securityPosture.authenticationImplemented, false);
    assert.equal(initJson.store.dataset.id, 'PGQ-001');
    assert.equal(initJson.store.garments.length, 0);
    assert.equal(initJson.integrity.qualificationEstablished, false);

    // 2. Create Collection + Garment
    const colRes = await fetch(`${baseUrl}/collections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Atelier Core', code: 'AC-01' })
    });
    assert.equal(colRes.status, 201);
    const colJson = (await colRes.json()) as any;

    const gRes = await fetch(`${baseUrl}/garments`, {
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
    const gJson = (await gRes.json()) as any;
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
    const badUpload = await fetch(`${baseUrl}/garments/${garmentId}/evidence`, {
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

      const upRes: Response = await fetch(`${baseUrl}/garments/${garmentId}/evidence`, {
        method: 'POST',
        body: form
      });
      assert.equal(upRes.status, 201);
      const upJson = (await upRes.json()) as any;
      const ev = upJson.evidenceImages[0];
      uploadedIds.push(ev.id);
      assert.equal(ev.previewMetadataStripped, true);
      assert.notEqual(ev.originalSha256, ev.previewSha256);

      // Safe preview stream includes nosniff
      const prevRes = await fetch(`http://127.0.0.1:${handle.port}${ev.previewUrl}`);
      assert.equal(prevRes.status, 200);
      assert.equal(prevRes.headers.get('x-content-type-options'), 'nosniff');
    }

    // 5. Hard delete must be blocked once evidence is attached
    const delBlocked = await fetch(`${baseUrl}/garments/${garmentId}?confirm=true`, {
      method: 'DELETE'
    });
    assert.equal(delBlocked.status, 409);

    // 6. Technical Pattern Vault: Original Approved PDF vs AI Reconstruction & safe SVG attachment
    const pdfForm = new FormData();
    pdfForm.append('classification', 'original-approved-production');
    pdfForm.append('sourceFormat', 'pdf');
    pdfForm.append('originalFileName', 'PGQ-001-DR-001-master.pdf');
    pdfForm.append('approvalState', 'approved');
    pdfForm.append('file', new Blob(['%PDF-1.4\n%Patroner Test Pattern\n%%EOF'], { type: 'application/pdf' }), 'master.pdf');
    const pdfRes = await fetch(`${baseUrl}/garments/${garmentId}/patterns`, {
      method: 'POST',
      body: pdfForm
    });
    assert.equal(pdfRes.status, 201);
    const pdfJson = (await pdfRes.json()) as any;
    assert.equal(pdfJson.pattern.authorityLevel, 'E3_ORIGINAL_APPROVED');
    assert.equal(pdfJson.pattern.isE3GroundTruth, true);
    assert.equal(pdfJson.pattern.nativePreviewSupported, false);

    // Download pattern file must have attachment disposition and nosniff
    const patDl = await fetch(`http://127.0.0.1:${handle.port}${pdfJson.pattern.fileUrl}`);
    assert.equal(patDl.status, 200);
    assert.equal(patDl.headers.get('x-content-type-options'), 'nosniff');
    assert.match(patDl.headers.get('content-disposition') ?? '', /^attachment;/);

    // AI Reconstruction pattern must NEVER become E3 ground truth
    const aiPatRes = await fetch(`${baseUrl}/garments/${garmentId}/patterns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classification: 'ai-generated-reconstruction',
        sourceFormat: 'svg',
        originalFileName: 'ai-draft.svg',
        approvalState: 'approved' // Server must coerce to not-applicable & non-E3!
      })
    });
    assert.equal(aiPatRes.status, 201);
    const aiPatJson = (await aiPatRes.json()) as any;
    assert.equal(aiPatJson.pattern.isE3GroundTruth, false);
    assert.equal(aiPatJson.pattern.authorityLevel, 'AI_RECONSTRUCTION_NON_GROUND_TRUTH');
    assert.equal(aiPatJson.pattern.approvalState, 'not-applicable');

    // 7. Dual Independent Review blind isolation + locking + adjudication
    const obsA = createEmptyObservationMap();
    obsA.garmentCategory = { value: 'Dress', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };
    obsA.silhouette = { value: 'Wrap', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };

    // Reviewer A saves draft
    const draftA = await fetch(`${baseUrl}/garments/${garmentId}/annotations/reviewer-a`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerName: 'Alice',
        action: 'save-draft',
        observations: obsA,
        regionMarkers: [],
        reviewerComments: 'Draft A'
      })
    });
    assert.equal(draftA.status, 200);

    // Reviewer B queries state -> must NOT see Reviewer A's draft!
    const blindState = await fetch(`${baseUrl}/state?viewerRole=reviewer-b`);
    const blindJson = (await blindState.json()) as any;
    assert.equal(blindJson.store.annotations.length, 0);

    // Reviewer A submits & locks
    const submitA = await fetch(`${baseUrl}/garments/${garmentId}/annotations/reviewer-a`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerName: 'Alice',
        action: 'submit',
        observations: obsA,
        regionMarkers: [],
        reviewerComments: 'Final A'
      })
    });
    assert.equal(submitA.status, 200);

    // In-place edit on locked revision must fail with 409
    const lockedEdit = await fetch(`${baseUrl}/garments/${garmentId}/annotations/reviewer-a`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerName: 'Alice',
        action: 'save-draft',
        observations: obsA,
        regionMarkers: [],
        reviewerComments: 'Should fail'
      })
    });
    assert.equal(lockedEdit.status, 409);

    // Reviewer B submits independently
    const obsB = createEmptyObservationMap();
    obsB.garmentCategory = { value: 'Dress', status: 'observed', confidence: 'high', evidenceIds: [uploadedIds[0]], note: '' };
    obsB.silhouette = { value: 'A-line', status: 'observed', confidence: 'medium', evidenceIds: [uploadedIds[0]], note: '' };
    const submitB = await fetch(`${baseUrl}/garments/${garmentId}/annotations/reviewer-b`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerName: 'Bob',
        action: 'submit',
        observations: obsB,
        regionMarkers: [],
        reviewerComments: 'Final B'
      })
    });
    assert.equal(submitB.status, 200);

    // Adjudicate consensus -> preserves both original A and B submissions
    const adjRes = await fetch(`${baseUrl}/garments/${garmentId}/adjudication`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adjudicatorName: 'Lead Curator',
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
    });
    assert.equal(adjRes.status, 200);
    const adjJson = (await adjRes.json()) as any;
    assert.equal(adjJson.adjudication.status, 'resolved');
    assert.equal(adjJson.workspace.integrity.garmentsEligibleForBenchmark, 1);
    assert.equal(adjJson.workspace.store.annotations.length, 2);

    // 8. Graph layout persistence is strictly separate and does NOT bump garment recordVersion
    const layoutRes = await fetch(`${baseUrl}/graph-layout`, {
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
    const badEdge = await fetch(`${baseUrl}/graph-edges`, {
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
    const partRes = await fetch(`${baseUrl}/benchmark/partitions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partitions: { [garmentId]: 'qualification' } })
    });
    assert.equal(partRes.status, 200);

    const snapRes = await fetch(`${baseUrl}/benchmark/snapshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'PGQ-001 Test Snap' })
    });
    assert.equal(snapRes.status, 201);
    const snapJson = (await snapRes.json()) as any;
    assert.match(snapJson.snapshot.manifestSha256, /^[a-f0-9]{64}$/);
    assert.equal(snapJson.snapshot.qualificationClaimed, false);

    // Live disk integrity verification passes
    const verifyRes = await fetch(`${baseUrl}/integrity/verify`, { method: 'POST' });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as any;
    assert.equal(verifyJson.verificationSummary.checkedEvidenceCount, 3);
    assert.equal(verifyJson.verificationSummary.missingEvidenceIds.length, 0);
    assert.equal(verifyJson.verificationSummary.mismatchedEvidenceIds.length, 0);

    // Export manifest returns valid JSON with SHA-256 and never leaks filesystem paths
    const exportRes = await fetch(`${baseUrl}/export`);
    assert.equal(exportRes.status, 200);
    const exportText = await exportRes.text();
    assert.equal(exportText.includes(tempDir), false);
    const exportJson = JSON.parse(exportText);
    assert.match(exportJson.manifestSha256, /^[a-f0-9]{64}$/);

    // 10. Restart server against same tempDir -> verify full persistence + untouched recordVersion!
    await handle.close();
    handle = await startServer(0, {
      mode: 'production',
      datasetAtelier: { storageDir: tempDir }
    });
    baseUrl = `http://127.0.0.1:${handle.port}/api/v1/dataset-atelier`;

    const afterRestartRes = await fetch(`${baseUrl}/state`);
    const afterRestart = (await afterRestartRes.json()) as any;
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
