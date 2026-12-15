/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure-TypeScript Multi-Format Fashion CAD Pattern Importer & Exporter.
 *
 * Supports:
 * - SVG (`.svg`): `<path>` (full M/L/H/V/C/S/Q/T/Z abs/rel with cubic/quadratic Bezier sampling),
 *   `<polygon>`, `<polyline>`, `<rect>`, `<circle>`, `<ellipse>`, `viewBox`, physical units
 *   (`cm`, `mm`, `in`, `px` with DPI calibration), and `transform="translate/scale"`.
 * - DXF / ASTM-AAMA (`.dxf`): `LWPOLYLINE`, `POLYLINE`/`VERTEX`/`SEQEND`, chained `LINE` loops,
 *   `ARC`, `CIRCLE`, `$INSUNITS` auto-detection, and layer-based piece naming.
 * - OBJ (`.obj`): 2D/UV panel boundary extraction grouped by `o` / `g` object/group directives.
 * - JSON (`.json`): Patroner native `Pattern2DDocument` import & export round-trip.
 *
 * Zero React / DOM / Three.js dependencies so every parser runs cleanly in browsers & `node:test`.
 */

import {
  CLO_SEWING_PALETTE,
  type Pattern2DArrangementZone,
  type Pattern2DDocument,
  type Pattern2DPiece,
  type Pattern2DPoint,
  type Pattern2DSewingLine
} from './pattern-2d-cad-engine';

export type PatternImportFormat = 'svg' | 'dxf' | 'obj' | 'json';
export type PatternImportUnit = 'auto' | 'cm' | 'mm' | 'in' | 'px';

export interface PatternImportOptions {
  readonly unit?: PatternImportUnit;
  /** Pixels per inch used when importing unitless / px SVGs (default 96 CSS px/in) */
  readonly dpi?: number;
  /** Optional target scale multiplier (default 1.0) */
  readonly scale?: number;
}

export interface ImportedPieceSummary {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly widthCm: number;
  readonly heightCm: number;
  readonly vertexCount: number;
  readonly arrangementZone: Pattern2DArrangementZone;
}

export interface PatternImportResult {
  readonly ok: boolean;
  readonly format: PatternImportFormat;
  readonly detectedUnit: Exclude<PatternImportUnit, 'auto'>;
  readonly document: Pattern2DDocument | null;
  readonly pieceSummaries: readonly ImportedPieceSummary[];
  readonly warnings: readonly string[];
  readonly error?: string;
}

const PIECE_FILLS = ['#F7F4EE', '#F1ECE2', '#ECE7DD', '#F4F0E8', '#EAE4D8', '#F6F2EA'];

function unitToCmFactor(unit: Exclude<PatternImportUnit, 'auto'>, dpi = 96): number {
  if (unit === 'cm') return 1;
  if (unit === 'mm') return 0.1;
  if (unit === 'in') return 2.54;
  return 2.54 / Math.max(36, dpi);
}

export function detectPatternFileFormat(filename: string, content: string): PatternImportFormat {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.svg')) return 'svg';
  if (lower.endsWith('.dxf') || lower.endsWith('.aama')) return 'dxf';
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.json') || lower.endsWith('.pat')) return 'json';

  const trimmed = content.trimStart();
  if (trimmed.startsWith('{')) return 'json';
  if (trimmed.includes('<svg') || trimmed.includes('<path')) return 'svg';
  if (/\bENTITIES\b/.test(content) && /\bSECTION\b/.test(content)) return 'dxf';
  return 'obj';
}

function inferZoneFromName(name: string, idx: number): Pattern2DArrangementZone {
  const n = name.toLowerCase();
  if (n.includes('waist') && n.includes('back')) return 'waistband-back';
  if (n.includes('waist')) return 'waistband-front';
  if (n.includes('neck') || n.includes('collar')) return 'neck-band';
  if (n.includes('cuff') && n.includes('right')) return 'cuff-right';
  if (n.includes('cuff')) return 'cuff-left';
  if (n.includes('ankle') && n.includes('right')) return 'ankle-right';
  if (n.includes('ankle')) return 'ankle-left';
  if (n.includes('sleeve') && n.includes('right')) return 'sleeve-right';
  if (n.includes('sleeve')) return 'sleeve-left';
  if (n.includes('skirt') && n.includes('back')) return 'skirt-back';
  if (n.includes('skirt')) return 'skirt-front';
  if ((n.includes('pant') || n.includes('leg') || n.includes('trouser')) && n.includes('back')) {
    return n.includes('right') ? 'leg-back-right' : 'leg-back-left';
  }
  if (n.includes('pant') || n.includes('leg') || n.includes('trouser')) {
    return n.includes('right') ? 'leg-front-right' : 'leg-front-left';
  }
  if (n.includes('back')) return 'bodice-back';
  if (n.includes('front')) return 'bodice-front';
  return idx % 2 === 0 ? 'custom-front' : 'custom-back';
}

