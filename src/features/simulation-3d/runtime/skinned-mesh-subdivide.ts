/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

export interface SkinnedSubdivisionOptions {
  /**
   * Phong-tessellation curvature smoothing factor in [0..1].
   * 0 = flat midpoint split; 0.55..0.68 = smooth organic human contours while keeping UV seams watertight.
   */
  readonly smoothStrength?: number;
  /** Skip subdivision if source mesh already exceeds this triangle count (prevents over-tessellation). */
  readonly maxSourceTriangles?: number;
}

export interface SkinnedSubdivisionResult {
  readonly geometry: THREE.BufferGeometry;
  readonly subdivided: boolean;
  readonly sourceTriangles: number;
  readonly outputTriangles: number;
}

/**
 * Pure 1-level PN-Curvature-Smoothed 1-to-4 triangle subdivision for rigged Three.js `SkinnedMesh`
 * geometries. Quadruples polygon density cleanly while preserving:
 * - Watertight edge sharing across all triangles
 * - Smooth organic curvature via vertex-normal Phong projection (attenuated automatically at sharp creases)
 * - UVs and multi-material `groups`
 * - Top-4 normalized `skinIndex` / `skinWeight` skeletal skinning weights
 * - Every `morphAttributes.position` (and `morphAttributes.normal`) target 1:1
 */
