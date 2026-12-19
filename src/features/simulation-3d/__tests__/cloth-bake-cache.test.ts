/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CLOTH_SOLVER_PARAMS } from '../runtime/sim-params-math';
import {
  ClothBakeCache,
  DEFAULT_BAKE_SETTINGS,
  buildMaxQualityBakeSolverParams,
  clampBakeSettings,
  encodeBakeCacheToMdd,
  estimateBakeMemoryBytes,
  formatBakeMemorySize,
  interpolateLoopNormTime
} from '../runtime/cloth-bake-cache';

test('clampBakeSettings preserves max-quality defaults and clamps out-of-range inputs', () => {
  assert.equal(DEFAULT_BAKE_SETTINGS.frameCount, 120);
  assert.equal(DEFAULT_BAKE_SETTINGS.fps, 30);
  assert.equal(DEFAULT_BAKE_SETTINGS.maxQualitySolver, true);
  assert.equal(DEFAULT_BAKE_SETTINGS.highFidelityBvh, true);

  const clampedLow = clampBakeSettings({ frameCount: 5, fps: 12 as 30 });
  assert.equal(clampedLow.frameCount, 24);
  assert.equal(clampedLow.fps, 30);
  assert.equal(clampedLow.maxQualitySolver, true);

  const clampedHigh = clampBakeSettings({ frameCount: 9999, fps: 60, maxQualitySolver: false });
  assert.equal(clampedHigh.frameCount, 3600);
  assert.equal(clampedHigh.fps, 60);
  assert.equal(clampedHigh.maxQualitySolver, false);

  const extended30s = clampBakeSettings({ frameCount: 900, fps: 30 });
  assert.equal(extended30s.frameCount, 900);
  assert.equal(extended30s.fps, 30);
});

test('buildMaxQualityBakeSolverParams elevates turbo/low solver settings to Max Couture precision while keeping custom physics', () => {
  const turboBase = {
    ...DEFAULT_CLOTH_SOLVER_PARAMS,
    substeps: 3,
    constraintIterations: 1,
    selfCollisionOffsetMm: 4,
    femMembrane: false,
    adaptiveInit: false,
    datCollision: false,
    stretchStiffness: 0.77,
    gravityY: -12.5
  };

  const maxParams = buildMaxQualityBakeSolverParams(turboBase);
  assert.equal(maxParams.substeps, 10);
  assert.equal(maxParams.constraintIterations, 5);
  assert.equal(maxParams.selfCollisionOffsetMm, 8);
  assert.equal(maxParams.femMembrane, true);
  assert.equal(maxParams.adaptiveInit, true);
  assert.equal(maxParams.datCollision, true);
  // Preserves custom user-authored material & environment settings
  assert.equal(maxParams.stretchStiffness, 0.77);
  assert.equal(maxParams.gravityY, -12.5);

  // Never downgrades if user already had higher substeps/iterations
  const ultraCustom = buildMaxQualityBakeSolverParams({
    ...turboBase,
    substeps: 12,
    constraintIterations: 6,
    selfCollisionOffsetMm: 14
  });
  assert.equal(ultraCustom.substeps, 12);
  assert.equal(ultraCustom.constraintIterations, 6);
  assert.equal(ultraCustom.selfCollisionOffsetMm, 14);
});

test('interpolateLoopNormTime smoothly wraps across the 1 -> 0 animation seam', () => {
  const midWrap = interpolateLoopNormTime(0.95, 0.05, 0.5);
  assert.ok(midWrap < 1e-6 || Math.abs(midWrap - 1) < 1e-6, `Expected ~0.0, got ${midWrap}`);

  const quarterWrap = interpolateLoopNormTime(0.9, 0.1, 0.25);
  assert.ok(Math.abs(quarterWrap - 0.95) < 1e-6, `Expected ~0.95, got ${quarterWrap}`);

  const reverseWrap = interpolateLoopNormTime(0.05, 0.95, 0.5);
  assert.ok(reverseWrap < 1e-6 || Math.abs(reverseWrap - 1) < 1e-6);

  const linear = interpolateLoopNormTime(0.2, 0.6, 0.5);
  assert.ok(Math.abs(linear - 0.4) < 1e-6);
});