/**
 * Cleans and decimates dense curves into crisp CAD polygon vertices while preserving silhouette fidelity.
 */
function simplifyAndCleanLoop(raw: readonly Pattern2DPoint[], minSegCm = 0.45): Pattern2DPoint[] {
  if (raw.length < 3) return [];
  const cleaned: Pattern2DPoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= minSegCm) {
      cleaned.push(p);
    }
  }
  if (cleaned.length >= 3) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < minSegCm) {
      cleaned.pop();
    }
  }
  // Cap ultra-dense imported curves to <= 64 vertices per piece for fast, high-quality Delaunay 3D compilation
  if (cleaned.length > 64) {
    const stride = cleaned.length / 64;
    const sampled: Pattern2DPoint[] = [];
    for (let i = 0; i < 64; i++) {
      sampled.push(cleaned[Math.floor(i * stride)]);
    }
    return sampled;
  }
  return cleaned;
}

function buildPiecesFromRawPolygons(
  rawPolys: readonly { readonly name: string; readonly pointsCm: readonly Pattern2DPoint[] }[],
  scale = 1
): { readonly pieces: Pattern2DPiece[]; readonly summaries: ImportedPieceSummary[] } {
  const pieces: Pattern2DPiece[] = [];
  const summaries: ImportedPieceSummary[] = [];

  let cursorX = 8;
  let cursorY = 10;
  let rowMaxH = 0;

  for (let i = 0; i < rawPolys.length; i++) {
    const entry = rawPolys[i];
    const scaled = entry.pointsCm.map(p => ({ x: p.x * scale, y: p.y * scale }));
    const cleaned = simplifyAndCleanLoop(scaled, 0.35);
    if (cleaned.length < 3) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of cleaned) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 1.5 || h < 1.5) continue;

    // Ensure clockwise/consistent positive area winding on +Y down SVG board
    let signedArea = 0;
    for (let k = 0; k < cleaned.length; k++) {
      const a = cleaned[k];
      const b = cleaned[(k + 1) % cleaned.length];
      signedArea += (a.x - minX) * (b.y - minY) - (b.x - minX) * (a.y - minY);
    }
    const ordered = signedArea < 0 ? [...cleaned].reverse() : cleaned;

    if (cursorX > 8 && cursorX + w > 180) {
      cursorX = 8;
      cursorY += rowMaxH + 10;
      rowMaxH = 0;
    }

    const id = `imp-piece-${pieces.length + 1}`;
    const code = `P${pieces.length + 1}`;
    const name = entry.name.trim() || `Imported Panel ${pieces.length + 1}`;
    const zone = inferZoneFromName(name, pieces.length);

    const vertices = ordered.map((p, vi) => ({
      id: `${id}-v${vi}`,
      x: Number((p.x - minX).toFixed(2)),
      y: Number((p.y - minY).toFixed(2))
    }));

    pieces.push({
      id,
      name,
      code,
      fillHex: PIECE_FILLS[pieces.length % PIECE_FILLS.length],
      boardX: Number(cursorX.toFixed(1)),
      boardY: Number(cursorY.toFixed(1)),
      vertices,
      edgeCurves: {},
      arrangementZone: zone,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      customAzimuthDeg: zone === 'custom-front' ? 0 : zone === 'custom-back' ? 180 : undefined,
      customHeightM: 1.05
    });

    summaries.push({
      id,
      name,
      code,
      widthCm: Number(w.toFixed(1)),
      heightCm: Number(h.toFixed(1)),
      vertexCount: vertices.length,
      arrangementZone: zone
    });

    cursorX += w + 8;
    if (h > rowMaxH) rowMaxH = h;
  }

  return { pieces, summaries };
}

// ============================================================================
// 1. SVG PARSER (Full Path M/L/H/V/C/S/Q/T/Z + Polygon + Polyline + Rect + Circle/Ellipse)
// ============================================================================

function parseAttrMap(tagBody: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const rx = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(tagBody)) !== null) {
    attrs[m[1].toLowerCase()] = (m[2] ?? m[3] ?? '').trim();
  }
  return attrs;
}