export function subdivideSkinnedBufferGeometry(
  source: THREE.BufferGeometry,
  options: SkinnedSubdivisionOptions = {}
): SkinnedSubdivisionResult {
  const smoothStrength = Math.max(0, Math.min(0.85, options.smoothStrength ?? 0.58));
  const maxSourceTriangles = options.maxSourceTriangles ?? 26000;

  const posAttr = source.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 3) {
    return { geometry: source, subdivided: false, sourceTriangles: 0, outputTriangles: 0 };
  }

  const srcIndex = source.getIndex();
  const srcTriCount = srcIndex ? Math.floor(srcIndex.count / 3) : Math.floor(posAttr.count / 3);
  if (srcTriCount <= 0 || srcTriCount > maxSourceTriangles) {
    return {
      geometry: source,
      subdivided: false,
      sourceTriangles: srcTriCount,
      outputTriangles: srcTriCount
    };
  }

  const origVertCount = posAttr.count;
  const normAttr = source.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = source.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const uv1Attr = source.getAttribute('uv1') as THREE.BufferAttribute | undefined;
  const skinIndexAttr = source.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const skinWeightAttr = source.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const colorAttr = source.getAttribute('color') as THREE.BufferAttribute | undefined;

  // Read source vertex positions & normals into fast flat arrays
  const srcPos = new Float32Array(origVertCount * 3);
  for (let i = 0; i < origVertCount; i++) {
    srcPos[i * 3] = posAttr.getX(i);
    srcPos[i * 3 + 1] = posAttr.getY(i);
    srcPos[i * 3 + 2] = posAttr.getZ(i);
  }

  const srcNorm = new Float32Array(origVertCount * 3);
  if (normAttr && normAttr.count === origVertCount) {
    for (let i = 0; i < origVertCount; i++) {
      srcNorm[i * 3] = normAttr.getX(i);
      srcNorm[i * 3 + 1] = normAttr.getY(i);
      srcNorm[i * 3 + 2] = normAttr.getZ(i);
    }
  }

  // First pass: discover unique edges and assign deterministic midpoint vertex indices
  const edgeMidpointMap = new Map<string, number>();
  const edgePairs: number[] = []; // flat [u0, v0, u1, v1, ...]
  const newIndices = new Uint32Array(srcTriCount * 12);

  const getOrCreateMidpoint = (u: number, v: number): number => {
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const key = `${lo}_${hi}`;
    const hit = edgeMidpointMap.get(key);
    if (hit !== undefined) return hit;
    const midIdx = origVertCount + (edgePairs.length >> 1);
    edgeMidpointMap.set(key, midIdx);
    edgePairs.push(lo, hi);
    return midIdx;
  };

  for (let t = 0; t < srcTriCount; t++) {
    const i0 = srcIndex ? srcIndex.getX(t * 3) : t * 3;
    const i1 = srcIndex ? srcIndex.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = srcIndex ? srcIndex.getX(t * 3 + 2) : t * 3 + 2;

    const m01 = getOrCreateMidpoint(i0, i1);
    const m12 = getOrCreateMidpoint(i1, i2);
    const m20 = getOrCreateMidpoint(i2, i0);

    const outBase = t * 12;
    // 4 consistently wound child triangles
    newIndices[outBase] = i0;
    newIndices[outBase + 1] = m01;
    newIndices[outBase + 2] = m20;

    newIndices[outBase + 3] = m01;
    newIndices[outBase + 4] = i1;
    newIndices[outBase + 5] = m12;

    newIndices[outBase + 6] = m20;
    newIndices[outBase + 7] = m12;
    newIndices[outBase + 8] = i2;

    newIndices[outBase + 9] = m01;
    newIndices[outBase + 10] = m12;
    newIndices[outBase + 11] = m20;
  }

  const edgeCount = edgePairs.length >> 1;
  const totalVertCount = origVertCount + edgeCount;

  // Build subdivided position & normal buffers with Phong curvature smoothing
  const outPos = new Float32Array(totalVertCount * 3);
  outPos.set(srcPos, 0);

  const outNorm = normAttr ? new Float32Array(totalVertCount * 3) : null;
  if (outNorm) outNorm.set(srcNorm, 0);

  const hasNormals = Boolean(normAttr && normAttr.count === origVertCount);

  for (let e = 0; e < edgeCount; e++) {
    const u = edgePairs[e * 2];
    const v = edgePairs[e * 2 + 1];
    const m = origVertCount + e;

    const ux = srcPos[u * 3];
    const uy = srcPos[u * 3 + 1];
    const uz = srcPos[u * 3 + 2];
    const vx = srcPos[v * 3];
    const vy = srcPos[v * 3 + 1];
    const vz = srcPos[v * 3 + 2];

    let mx = (ux + vx) * 0.5;
    let my = (uy + vy) * 0.5;
    let mz = (uz + vz) * 0.5;

    if (hasNormals && smoothStrength > 0) {
      const nux = srcNorm[u * 3];
      const nuy = srcNorm[u * 3 + 1];
      const nuz = srcNorm[u * 3 + 2];
      const nvx = srcNorm[v * 3];
      const nvy = srcNorm[v * 3 + 1];
      const nvz = srcNorm[v * 3 + 2];

      const nDot = nux * nvx + nuy * nvy + nuz * nvz;
      if (nDot > 0.35) {
        // Attenuate smoothly near sharp creases so eyelids/lips/UV seams never tear
        const creaseGuard = Math.min(1, (nDot - 0.35) / 0.45);
        const alpha = smoothStrength * creaseGuard * 0.5;

        // Tangent-plane projections of linear midpoint at u and v
        const dU = (mx - ux) * nux + (my - uy) * nuy + (mz - uz) * nuz;
        const dV = (mx - vx) * nvx + (my - vy) * nvy + (mz - vz) * nvz;

        const qx = mx - 0.5 * (dU * nux + dV * nvx);
        const qy = my - 0.5 * (dU * nuy + dV * nvy);
        const qz = mz - 0.5 * (dU * nuz + dV * nvz);

        mx = mx + (qx - mx) * alpha;
        my = my + (qy - my) * alpha;
        mz = mz + (qz - mz) * alpha;
      }

      if (outNorm) {
        const nx = nux + nvx;
        const ny = nuy + nvy;
        const nz = nuz + nvz;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        outNorm[m * 3] = nx / nLen;
        outNorm[m * 3 + 1] = ny / nLen;
        outNorm[m * 3 + 2] = nz / nLen;
      }
    }

    outPos[m * 3] = mx;
    outPos[m * 3 + 1] = my;
    outPos[m * 3 + 2] = mz;
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (outNorm) {
    outGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  }

  // Helper for linear interpolation of 2D/3D/4D attributes (uv, uv1, color)
  const interpolateLinearAttr = (attr: THREE.BufferAttribute, attrName: string) => {
    const itemSize = attr.itemSize;
    const arr = new Float32Array(totalVertCount * itemSize);
    for (let i = 0; i < origVertCount; i++) {
      for (let k = 0; k < itemSize; k++) {
        arr[i * itemSize + k] = attr.getComponent(i, k);
      }
    }
    for (let e = 0; e < edgeCount; e++) {
      const u = edgePairs[e * 2];
      const v = edgePairs[e * 2 + 1];
      const m = origVertCount + e;
      for (let k = 0; k < itemSize; k++) {
        arr[m * itemSize + k] = (arr[u * itemSize + k] + arr[v * itemSize + k]) * 0.5;
      }
    }
    outGeo.setAttribute(attrName, new THREE.BufferAttribute(arr, itemSize, attr.normalized));
  };

  if (uvAttr && uvAttr.count === origVertCount) interpolateLinearAttr(uvAttr, 'uv');
  if (uv1Attr && uv1Attr.count === origVertCount) interpolateLinearAttr(uv1Attr, 'uv1');
  if (colorAttr && colorAttr.count === origVertCount) interpolateLinearAttr(colorAttr, 'color');

  // Skinning weights: merge up to 8 bone influences from (u, v), keep top 4, re-normalize to 1.0
  if (
    skinIndexAttr &&
    skinWeightAttr &&
    skinIndexAttr.count === origVertCount &&
    skinWeightAttr.count === origVertCount
  ) {
    const outSkinIdx = new Uint16Array(totalVertCount * 4);
    const outSkinW = new Float32Array(totalVertCount * 4);

    for (let i = 0; i < origVertCount; i++) {
      outSkinIdx[i * 4] = Math.round(skinIndexAttr.getX(i));
      outSkinIdx[i * 4 + 1] = Math.round(skinIndexAttr.getY(i));
      outSkinIdx[i * 4 + 2] = Math.round(skinIndexAttr.getZ(i));
      outSkinIdx[i * 4 + 3] = Math.round(skinIndexAttr.getW(i));

      outSkinW[i * 4] = skinWeightAttr.getX(i);
      outSkinW[i * 4 + 1] = skinWeightAttr.getY(i);
      outSkinW[i * 4 + 2] = skinWeightAttr.getZ(i);
      outSkinW[i * 4 + 3] = skinWeightAttr.getW(i);
    }

    const candIdx = new Int32Array(8);
    const candW = new Float32Array(8);

    for (let e = 0; e < edgeCount; e++) {
      const u = edgePairs[e * 2];
      const v = edgePairs[e * 2 + 1];
      const m = origVertCount + e;

      let count = 0;
      const addBoneWeight = (bIdx: number, w: number) => {
        if (w <= 1e-6) return;
        for (let c = 0; c < count; c++) {
          if (candIdx[c] === bIdx) {
            candW[c] += w;
            return;
          }
        }
        candIdx[count] = bIdx;
        candW[count] = w;
        count++;
      };

      for (let k = 0; k < 4; k++) {
        addBoneWeight(outSkinIdx[u * 4 + k], outSkinW[u * 4 + k] * 0.5);
        addBoneWeight(outSkinIdx[v * 4 + k], outSkinW[v * 4 + k] * 0.5);
      }

      // Selection sort top 4 influences
      const take = Math.min(4, count);
      for (let s = 0; s < take; s++) {
        let best = s;
        for (let j = s + 1; j < count; j++) {
          if (candW[j] > candW[best]) best = j;
        }
        if (best !== s) {
          const ti = candIdx[s];
          candIdx[s] = candIdx[best];
          candIdx[best] = ti;
          const tw = candW[s];
          candW[s] = candW[best];
          candW[best] = tw;
        }
      }

      let wSum = 0;
      for (let k = 0; k < take; k++) wSum += candW[k];
      if (wSum <= 1e-6) {
        outSkinIdx[m * 4] = outSkinIdx[u * 4];
        outSkinW[m * 4] = 1;
      } else {
        const inv = 1 / wSum;
        for (let k = 0; k < take; k++) {
          outSkinIdx[m * 4 + k] = candIdx[k];
          outSkinW[m * 4 + k] = candW[k] * inv;
        }
      }
    }

    outGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(outSkinIdx, 4));
    outGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outSkinW, 4));
  }

  // Remap index buffer & material groups (each source triangle becomes 4 child triangles)
  outGeo.setIndex(new THREE.BufferAttribute(newIndices, 1));
  if (source.groups.length > 0) {
    for (const g of source.groups) {
      outGeo.addGroup(g.start * 4, g.count * 4, g.materialIndex);
    }
  }

  // Recompute smooth high-poly vertex normals so curved anatomical lighting is silky smooth
  outGeo.computeVertexNormals();
  const baseNormAttr = outGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;

  // Subdivide every morph target attribute (position, normal, color) cleanly 1:1 with
  // 1-pass Laplacian relaxation on newly inserted midpoints so bouncing & anatomical morphs
  // stay silky high-poly instead of flat-faceted!
  outGeo.morphTargetsRelative = source.morphTargetsRelative;
  const morphKeys: readonly ('position' | 'normal' | 'color')[] = ['position', 'normal', 'color'];
  const smoothPosDeltas: THREE.BufferAttribute[] = [];

  for (const attrName of morphKeys) {
    const srcTargets = source.morphAttributes[attrName];
    if (!srcTargets || srcTargets.length === 0) continue;
    const nextTargets: THREE.BufferAttribute[] = [];
    for (let t = 0; t < srcTargets.length; t++) {
      const mAttr = srcTargets[t] as THREE.BufferAttribute;
      const itemSize = mAttr.itemSize;
      const arr = new Float32Array(totalVertCount * itemSize);
      for (let i = 0; i < origVertCount; i++) {
        for (let k = 0; k < itemSize; k++) {
          arr[i * itemSize + k] = mAttr.getComponent(i, k);
        }
      }
      for (let e = 0; e < edgeCount; e++) {
        const u = edgePairs[e * 2];
        const v = edgePairs[e * 2 + 1];
        const m = origVertCount + e;
        for (let k = 0; k < itemSize; k++) {
          arr[m * itemSize + k] = (arr[u * itemSize + k] + arr[v * itemSize + k]) * 0.5;
        }
      }

      // Smooth morph position deltas across the 4x child triangles so curved regions
      // (especially native dyn_breast_* and bust/hip morphs) stay C1 smooth at high-poly density!
      if (attrName === 'position' && itemSize === 3) {
        let hasNonZero = false;
        for (let i = 0; i < origVertCount * 3; i++) {
          if (Math.abs(arr[i]) > 1e-6) {
            hasNonZero = true;
            break;
          }
        }
        if (hasNonZero) {
          const sum = new Float32Array(totalVertCount * 3);
          const cnt = new Uint16Array(totalVertCount);
          const triLen = newIndices.length;
          for (let ti = 0; ti < triLen; ti += 3) {
            const a = newIndices[ti];
            const b = newIndices[ti + 1];
            const c = newIndices[ti + 2];
            const a3 = a * 3;
            const b3 = b * 3;
            const c3 = c * 3;
            sum[a3] += arr[b3] + arr[c3];
            sum[a3 + 1] += arr[b3 + 1] + arr[c3 + 1];
            sum[a3 + 2] += arr[b3 + 2] + arr[c3 + 2];
            cnt[a] += 2;
            sum[b3] += arr[a3] + arr[c3];
            sum[b3 + 1] += arr[a3 + 1] + arr[c3 + 1];
            sum[b3 + 2] += arr[a3 + 2] + arr[c3 + 2];
            cnt[b] += 2;
            sum[c3] += arr[a3] + arr[b3];
            sum[c3 + 1] += arr[a3 + 1] + arr[b3 + 1];
            sum[c3 + 2] += arr[a3 + 2] + arr[b3 + 2];
            cnt[c] += 2;
          }
          // Gentle Taubin-style smoothing (0.45 blend) removes triangular creasing without shrinking volume
          for (let i = 0; i < totalVertCount; i++) {
            const c = cnt[i];
            if (c === 0) continue;
            const invC = 1 / c;
            const i3 = i * 3;
            const blend = i >= origVertCount ? 0.55 : 0.32;
            arr[i3] = arr[i3] * (1 - blend) + sum[i3] * invC * blend;
            arr[i3 + 1] = arr[i3 + 1] * (1 - blend) + sum[i3 + 1] * invC * blend;
            arr[i3 + 2] = arr[i3 + 2] * (1 - blend) + sum[i3 + 2] * invC * blend;
          }
        }
      }

      const nextAttr = new THREE.BufferAttribute(arr, itemSize, mAttr.normalized);
      nextAttr.name = mAttr.name;
      nextTargets.push(nextAttr);
      if (attrName === 'position') {
        smoothPosDeltas.push(nextAttr);
      }
    }
    outGeo.morphAttributes[attrName] = nextTargets;
  }

  // If normal morph targets exist alongside smoothed position morph targets,
  // normalize any interpolated normal deltas cleanly against high-poly base normals
  if (baseNormAttr && outGeo.morphAttributes.normal && smoothPosDeltas.length > 0) {
    const nTargets = outGeo.morphAttributes.normal as THREE.BufferAttribute[];
    for (let t = 0; t < nTargets.length && t < smoothPosDeltas.length; t++) {
      const nAttr = nTargets[t];
      const name = (nAttr.name || smoothPosDeltas[t].name || '').toLowerCase();
      if (!name.startsWith('dyn_')) continue;
      // Compute true smooth high-poly normal deltas for dynamic bounce targets
      const pDelta = smoothPosDeltas[t].array as Float32Array;
      const nOut = nAttr.array as Float32Array;
      const acc = new Float32Array(totalVertCount * 3);
      const isRel = Boolean(outGeo.morphTargetsRelative);
      const triLen = newIndices.length;
      for (let ti = 0; ti < triLen; ti += 3) {
        const a = newIndices[ti];
        const b = newIndices[ti + 1];
        const c = newIndices[ti + 2];
        const a3 = a * 3;
        const b3 = b * 3;
        const c3 = c * 3;
        const ax = isRel ? outPos[a3] + pDelta[a3] : pDelta[a3];
        const ay = isRel ? outPos[a3 + 1] + pDelta[a3 + 1] : pDelta[a3 + 1];
        const az = isRel ? outPos[a3 + 2] + pDelta[a3 + 2] : pDelta[a3 + 2];
        const bx = isRel ? outPos[b3] + pDelta[b3] : pDelta[b3];
        const by = isRel ? outPos[b3 + 1] + pDelta[b3 + 1] : pDelta[b3 + 1];
        const bz = isRel ? outPos[b3 + 2] + pDelta[b3 + 2] : pDelta[b3 + 2];
        const cx = isRel ? outPos[c3] + pDelta[c3] : pDelta[c3];
        const cy = isRel ? outPos[c3 + 1] + pDelta[c3 + 1] : pDelta[c3 + 1];
        const cz = isRel ? outPos[c3 + 2] + pDelta[c3 + 2] : pDelta[c3 + 2];
        const e1x = bx - ax;
        const e1y = by - ay;
        const e1z = bz - az;
        const e2x = cx - ax;
        const e2y = cy - ay;
        const e2z = cz - az;
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        acc[a3] += nx;
        acc[a3 + 1] += ny;
        acc[a3 + 2] += nz;
        acc[b3] += nx;
        acc[b3 + 1] += ny;
        acc[b3 + 2] += nz;
        acc[c3] += nx;
        acc[c3 + 1] += ny;
        acc[c3 + 2] += nz;
      }
      const baseN = baseNormAttr.array as Float32Array;
      for (let i = 0; i < totalVertCount; i++) {
        const i3 = i * 3;
        const nx = acc[i3];
        const ny = acc[i3 + 1];
        const nz = acc[i3 + 2];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) {
          const inv = 1 / len;
          if (isRel) {
            nOut[i3] = nx * inv - baseN[i3];
            nOut[i3 + 1] = ny * inv - baseN[i3 + 1];
            nOut[i3 + 2] = nz * inv - baseN[i3 + 2];
          } else {
            nOut[i3] = nx * inv;
            nOut[i3 + 1] = ny * inv;
            nOut[i3 + 2] = nz * inv;
          }
        }
      }
      nAttr.needsUpdate = true;
    }
  }

  outGeo.computeBoundingBox();
  outGeo.computeBoundingSphere();

  return {
    geometry: outGeo,
    subdivided: true,
    sourceTriangles: srcTriCount,
    outputTriangles: srcTriCount * 4
  };
}