test('ClothBakeCache records frames, interpolates sub-frames with unit normals, and estimates RAM accurately', () => {
  const cache = new ClothBakeCache();
  cache.beginRecording({
    fps: 30,
    avatarPresetId: 'female-couture',
    avatarMotionClip: 'catwalk-stride',
    poseId: 'CANONICAL_A_POSE'
  });

  const p0 = new Float32Array([0, 0, 0, 1, 2, 3]);
  const n0 = new Float32Array([0, 1, 0, 1, 0, 0]);
  const p1 = new Float32Array([2, 4, 6, 3, 4, 5]);
  const n1 = new Float32Array([1, 0, 0, 0, 1, 0]);

  cache.appendFrame(p0, n0, 0.9, 0.0, 12.5);
  cache.appendFrame(p1, n1, 0.1, 1.0, 15.5);

  // Mutating caller buffers must not corrupt recorded bake frames
  p0[0] = 999;

  assert.equal(cache.getFrameCount(), 2);
  assert.equal(cache.getVertexCount(), 2);
  assert.ok(cache.isCompatibleWithVertexCount(2));
  assert.equal(cache.isCompatibleWithVertexCount(3), false);

  // Exact integer frame lookup
  const exact0 = cache.sampleAtFrameFloat(0, true);
  assert.ok(exact0);
  assert.equal(exact0.positions[0], 0);
  assert.equal(exact0.frameIndex, 0);

  // Midpoint sub-frame interpolation (alpha = 0.5)
  const mid = cache.sampleAtFrameFloat(0.5, true);
  assert.ok(mid);
  assert.ok(Math.abs(mid.positions[0] - 1.0) < 1e-5);
  assert.ok(Math.abs(mid.positions[1] - 2.0) < 1e-5);
  assert.ok(Math.abs(mid.positions[2] - 3.0) < 1e-5);
  // Interpolated normal must be renormalized to unit length (1/sqrt(2), 1/sqrt(2), 0)
  const nLen = Math.hypot(mid.normals[0], mid.normals[1], mid.normals[2]);
  assert.ok(Math.abs(nLen - 1.0) < 1e-5, `Expected unit normal, got length ${nLen}`);
  // Avatar norm time wrapped cleanly across 0.9 -> 0.1 midpoint => ~0.0
  assert.ok(mid.avatarNormTime < 1e-5 || Math.abs(mid.avatarNormTime - 1) < 1e-5);
  assert.ok(Math.abs(mid.walkPhaseRad - 0.5) < 1e-5);

  // Non-loop clamping stays at last frame
  const clampedEnd = cache.sampleAtFrameFloat(10, false);
  assert.ok(clampedEnd);
  assert.equal(clampedEnd.positions[0], 2);

  // Vertex count mismatch guard
  assert.throws(
    () => cache.appendFrame(new Float32Array([0, 0, 0]), new Float32Array([0, 1, 0]), 0, 0, 1),
    /vertex count mismatch/i
  );

  // Summary & memory sizing
  const summary = cache.getSummary('ready', 2);
  assert.equal(summary.memoryBytes, estimateBakeMemoryBytes(2, 2));
  assert.equal(summary.memoryBytes, 2 * 24 * 2);
  assert.equal(summary.avgBakeStepMs, 14.0);
  assert.equal(formatBakeMemorySize(1024 * 1024 * 4.5), '4.5 MB');
  assert.equal(formatBakeMemorySize(2048), '2 KB');
});

test('encodeBakeCacheToMdd writes standard Big-Endian NewTek .mdd header, timestamps, and vertex payload', () => {
  const cache = new ClothBakeCache();
  cache.beginRecording({
    fps: 24,
    avatarPresetId: 'dress-form',
    avatarMotionClip: 'idle',
    poseId: 'CANONICAL_A_POSE'
  });

  // Empty cache throws
  assert.throws(() => encodeBakeCacheToMdd(cache), /empty cloth bake cache/i);

  cache.appendFrame(
    new Float32Array([0.1, 1.2, -0.3, 0.4, 0.5, 0.6]),
    new Float32Array([0, 1, 0, 0, 1, 0]),
    0,
    0,
    5
  );
  cache.appendFrame(
    new Float32Array([0.2, 1.1, -0.4, 0.5, 0.6, 0.7]),
    new Float32Array([0, 1, 0, 0, 1, 0]),
    0.5,
    0.5,
    5
  );

  const buf = encodeBakeCacheToMdd(cache);
  // 8-byte header + 2*4 timestamps + 2*2*3*4 vertex floats = 8 + 8 + 48 = 64 bytes
  assert.equal(buf.byteLength, 64);

  const view = new DataView(buf);
  assert.equal(view.getInt32(0, false), 2); // totalFrames (Big-Endian)
  assert.equal(view.getInt32(4, false), 2); // totalPoints (Big-Endian)
  assert.ok(Math.abs(view.getFloat32(8, false) - 0) < 1e-6); // frame 0 time
  assert.ok(Math.abs(view.getFloat32(12, false) - 1 / 24) < 1e-6); // frame 1 time

  // Frame 0 vertex 0
  assert.ok(Math.abs(view.getFloat32(16, false) - 0.1) < 1e-6);
  assert.ok(Math.abs(view.getFloat32(20, false) - 1.2) < 1e-6);
  assert.ok(Math.abs(view.getFloat32(24, false) - -0.3) < 1e-6);

  // Frame 1 vertex 1 z-coord (last float in file at offset 60)
  assert.ok(Math.abs(view.getFloat32(60, false) - 0.7) < 1e-6);
});