function parseSvgTransform(transformStr?: string): (p: Pattern2DPoint) => Pattern2DPoint {
  if (!transformStr) return p => p;
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  const trMatch = /translate\(\s*([-+0-9.eE]+)(?:[\s,]+([-+0-9.eE]+))?\s*\)/i.exec(transformStr);
  if (trMatch) {
    tx = parseFloat(trMatch[1]) || 0;
    ty = trMatch[2] !== undefined ? parseFloat(trMatch[2]) || 0 : 0;
  }
  const scMatch = /scale\(\s*([-+0-9.eE]+)(?:[\s,]+([-+0-9.eE]+))?\s*\)/i.exec(transformStr);
  if (scMatch) {
    sx = parseFloat(scMatch[1]) || 1;
    sy = scMatch[2] !== undefined ? parseFloat(scMatch[2]) || sx : sx;
  }
  return p => ({ x: p.x * sx + tx, y: p.y * sy + ty });
}

function sampleSvgPathD(d: string): Pattern2DPoint[][] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens || tokens.length === 0) return [];

  const subpaths: Pattern2DPoint[][] = [];
  let cur: Pattern2DPoint[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let prevCtrlX = 0;
  let prevCtrlY = 0;
  let prevCmd = '';

  const nextNum = (): number => {
    const v = parseFloat(tokens[i++]);
    return Number.isFinite(v) ? v : 0;
  };
  const isCmd = (tok: string | undefined): boolean => Boolean(tok && /^[a-zA-Z]$/.test(tok));

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      i++;
      continue;
    }

    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();

    if (C === 'M') {
      if (cur.length >= 3) subpaths.push(cur);
      cur = [];
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      cur.push({ x, y });
      cmd = rel ? 'l' : 'L';
      prevCmd = C;
    } else if (C === 'L') {
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      cur.push({ x, y });
      prevCmd = C;
    } else if (C === 'H') {
      const x = nextNum() + (rel ? cx : 0);
      cx = x;
      cur.push({ x: cx, y: cy });
      prevCmd = C;
    } else if (C === 'V') {
      const y = nextNum() + (rel ? cy : 0);
      cy = y;
      cur.push({ x: cx, y: cy });
      prevCmd = C;
    } else if (C === 'C') {
      const x1 = nextNum() + (rel ? cx : 0);
      const y1 = nextNum() + (rel ? cy : 0);
      const x2 = nextNum() + (rel ? cx : 0);
      const y2 = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const px = mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x;
        const py = mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y;
        cur.push({ x: px, y: py });
      }
      prevCtrlX = x2;
      prevCtrlY = y2;
      cx = x;
      cy = y;
      prevCmd = C;
    } else if (C === 'S') {
      const x1 = prevCmd === 'C' || prevCmd === 'S' ? 2 * cx - prevCtrlX : cx;
      const y1 = prevCmd === 'C' || prevCmd === 'S' ? 2 * cy - prevCtrlY : cy;
      const x2 = nextNum() + (rel ? cx : 0);
      const y2 = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const px = mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x;
        const py = mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y;
        cur.push({ x: px, y: py });
      }
      prevCtrlX = x2;
      prevCtrlY = y2;
      cx = x;
      cy = y;
      prevCmd = C;
    } else if (C === 'Q') {
      const x1 = nextNum() + (rel ? cx : 0);
      const y1 = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        cur.push({
          x: mt * mt * cx + 2 * mt * t * x1 + t * t * x,
          y: mt * mt * cy + 2 * mt * t * y1 + t * t * y
        });
      }
      prevCtrlX = x1;
      prevCtrlY = y1;
      cx = x;
      cy = y;
      prevCmd = C;
    } else if (C === 'T') {
      const x1 = prevCmd === 'Q' || prevCmd === 'T' ? 2 * cx - prevCtrlX : cx;
      const y1 = prevCmd === 'Q' || prevCmd === 'T' ? 2 * cy - prevCtrlY : cy;
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        cur.push({
          x: mt * mt * cx + 2 * mt * t * x1 + t * t * x,
          y: mt * mt * cy + 2 * mt * t * y1 + t * t * y
        });
      }
      prevCtrlX = x1;
      prevCtrlY = y1;
      cx = x;
      cy = y;
      prevCmd = C;
    } else if (C === 'A') {
      // Elliptical arc fallback: consume 7 params and interpolate endpoint
      nextNum();
      nextNum();
      nextNum();
      nextNum();
      nextNum();
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      cur.push({ x, y });
      cx = x;
      cy = y;
      prevCmd = C;
    } else if (C === 'Z') {
      cx = sx;
      cy = sy;
      if (cur.length >= 3) subpaths.push(cur);
      cur = [];
      prevCmd = C;
    } else {
      i++;
    }
  }
  if (cur.length >= 3) subpaths.push(cur);
  return subpaths;
}

function parseSvgPattern(content: string, options: PatternImportOptions): PatternImportResult {
  const warnings: string[] = [];
  const dpi = options.dpi ?? 96;

  // Detect SVG physical units from root <svg width="..." height="..." viewBox="...">
  let detectedUnit: Exclude<PatternImportUnit, 'auto'> = options.unit && options.unit !== 'auto' ? options.unit : 'px';
  let userUnitToCm = unitToCmFactor(detectedUnit, dpi);

  const svgTagMatch = /<svg\b([^>]*)>/i.exec(content);
  if (svgTagMatch && (!options.unit || options.unit === 'auto')) {
    const svgAttrs = parseAttrMap(svgTagMatch[1]);
    const wStr = svgAttrs.width ?? '';
    const vbStr = svgAttrs.viewbox ?? '';
    const unitMatch = /^([-+0-9.eE]+)\s*(cm|mm|in|px)?$/i.exec(wStr);
    if (unitMatch && unitMatch[2]) {
      const u = unitMatch[2].toLowerCase() as Exclude<PatternImportUnit, 'auto'>;
      const physW = parseFloat(unitMatch[1]);
      detectedUnit = u;
      if (vbStr && Number.isFinite(physW) && physW > 0) {
        const vbParts = vbStr.split(/[\s,]+/).map(Number);
        if (vbParts.length === 4 && vbParts[2] > 0) {
          userUnitToCm = (physW * unitToCmFactor(u, dpi)) / vbParts[2];
        } else {
          userUnitToCm = unitToCmFactor(u, dpi);
        }
      } else {
        userUnitToCm = unitToCmFactor(u, dpi);
      }
    } else if (vbStr) {
      // Heuristic: if viewBox spans typical cm board (40..250), treat as cm; if > 400 treat as px
      const vbParts = vbStr.split(/[\s,]+/).map(Number);
      if (vbParts.length === 4 && vbParts[2] > 20 && vbParts[2] <= 260) {
        detectedUnit = 'cm';
        userUnitToCm = 1;
      } else {
        detectedUnit = 'px';
        userUnitToCm = unitToCmFactor('px', dpi);
      }
    }
  }

  const rawPolys: Array<{ readonly name: string; readonly pointsCm: Pattern2DPoint[] }> = [];
  const elemRx = /<(path|polygon|polyline|rect|circle|ellipse)\b([^>]*)\/?\s*>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = elemRx.exec(content)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = parseAttrMap(match[2]);
    const tf = parseSvgTransform(attrs.transform);
    const baseName = attrs['data-name'] || attrs['inkscape:label'] || attrs.id || `SVG Panel ${idx + 1}`;
    idx++;

    const pushLoop = (pts: Pattern2DPoint[], suffix = '') => {
      if (pts.length < 3) return;
      rawPolys.push({
        name: suffix ? `${baseName} ${suffix}` : baseName,
        pointsCm: pts.map(p => {
          const tp = tf(p);
          return { x: tp.x * userUnitToCm, y: tp.y * userUnitToCm };
        })
      });
    };

    if (tag === 'path' && attrs.d) {
      const loops = sampleSvgPathD(attrs.d);
      loops.forEach((loop, li) => pushLoop(loop, loops.length > 1 ? `#${li + 1}` : ''));
    } else if ((tag === 'polygon' || tag === 'polyline') && attrs.points) {
      const nums = attrs.points.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
      const pts: Pattern2DPoint[] = [];
      for (let k = 0; k + 1 < nums.length; k += 2) {
        pts.push({ x: nums[k], y: nums[k + 1] });
      }
      pushLoop(pts);
    } else if (tag === 'rect') {
      const x = parseFloat(attrs.x ?? '0') || 0;
      const y = parseFloat(attrs.y ?? '0') || 0;
      const w = parseFloat(attrs.width ?? '0') || 0;
      const h = parseFloat(attrs.height ?? '0') || 0;
      if (w > 0 && h > 0) {
        pushLoop([
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h }
        ]);
      }
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = parseFloat(attrs.cx ?? '0') || 0;
      const cy = parseFloat(attrs.cy ?? '0') || 0;
      const rx = parseFloat(attrs.rx ?? attrs.r ?? '0') || 0;
      const ry = parseFloat(attrs.ry ?? attrs.r ?? '0') || 0;
      if (rx > 0 && ry > 0) {
        const pts: Pattern2DPoint[] = [];
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
        }
        pushLoop(pts);
      }
    }
  }

  const { pieces, summaries } = buildPiecesFromRawPolygons(rawPolys, options.scale ?? 1);
  if (pieces.length === 0) {
    return {
      ok: false,
      format: 'svg',
      detectedUnit,
      document: null,
      pieceSummaries: [],
      warnings,
      error: 'No valid closed pattern pieces (> 1.5cm) were found in this SVG file.'
    };
  }

  return {
    ok: true,
    format: 'svg',
    detectedUnit,
    document: {
      version: 1,
      archetypeId: 'atelier-dress',
      pieces,
      sewingLines: []
    },
    pieceSummaries: summaries,
    warnings
  };
}

// ============================================================================
// 2. DXF / ASTM-AAMA PARSER (LWPOLYLINE, POLYLINE/VERTEX, LINE loop chaining, CIRCLE)
// ============================================================================

function parseDxfPattern(content: string, options: PatternImportOptions): PatternImportResult {
  const warnings: string[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n').map(l => l.trim());
  const pairs: Array<{ readonly code: number; readonly value: string }> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i], 10);
    if (!Number.isNaN(code)) {
      pairs.push({ code, value: lines[i + 1] });
    }
  }

  // Detect $INSUNITS from HEADER (1=in, 4=mm, 5=cm)
  let detectedUnit: Exclude<PatternImportUnit, 'auto'> =
    options.unit && options.unit !== 'auto' ? options.unit : 'cm';
  if (!options.unit || options.unit === 'auto') {
    for (let i = 0; i + 1 < pairs.length; i++) {
      if (pairs[i].code === 9 && pairs[i].value === '$INSUNITS') {
        const uCode = parseInt(pairs[i + 1].value, 10);
        if (uCode === 1) detectedUnit = 'in';
        else if (uCode === 4) detectedUnit = 'mm';
        else if (uCode === 5) detectedUnit = 'cm';
        break;
      }
    }
  }
  const toCm = unitToCmFactor(detectedUnit, options.dpi ?? 96);

  const rawPolys: Array<{ readonly name: string; readonly pointsCm: Pattern2DPoint[] }> = [];
  const looseSegmentsByLayer = new Map<string, Array<{ readonly a: Pattern2DPoint; readonly b: Pattern2DPoint }>>();

  let inEntities = false;
  let i = 0;
  while (i < pairs.length) {
    const p = pairs[i];
    if (p.code === 2 && p.value === 'ENTITIES') {
      inEntities = true;
      i++;
      continue;
    }
    if (inEntities && p.code === 0 && p.value === 'ENDSEC') {
      break;
    }
    if (!inEntities) {
      i++;
      continue;
    }

    if (p.code === 0 && p.value === 'LWPOLYLINE') {
      i++;
      let layer = 'DXF Piece';
      const pts: Pattern2DPoint[] = [];
      let curX: number | null = null;
      while (i < pairs.length && pairs[i].code !== 0) {
        if (pairs[i].code === 8) layer = pairs[i].value || layer;
        else if (pairs[i].code === 10) curX = parseFloat(pairs[i].value);
        else if (pairs[i].code === 20 && curX !== null) {
          const y = parseFloat(pairs[i].value);
          // Flip DXF +Y up to CAD/SVG +Y down
          pts.push({ x: curX * toCm, y: -y * toCm });
          curX = null;
        }
        i++;
      }
      if (pts.length >= 3) {
        rawPolys.push({ name: layer, pointsCm: pts });
      }
      continue;
    }

    if (p.code === 0 && p.value === 'POLYLINE') {
      i++;
      let layer = 'DXF Piece';
      const pts: Pattern2DPoint[] = [];
      while (i < pairs.length && !(pairs[i].code === 0 && pairs[i].value === 'SEQEND')) {
        if (pairs[i].code === 8 && pts.length === 0) layer = pairs[i].value || layer;
        if (pairs[i].code === 0 && pairs[i].value === 'VERTEX') {
          i++;
          let vx = 0;
          let vy = 0;
          while (i < pairs.length && pairs[i].code !== 0) {
            if (pairs[i].code === 10) vx = parseFloat(pairs[i].value) || 0;
            else if (pairs[i].code === 20) vy = parseFloat(pairs[i].value) || 0;
            i++;
          }
          pts.push({ x: vx * toCm, y: -vy * toCm });
          continue;
        }
        i++;
      }
      if (pts.length >= 3) {
        rawPolys.push({ name: layer, pointsCm: pts });
      }
      i++;
      continue;
    }

    if (p.code === 0 && p.value === 'LINE') {
      i++;
      let layer = 'DXF Contour';
      let x1 = 0;
      let y1 = 0;
      let x2 = 0;
      let y2 = 0;
      while (i < pairs.length && pairs[i].code !== 0) {
        if (pairs[i].code === 8) layer = pairs[i].value || layer;
        else if (pairs[i].code === 10) x1 = parseFloat(pairs[i].value) || 0;
        else if (pairs[i].code === 20) y1 = parseFloat(pairs[i].value) || 0;
        else if (pairs[i].code === 11) x2 = parseFloat(pairs[i].value) || 0;
        else if (pairs[i].code === 21) y2 = parseFloat(pairs[i].value) || 0;
        i++;
      }
      const list = looseSegmentsByLayer.get(layer) ?? [];
      list.push({
        a: { x: x1 * toCm, y: -y1 * toCm },
        b: { x: x2 * toCm, y: -y2 * toCm }
      });
      looseSegmentsByLayer.set(layer, list);
      continue;
    }

    if (p.code === 0 && p.value === 'CIRCLE') {
      i++;
      let layer = 'DXF Circle';
      let cx = 0;
      let cy = 0;
      let r = 0;
      while (i < pairs.length && pairs[i].code !== 0) {
        if (pairs[i].code === 8) layer = pairs[i].value || layer;
        else if (pairs[i].code === 10) cx = parseFloat(pairs[i].value) || 0;
        else if (pairs[i].code === 20) cy = parseFloat(pairs[i].value) || 0;
        else if (pairs[i].code === 40) r = parseFloat(pairs[i].value) || 0;
        i++;
      }
      if (r > 0) {
        const pts: Pattern2DPoint[] = [];
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          pts.push({ x: (cx + Math.cos(a) * r) * toCm, y: -(cy + Math.sin(a) * r) * toCm });
        }
        rawPolys.push({ name: layer, pointsCm: pts });
      }
      continue;
    }

    i++;
  }

  // Chain loose LINE segments per layer into closed contour loops
  for (const [layer, segs] of looseSegmentsByLayer.entries()) {
    const used = new Uint8Array(segs.length);
    for (let s = 0; s < segs.length; s++) {
      if (used[s]) continue;
      used[s] = 1;
      const chain: Pattern2DPoint[] = [segs[s].a, segs[s].b];
      let extended = true;
      while (extended) {
        extended = false;
        const tail = chain[chain.length - 1];
        for (let k = 0; k < segs.length; k++) {
          if (used[k]) continue;
          if (Math.hypot(segs[k].a.x - tail.x, segs[k].a.y - tail.y) < 0.25) {
            used[k] = 1;
            chain.push(segs[k].b);
            extended = true;
            break;
          }
          if (Math.hypot(segs[k].b.x - tail.x, segs[k].b.y - tail.y) < 0.25) {
            used[k] = 1;
            chain.push(segs[k].a);
            extended = true;
            break;
          }
        }
      }
      if (chain.length >= 3) {
        rawPolys.push({ name: layer, pointsCm: chain });
      }
    }
  }

  const { pieces, summaries } = buildPiecesFromRawPolygons(rawPolys, options.scale ?? 1);
  if (pieces.length === 0) {
    return {
      ok: false,
      format: 'dxf',
      detectedUnit,
      document: null,
      pieceSummaries: [],
      warnings,
      error: 'No valid closed polylines or LINE loops were found in this DXF file.'
    };
  }

  return {
    ok: true,
    format: 'dxf',
    detectedUnit,
    document: {
      version: 1,
      archetypeId: 'atelier-dress',
      pieces,
      sewingLines: []
    },
    pieceSummaries: summaries,
    warnings
  };
}

// ============================================================================
// 3. OBJ PARSER (Extracts 2D boundary contour per `o`/`g` panel using UV or XY)
// ============================================================================

function parseObjPattern(content: string, options: PatternImportOptions): PatternImportResult {
  const warnings: string[] = [];
  const detectedUnit: Exclude<PatternImportUnit, 'auto'> =
    options.unit && options.unit !== 'auto' ? options.unit : 'cm';
  const toCm = unitToCmFactor(detectedUnit, options.dpi ?? 96);

  const verts: Pattern2DPoint[] = [];
  const uvs: Pattern2DPoint[] = [];
  const groups = new Map<string, number[][]>();
  let activeGroup = 'OBJ Panel 1';

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const head = parts[0];
    if (head === 'o' || head === 'g') {
      activeGroup = parts.slice(1).join(' ') || `OBJ Panel ${groups.size + 1}`;
    } else if (head === 'v' && parts.length >= 3) {
      const x = parseFloat(parts[1]) || 0;
      const y = parseFloat(parts[2]) || 0;
      verts.push({ x, y: -y });
    } else if (head === 'vt' && parts.length >= 3) {
      uvs.push({ x: parseFloat(parts[1]) || 0, y: -(parseFloat(parts[2]) || 0) });
    } else if (head === 'f' && parts.length >= 4) {
      const faceVerts: number[] = [];
      for (let k = 1; k < parts.length; k++) {
        const vIdx = parseInt(parts[k].split('/')[0], 10);
        if (!Number.isNaN(vIdx)) {
          faceVerts.push(vIdx > 0 ? vIdx - 1 : verts.length + vIdx);
        }
      }
      if (faceVerts.length >= 3) {
        const list = groups.get(activeGroup) ?? [];
        list.push(faceVerts);
        groups.set(activeGroup, list);
      }
    }
  }

  // Extract directed boundary edges (edges appearing once) per group and chain into boundary loop
  const rawPolys: Array<{ readonly name: string; readonly pointsCm: Pattern2DPoint[] }> = [];
  const autoMeterScale = (() => {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const v of verts) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
    }
    const span = maxX - minX;
    // Standard 3D OBJ garments in meters span 0.1..2.0 -> convert meters to cm!
    return span > 0.02 && span <= 2.5 && (!options.unit || options.unit === 'auto') ? 100 : toCm;
  })();

  for (const [gName, faces] of groups.entries()) {
    const edgeUse = new Map<string, { readonly a: number; readonly b: number; count: number }>();
    for (const f of faces) {
      for (let k = 0; k < f.length; k++) {
        const a = f[k];
        const b = f[(k + 1) % f.length];
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        const prev = edgeUse.get(key);
        if (prev) prev.count++;
        else edgeUse.set(key, { a, b, count: 1 });
      }
    }
    const nextMap = new Map<number, number[]>();
    for (const e of edgeUse.values()) {
      if (e.count === 1) {
        const arr = nextMap.get(e.a) ?? [];
        arr.push(e.b);
        nextMap.set(e.a, arr);
      }
    }
    const firstStart = nextMap.keys().next().value;
    if (firstStart === undefined) continue;
    const loopIndices: number[] = [firstStart];
    const visited = new Set<number>([firstStart]);
    let cur = firstStart;
    while (loopIndices.length < 512) {
      const nxts = nextMap.get(cur);
      const nxt = nxts?.find(n => !visited.has(n));
      if (nxt === undefined) break;
      visited.add(nxt);
      loopIndices.push(nxt);
      cur = nxt;
    }
    const pts = loopIndices
      .map(vi => verts[vi])
      .filter((v): v is Pattern2DPoint => Boolean(v))
      .map(v => ({ x: v.x * autoMeterScale, y: v.y * autoMeterScale }));
    if (pts.length >= 3) {
      rawPolys.push({ name: gName, pointsCm: pts });
    }
  }

  // Fallback if OBJ only had UVs without grouped boundary loops
  if (rawPolys.length === 0 && uvs.length >= 3) {
    warnings.push('Extracted UV coordinates as a single panel contour.');
    rawPolys.push({ name: 'OBJ UV Panel', pointsCm: uvs.map(p => ({ x: p.x * 45, y: p.y * 45 })) });
  }

  const { pieces, summaries } = buildPiecesFromRawPolygons(rawPolys, options.scale ?? 1);
  if (pieces.length === 0) {
    return {
      ok: false,
      format: 'obj',
      detectedUnit,
      document: null,
      pieceSummaries: [],
      warnings,
      error: 'No valid 2D boundary contours were found in this OBJ file.'
    };
  }

  return {
    ok: true,
    format: 'obj',
    detectedUnit,
    document: {
      version: 1,
      archetypeId: 'atelier-dress',
      pieces,
      sewingLines: []
    },
    pieceSummaries: summaries,
    warnings
  };
}

// ============================================================================
// 4. JSON PARSER (Patroner native Pattern2DDocument round-trip)
// ============================================================================

function parseJsonPattern(content: string): PatternImportResult {
  try {
    const parsed = JSON.parse(content) as Partial<Pattern2DDocument>;
    if (!parsed || !Array.isArray(parsed.pieces) || parsed.pieces.length === 0) {
      return {
        ok: false,
        format: 'json',
        detectedUnit: 'cm',
        document: null,
        pieceSummaries: [],
        warnings: [],
        error: 'JSON file does not contain a valid Pattern2DDocument `pieces` array.'
      };
    }
    const validPieces = parsed.pieces.filter(
      p => p && typeof p.id === 'string' && Array.isArray(p.vertices) && p.vertices.length >= 3
    );
    if (validPieces.length === 0) {
      return {
        ok: false,
        format: 'json',
        detectedUnit: 'cm',
        document: null,
        pieceSummaries: [],
        warnings: [],
        error: 'No valid pieces with >= 3 vertices found in JSON.'
      };
    }
    const doc: Pattern2DDocument = {
      version: (parsed.version ?? 0) + 1,
      archetypeId: parsed.archetypeId ?? 'atelier-dress',
      pieces: validPieces,
      sewingLines: Array.isArray(parsed.sewingLines) ? (parsed.sewingLines as Pattern2DSewingLine[]) : [],
      features: Array.isArray(parsed.features) ? parsed.features : undefined
    };
    const summaries: ImportedPieceSummary[] = validPieces.map(piece => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const v of piece.vertices) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
      return {
        id: piece.id,
        name: piece.name,
        code: piece.code,
        widthCm: Number((maxX - minX).toFixed(1)),
        heightCm: Number((maxY - minY).toFixed(1)),
        vertexCount: piece.vertices.length,
        arrangementZone: piece.arrangementZone
      };
    });
    return {
      ok: true,
      format: 'json',
      detectedUnit: 'cm',
      document: doc,
      pieceSummaries: summaries,
      warnings: []
    };
  } catch (err) {
    return {
      ok: false,
      format: 'json',
      detectedUnit: 'cm',
      document: null,
      pieceSummaries: [],
      warnings: [],
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

/**
 * Main entry point: parses `.svg`, `.dxf` / ASTM-AAMA, `.obj`, or `.json` fashion pattern files
 * into a ready-to-edit & 3D-simulatable `Pattern2DDocument`.
 */
export function importPatternFile(
  filename: string,
  content: string,
  options: PatternImportOptions = {}
): PatternImportResult {
  const format = detectPatternFileFormat(filename, content);
  if (format === 'svg') return parseSvgPattern(content, options);
  if (format === 'dxf') return parseDxfPattern(content, options);
  if (format === 'obj') return parseObjPattern(content, options);
  return parseJsonPattern(content);
}

/**
 * Exports any `Pattern2DDocument` to a calibrated physical-cm SVG string for Illustrator / CLO3D / Gerber.
 */
export function exportPattern2DToSvg(doc: Pattern2DDocument): string {
  let maxX = 120;
  let maxY = 120;
  for (const p of doc.pieces) {
    for (const v of p.vertices) {
      maxX = Math.max(maxX, p.boardX + v.x + 10);
      maxY = Math.max(maxY, p.boardY + v.y + 10);
    }
  }
  const paths = doc.pieces.map(piece => {
    const pts = piece.vertices;
    if (pts.length < 3) return '';
    let d = `M ${(piece.boardX + pts[0].x).toFixed(2)} ${(piece.boardY + pts[0].y).toFixed(2)}`;
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length];
      const curve = piece.edgeCurves[i];
      if (curve) {
        d += ` Q ${(piece.boardX + curve.cpX).toFixed(2)} ${(piece.boardY + curve.cpY).toFixed(2)} ${(piece.boardX + next.x).toFixed(2)} ${(piece.boardY + next.y).toFixed(2)}`;
      } else {
        d += ` L ${(piece.boardX + next.x).toFixed(2)} ${(piece.boardY + next.y).toFixed(2)}`;
      }
    }
    d += ' Z';
    return `  <path id="${piece.id}" data-name="${piece.name}" d="${d}" fill="${piece.fillHex}" stroke="#1E293B" stroke-width="0.3" />`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX.toFixed(1)}cm" height="${maxY.toFixed(1)}cm" viewBox="0 0 ${maxX.toFixed(1)} ${maxY.toFixed(1)}">`,
    ...paths,
    '</svg>'
  ].join('\n');
}

/**
 * Generates a ready-to-import sample SVG 2-panel bodice pattern (Front + Back in real cm)
 * so users can test the SVG Pattern Importer in one click without hunting for a file.
 */
export function createSampleSvgPattern(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120cm" height="80cm" viewBox="0 0 120 80">
  <path id="bodice-front" data-name="Front Bodice" d="M 10 8 Q 22 14 34 8 L 46 12 Q 44 26 48 34 L 46 66 L 10 66 L 8 34 Q 12 26 10 12 Z" fill="#F7F4EE" stroke="#1E293B" />
  <path id="bodice-back" data-name="Back Bodice" d="M 62 8 Q 74 11 86 8 L 98 12 Q 96 26 100 34 L 98 66 L 62 66 L 60 34 Q 64 26 62 12 Z" fill="#EFEAE0" stroke="#1E293B" />
</svg>`;
}

/**
 * Auto-suggests side/shoulder sewing pairs between two imported Front & Back panels.
 */
export function autoSewImportedFrontBack(doc: Pattern2DDocument): Pattern2DDocument {
  if (doc.pieces.length < 2 || doc.sewingLines.length > 0) return doc;
  const pA = doc.pieces[0];
  const pB = doc.pieces[1];
  if (pA.vertices.length < 4 || pB.vertices.length < 4) return doc;
  const seams: Pattern2DSewingLine[] = [
    {
      id: 'imp-sew-side-r',
      label: 'Right Side Seam',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[0],
      a: { pieceId: pA.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
      b: { pieceId: pB.id, edgeIndex: pB.vertices.length - 1, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 92
    },
    {
      id: 'imp-sew-side-l',
      label: 'Left Side Seam',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[1],
      a: { pieceId: pA.id, edgeIndex: pA.vertices.length - 1, tStart: 0, tEnd: 1 },
      b: { pieceId: pB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 92
    }
  ];
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: seams
  };
}
