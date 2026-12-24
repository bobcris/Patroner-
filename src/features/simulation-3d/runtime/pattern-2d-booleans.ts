/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript 2D/3D CAD Geometry Engine:
 * - Parametric Geometric & Garment Forms (Rect, Circle, Ellipse, Trapezoid, Arch Collar, Sleeve Cap, Pocket, Ruffle)
 * - Precision Piece Transforms (Move, Scale, Rotate, Flip, 3D Panel Transform)
 * - Exact Planar Boundary-Walk 2D Polygon Booleans (Union, Subtract, Intersect)
 * - Internal Fold/Crease & Stitch/Topstitch Lines
 * - Immutable Undo/Redo History Stack with Live-Drag Coalescing
 *
 * Zero React / DOM / Three.js dependencies so every operation is 100% unit-testable via `node:test`.
 */

import {
  computePolygonAreaCm2,
  getPieceLocalBoundsCm,
  isPointInPolygon2D,
  samplePieceContourLocal,
  type Pattern2DArrangementZone,
  type Pattern2DDocument,
  type Pattern2DEdgeCurve,
  type Pattern2DGarmentFeature,
  type Pattern2DInternalLine,
  type Pattern2DInternalLineKind,
  type Pattern2DPiece,
  type Pattern2DPoint,
  type Pattern2DStitchStyle,
  type Pattern2DTransform3D,
  type Pattern2DVertex
} from './pattern-2d-cad-engine';

export type Pattern2DFormPresetId =
  | 'rectangle'
  | 'circle'
  | 'ellipse'
  | 'trapezoid'
  | 'arch-collar'
  | 'sleeve-cap'
  | 'pocket'
  | 'ruffle-strip';

export interface Pattern2DFormSpec {
  readonly id: Pattern2DFormPresetId;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultWidthCm: number;
  readonly defaultHeightCm: number;
  readonly defaultZone: Pattern2DArrangementZone;
  readonly defaultHeightM: number;
  readonly fillHex: string;
  readonly description: string;
}

export const PATTERN_2D_FORM_SPECS: Readonly<Record<Pattern2DFormPresetId, Pattern2DFormSpec>> = {
  rectangle: {
    id: 'rectangle',
    label: 'Rectangle Panel',
    shortLabel: 'Rect',
    defaultWidthCm: 28,
    defaultHeightCm: 36,
    defaultZone: 'custom-front',
    defaultHeightM: 1.15,
    fillHex: '#F3ECE0',
    description: 'Clean 4-corner tailored cloth panel.'
  },
  circle: {
    id: 'circle',
    label: 'Circle / Godet Disc',
    shortLabel: 'Circle',
    defaultWidthCm: 26,
    defaultHeightCm: 26,
    defaultZone: 'custom-front',
    defaultHeightM: 1.02,
    fillHex: '#EFE8F4',
    description: 'Smooth 20-segment circular disc or godet insert.'
  },
  ellipse: {
    id: 'ellipse',
    label: 'Oval / Yoke Patch',
    shortLabel: 'Oval',
    defaultWidthCm: 30,
    defaultHeightCm: 20,
    defaultZone: 'custom-front',
    defaultHeightM: 1.24,
    fillHex: '#E8F0F2',
    description: 'Elliptical couture yoke, cutout mask, or appliqué.'
  },
  trapezoid: {
    id: 'trapezoid',
    label: 'Trapezoid / Flare Panel',
    shortLabel: 'Flare',
    defaultWidthCm: 38,
    defaultHeightCm: 44,
    defaultZone: 'skirt-front',
    defaultHeightM: 0.88,
    fillHex: '#F5ECE4',
    description: 'A-line flared gore or skirt panel.'
  },
  'arch-collar': {
    id: 'arch-collar',
    label: 'Arch Collar / Band',
    shortLabel: 'Collar',
    defaultWidthCm: 36,
    defaultHeightCm: 8,
    defaultZone: 'neck-band',
    defaultHeightM: 1.44,
    fillHex: '#E6F2EE',
    description: 'Curved mandarin collar or stand neckband.'
  },
  'sleeve-cap': {
    id: 'sleeve-cap',
    label: 'Sleeve Cap',
    shortLabel: 'Sleeve',
    defaultWidthCm: 34,
    defaultHeightCm: 28,
    defaultZone: 'sleeve-left',
    defaultHeightM: 1.32,
    fillHex: '#EDEBF5',
    description: 'Sculpted bell-curve armhole sleeve cap.'
  },
  pocket: {
    id: 'pocket',
    label: 'Patch Pocket',
    shortLabel: 'Pocket',
    defaultWidthCm: 14,
    defaultHeightCm: 16,
    defaultZone: 'custom-front',
    defaultHeightM: 1.12,
    fillHex: '#F2E7D8',
    description: 'Classic 5-point shield patch pocket.'
  },
  'ruffle-strip': {
    id: 'ruffle-strip',
    label: 'Ruffle / Waist Strip',
    shortLabel: 'Band',
    defaultWidthCm: 42,
    defaultHeightCm: 9,
    defaultZone: 'waistband-front',
    defaultHeightM: 1.04,
    fillHex: '#F6E8E4',
    description: 'Long bias strip for ruffles, pleats, or waistbands.'
  }
};

export const PATTERN_2D_FORM_LIST: readonly Pattern2DFormSpec[] = [
  PATTERN_2D_FORM_SPECS.rectangle,
  PATTERN_2D_FORM_SPECS.circle,
  PATTERN_2D_FORM_SPECS.ellipse,
  PATTERN_2D_FORM_SPECS.trapezoid,
  PATTERN_2D_FORM_SPECS['arch-collar'],
  PATTERN_2D_FORM_SPECS['sleeve-cap'],
  PATTERN_2D_FORM_SPECS.pocket,
  PATTERN_2D_FORM_SPECS['ruffle-strip']
];

export const DEFAULT_TRANSFORM_3D: Pattern2DTransform3D = {
  offsetX: 0,
  offsetY: 0,
  offsetZ: 0,
  rotXDeg: 0,
  rotYDeg: 0,
  rotZDeg: 0,
  scaleX: 1,
  scaleY: 1
};

export type BooleanOperationKind = 'union' | 'subtract' | 'intersect';

export interface BooleanOperationResult {
  readonly ok: boolean;
  readonly doc: Pattern2DDocument;
  readonly resultPieceId?: string;
  readonly reason?: string;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeVertices(pts: readonly Pattern2DPoint[], prefix: string): Pattern2DVertex[] {
  return pts.map((p, idx) => ({
    id: `${prefix}-v${idx}`,
    x: Number(p.x.toFixed(3)),
    y: Number(p.y.toFixed(3))
  }));
}

/**
 * Generates clean CW (in +Y-down 2D board coordinates) local vertices for any parametric form preset.
 */
export function buildFormLocalVertices(
  preset: Pattern2DFormPresetId,
  widthCm?: number,
  heightCm?: number
): { readonly vertices: Pattern2DVertex[]; readonly edgeCurves: Record<number, Pattern2DEdgeCurve> } {
  const spec = PATTERN_2D_FORM_SPECS[preset];
  const w = Math.max(4, widthCm ?? spec.defaultWidthCm);
  const h = Math.max(3, heightCm ?? spec.defaultHeightCm);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const edgeCurves: Record<number, Pattern2DEdgeCurve> = {};

  if (preset === 'rectangle' || preset === 'ruffle-strip') {
    return {
      vertices: makeVertices(
        [
          { x: -hw, y: -hh },
          { x: hw, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh }
        ],
        preset
      ),
      edgeCurves
    };
  }

  if (preset === 'circle' || preset === 'ellipse') {
    const segs = 20;
    const rx = preset === 'circle' ? Math.min(hw, hh) : hw;
    const ry = preset === 'circle' ? Math.min(hw, hh) : hh;
    const pts: Pattern2DPoint[] = [];
    for (let i = 0; i < segs; i++) {
      const theta = (i / segs) * Math.PI * 2 - Math.PI * 0.5;
      pts.push({ x: Math.cos(theta) * rx, y: Math.sin(theta) * ry });
    }
    return { vertices: makeVertices(pts, preset), edgeCurves };
  }

  if (preset === 'trapezoid') {
    const topHalf = hw * 0.62;
    return {
      vertices: makeVertices(
        [
          { x: -topHalf, y: -hh },
          { x: topHalf, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh }
        ],
        preset
      ),
      edgeCurves
    };
  }

  if (preset === 'arch-collar') {
    const archRise = h * 0.55;
    const pts: Pattern2DPoint[] = [
      { x: -hw, y: -hh + archRise * 0.5 },
      { x: hw, y: -hh + archRise * 0.5 },
      { x: hw * 0.94, y: hh + archRise * 0.3 },
      { x: -hw * 0.94, y: hh + archRise * 0.3 }
    ];
    edgeCurves[0] = { cpX: 0, cpY: -hh - archRise * 0.75 };
    edgeCurves[2] = { cpX: 0, cpY: hh - archRise * 0.75 };
    return { vertices: makeVertices(pts, preset), edgeCurves };
  }

  if (preset === 'sleeve-cap') {
    const capH = h * 0.38;
    const cuffHalf = hw * 0.72;
    const pts: Pattern2DPoint[] = [
      { x: -hw, y: -hh + capH },
      { x: -hw * 0.42, y: -hh + capH * 0.15 },
      { x: 0, y: -hh },
      { x: hw * 0.42, y: -hh + capH * 0.15 },
      { x: hw, y: -hh + capH },
      { x: cuffHalf, y: hh },
      { x: -cuffHalf, y: hh }
    ];
    return { vertices: makeVertices(pts, preset), edgeCurves };
  }

  // pocket: classic 5-vertex shield pocket
  return {
    vertices: makeVertices(
      [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh * 0.55 },
        { x: 0, y: hh },
        { x: -hw, y: hh * 0.55 }
      ],
      preset
    ),
    edgeCurves
  };
}

/**
 * Adds a parametric Form piece cleanly to the 2D PatternDocument (synced to 3D on commit).
 */
export function addPattern2DFormPiece(
  doc: Pattern2DDocument,
  preset: Pattern2DFormPresetId,
  options?: {
    readonly boardX?: number;
    readonly boardY?: number;
    readonly widthCm?: number;
    readonly heightCm?: number;
    readonly arrangementZone?: Pattern2DArrangementZone;
    readonly customAzimuthDeg?: number;
    readonly customHeightM?: number;
    readonly layerIndex?: number;
  }
): { readonly doc: Pattern2DDocument; readonly pieceId: string } {
  const spec = PATTERN_2D_FORM_SPECS[preset];
  const { vertices, edgeCurves } = buildFormLocalVertices(
    preset,
    options?.widthCm,
    options?.heightCm
  );

  // Place neatly to the right of existing pieces if no explicit board coordinate is passed
  let bx = options?.boardX;
  let by = options?.boardY;
  if (bx === undefined || by === undefined) {
    let maxRight = 0;
    let avgY = 0;
    for (const p of doc.pieces) {
      const b = getPieceLocalBoundsCm(p);
      maxRight = Math.max(maxRight, p.boardX + b.maxX);
      avgY += p.boardY + (b.minY + b.maxY) * 0.5;
    }
    const count = doc.pieces.length;
    bx = bx ?? (count > 0 ? maxRight + (options?.widthCm ?? spec.defaultWidthCm) * 0.5 + 8 : 0);
    by = by ?? (count > 0 ? avgY / count : 0);
  }

  const pieceId = makeUid(`form-${preset}`);
  const nextIndex = doc.pieces.length + 1;
  const newPiece: Pattern2DPiece = {
    id: pieceId,
    name: `${spec.label} ${nextIndex}`,
    code: `${spec.shortLabel.slice(0, 3).toUpperCase()}${nextIndex}`,
    fillHex: spec.fillHex,
    boardX: Number(bx.toFixed(2)),
    boardY: Number(by.toFixed(2)),
    vertices,
    edgeCurves,
    arrangementZone: options?.arrangementZone ?? spec.defaultZone,
    layerIndex: options?.layerIndex ?? 1,
    anchorEdgeIndices: [0],
    customAzimuthDeg: options?.customAzimuthDeg ?? 0,
    customHeightM: options?.customHeightM ?? spec.defaultHeightM,
    customRadiusEaseM: 0.025,
    transform3D: { ...DEFAULT_TRANSFORM_3D }
  };

  return {
    pieceId,
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: [...doc.pieces, newPiece]
    }
  };
}

// ---------------------------------------------------------------------------
// 2D & 3D PIECE TRANSFORMS (Move, Scale, Rotate, Flip)
// ---------------------------------------------------------------------------

export function translatePattern2DPiece(
  doc: Pattern2DDocument,
  pieceId: string,
  dxCm: number,
  dyCm: number
): Pattern2DDocument {
  if (Math.abs(dxCm) < 1e-6 && Math.abs(dyCm) < 1e-6) return doc;
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p =>
      p.id === pieceId
        ? {
            ...p,
            boardX: Number((p.boardX + dxCm).toFixed(3)),
            boardY: Number((p.boardY + dyCm).toFixed(3))
          }
        : p
    )
  };
}

export function scalePattern2DPiece(
  doc: Pattern2DDocument,
  pieceId: string,
  scaleX: number,
  scaleY: number
): Pattern2DDocument {
  const sx = Math.max(0.15, Math.min(4.0, scaleX));
  const sy = Math.max(0.15, Math.min(4.0, scaleY));
  if (Math.abs(sx - 1) < 1e-5 && Math.abs(sy - 1) < 1e-5) return doc;

  const target = doc.pieces.find(p => p.id === pieceId);
  if (!target) return doc;
  const bounds = getPieceLocalBoundsCm(target);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;

  const xformPt = (x: number, y: number) => ({
    x: Number((cx + (x - cx) * sx).toFixed(3)),
    y: Number((cy + (y - cy) * sy).toFixed(3))
  });

  const nextPieces = doc.pieces.map(p => {
    if (p.id !== pieceId) return p;
    const nextVerts = p.vertices.map(v => {
      const t = xformPt(v.x, v.y);
      return { ...v, x: t.x, y: t.y };
    });
    const nextCurves: Record<number, Pattern2DEdgeCurve> = {};
    for (const [k, curve] of Object.entries(p.edgeCurves)) {
      const t = xformPt(curve.cpX, curve.cpY);
      nextCurves[Number(k)] = { cpX: t.x, cpY: t.y };
    }
    return { ...p, vertices: nextVerts, edgeCurves: nextCurves };
  });

  const nextFeatures = doc.features?.map((f: Pattern2DGarmentFeature) => {
    if (f.pieceId !== pieceId) return f;
    const p1 = xformPt(f.localX, f.localY);
    const p2 =
      f.localX2 !== undefined && f.localY2 !== undefined ? xformPt(f.localX2, f.localY2) : null;
    return {
      ...f,
      localX: p1.x,
      localY: p1.y,
      ...(p2 ? { localX2: p2.x, localY2: p2.y } : {})
    };
  });

  const nextLines = doc.internalLines?.map(line => {
    if (line.pieceId !== pieceId) return line;
    const p1 = xformPt(line.x1, line.y1);
    const p2 = xformPt(line.x2, line.y2);
    return { ...line, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  });

  return {
    ...doc,
    version: doc.version + 1,
    pieces: nextPieces,
    ...(nextFeatures ? { features: nextFeatures } : {}),
    ...(nextLines ? { internalLines: nextLines } : {})
  };
}

export function rotatePattern2DPiece(
  doc: Pattern2DDocument,
  pieceId: string,
  angleDeg: number
): Pattern2DDocument {
  if (Math.abs(angleDeg) < 1e-5) return doc;
  const target = doc.pieces.find(p => p.id === pieceId);
  if (!target) return doc;

  const bounds = getPieceLocalBoundsCm(target);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotPt = (x: number, y: number) => {
    const dx = x - cx;
    const dy = y - cy;
    return {
      x: Number((cx + dx * cos - dy * sin).toFixed(3)),
      y: Number((cy + dx * sin + dy * cos).toFixed(3))
    };
  };

  const nextPieces = doc.pieces.map(p => {
    if (p.id !== pieceId) return p;
    const nextVerts = p.vertices.map(v => {
      const r = rotPt(v.x, v.y);
      return { ...v, x: r.x, y: r.y };
    });
    const nextCurves: Record<number, Pattern2DEdgeCurve> = {};
    for (const [k, curve] of Object.entries(p.edgeCurves)) {
      const r = rotPt(curve.cpX, curve.cpY);
      nextCurves[Number(k)] = { cpX: r.x, cpY: r.y };
    }
    return { ...p, vertices: nextVerts, edgeCurves: nextCurves };
  });

  const nextFeatures = doc.features?.map(f => {
    if (f.pieceId !== pieceId) return f;
    const p1 = rotPt(f.localX, f.localY);
    const p2 =
      f.localX2 !== undefined && f.localY2 !== undefined ? rotPt(f.localX2, f.localY2) : null;
    return {
      ...f,
      localX: p1.x,
      localY: p1.y,
      ...(p2 ? { localX2: p2.x, localY2: p2.y } : {})
    };
  });

  const nextLines = doc.internalLines?.map(line => {
    if (line.pieceId !== pieceId) return line;
    const p1 = rotPt(line.x1, line.y1);
    const p2 = rotPt(line.x2, line.y2);
    return { ...line, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  });

  return {
    ...doc,
    version: doc.version + 1,
    pieces: nextPieces,
    ...(nextFeatures ? { features: nextFeatures } : {}),
    ...(nextLines ? { internalLines: nextLines } : {})
  };
}

export function updatePattern2DPieceTransform3D(
  doc: Pattern2DDocument,
  pieceId: string,
  patch: Partial<Pattern2DTransform3D>
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p => {
      if (p.id !== pieceId) return p;
      const prev = p.transform3D ?? DEFAULT_TRANSFORM_3D;
      const next: Pattern2DTransform3D = {
        offsetX: Math.max(-1.2, Math.min(1.2, patch.offsetX ?? prev.offsetX)),
        offsetY: Math.max(-1.0, Math.min(1.0, patch.offsetY ?? prev.offsetY)),
        offsetZ: Math.max(-1.2, Math.min(1.2, patch.offsetZ ?? prev.offsetZ)),
        rotXDeg: Math.max(-180, Math.min(180, patch.rotXDeg ?? prev.rotXDeg)),
        rotYDeg: Math.max(-180, Math.min(180, patch.rotYDeg ?? prev.rotYDeg)),
        rotZDeg: Math.max(-180, Math.min(180, patch.rotZDeg ?? prev.rotZDeg)),
        scaleX: Math.max(0.25, Math.min(3.0, patch.scaleX ?? prev.scaleX)),
        scaleY: Math.max(0.25, Math.min(3.0, patch.scaleY ?? prev.scaleY))
      };
      return { ...p, transform3D: next };
    })
  };
}

// ---------------------------------------------------------------------------
// INTERNAL FOLD & STITCH LINES (2D + 3D)
// ---------------------------------------------------------------------------

export function addPattern2DInternalLine(
  doc: Pattern2DDocument,
  params: {
    readonly pieceId: string;
    readonly kind: Pattern2DInternalLineKind;
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly foldAngleDeg?: number;
    readonly foldStrength?: number;
    readonly stitchStyle?: Pattern2DStitchStyle;
    readonly colorHex?: string;
    readonly stitchLengthMm?: number;
    readonly stitchWidthMm?: number;
    readonly label?: string;
  }
): { readonly doc: Pattern2DDocument; readonly lineId: string } {
  const existing = doc.internalLines ?? [];
  const lineId = makeUid(params.kind === 'fold' ? 'fold' : 'stitch');
  const count = existing.filter(l => l.kind === params.kind).length + 1;
  const line: Pattern2DInternalLine = {
    id: lineId,
    pieceId: params.pieceId,
    kind: params.kind,
    label: params.label ?? (params.kind === 'fold' ? `Fold Line #${count}` : `Stitch Line #${count}`),
    x1: Number(params.x1.toFixed(3)),
    y1: Number(params.y1.toFixed(3)),
    x2: Number(params.x2.toFixed(3)),
    y2: Number(params.y2.toFixed(3)),
    foldAngleDeg: Math.max(0, Math.min(180, params.foldAngleDeg ?? (params.kind === 'fold' ? 45 : 180))),
    foldStrength: Math.max(0, Math.min(100, params.foldStrength ?? (params.kind === 'fold' ? 78 : 15))),
    stitchStyle: params.stitchStyle ?? 'single',
    colorHex: params.colorHex ?? (params.kind === 'fold' ? '#D97706' : '#C2593F'),
    stitchLengthMm: params.stitchLengthMm ?? 3.5,
    ...(params.stitchWidthMm !== undefined ? { stitchWidthMm: params.stitchWidthMm } : {})
  };
  return {
    lineId,
    doc: {
      ...doc,
      version: doc.version + 1,
      internalLines: [...existing, line]
    }
  };
}

export function updatePattern2DInternalLine(
  doc: Pattern2DDocument,
  lineId: string,
  patch: Partial<Omit<Pattern2DInternalLine, 'id' | 'pieceId'>>
): Pattern2DDocument {
  const existing = doc.internalLines ?? [];
  return {
    ...doc,
    version: doc.version + 1,
    internalLines: existing.map(l => (l.id === lineId ? { ...l, ...patch } : l))
  };
}

export function deletePattern2DInternalLine(
  doc: Pattern2DDocument,
  lineId: string
): Pattern2DDocument {
  const existing = doc.internalLines ?? [];
  return {
    ...doc,
    version: doc.version + 1,
    internalLines: existing.filter(l => l.id !== lineId)
  };
}

// ---------------------------------------------------------------------------
// EXACT 2D POLYGON BOOLEAN ENGINE (Union, Subtract, Intersect)
// ---------------------------------------------------------------------------

interface DirSeg {
  readonly a: Pattern2DPoint;
  readonly b: Pattern2DPoint;
}

function signedArea2D(poly: readonly Pattern2DPoint[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    sum += p.x * q.y - q.x * p.y;
  }
  return sum * 0.5;
}

/**
 * Ensures positive signed area orientation (canonical in standard Cartesian & consistent for boundary walk).
 */
function ensurePositiveOrientation(poly: readonly Pattern2DPoint[]): Pattern2DPoint[] {
  const clean: Pattern2DPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) {
      clean.push({ x: p.x, y: p.y });
    }
  }
  if (clean.length > 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) {
      clean.pop();
    }
  }
  if (signedArea2D(clean) < 0) {
    clean.reverse();
  }
  return clean;
}

function segmentIntersectionT(
  a1: Pattern2DPoint,
  a2: Pattern2DPoint,
  b1: Pattern2DPoint,
  b2: Pattern2DPoint
): { readonly tA: number; readonly tB: number } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-9) return null;

  const rx = b1.x - a1.x;
  const ry = b1.y - a1.y;
  const tA = (rx * dby - ry * dbx) / denom;
  const tB = (rx * day - ry * dax) / denom;

  const eps = 1e-6;
  if (tA >= -eps && tA <= 1 + eps && tB >= -eps && tB <= 1 + eps) {
    return {
      tA: Math.max(0, Math.min(1, tA)),
      tB: Math.max(0, Math.min(1, tB))
    };
  }
  return null;
}

/**
 * Micro-perturbs polygon B by an imperceptible deterministic epsilon (1e-4 cm = 1 micron)
 * when vertices sit exactly on edges of A so segment intersections are always clean & non-degenerate.
 */
function perturbPolygonTiny(poly: readonly Pattern2DPoint[]): Pattern2DPoint[] {
  return poly.map((p, idx) => ({
    x: p.x + 1.37e-4 * Math.cos(idx * 1.7 + 0.3),
    y: p.y + 1.37e-4 * Math.sin(idx * 2.1 + 0.7)
  }));
}

function splitPolygonAgainstOther(
  subject: readonly Pattern2DPoint[],
  clip: readonly Pattern2DPoint[]
): DirSeg[] {
  const segs: DirSeg[] = [];
  const nS = subject.length;
  const nC = clip.length;

  for (let i = 0; i < nS; i++) {
    const a1 = subject[i];
    const a2 = subject[(i + 1) % nS];
    const ts: number[] = [0, 1];
    for (let j = 0; j < nC; j++) {
      const b1 = clip[j];
      const b2 = clip[(j + 1) % nC];
      const hit = segmentIntersectionT(a1, a2, b1, b2);
      if (hit && hit.tA > 1e-5 && hit.tA < 1 - 1e-5) {
        ts.push(hit.tA);
      }
    }
    ts.sort((u, v) => u - v);
    const dedupTs: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - dedupTs[dedupTs.length - 1] > 1e-5) {
        dedupTs.push(ts[k]);
      }
    }
    for (let k = 0; k < dedupTs.length - 1; k++) {
      const t0 = dedupTs[k];
      const t1 = dedupTs[k + 1];
      const p0 = { x: a1.x + (a2.x - a1.x) * t0, y: a1.y + (a2.y - a1.y) * t0 };
      const p1 = { x: a1.x + (a2.x - a1.x) * t1, y: a1.y + (a2.y - a1.y) * t1 };
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1e-4) {
        segs.push({ a: p0, b: p1 });
      }
    }
  }
  return segs;
}

function stitchDirectedSegmentsToLoops(segments: readonly DirSeg[]): Pattern2DPoint[][] {
  if (segments.length < 3) return [];
  const snapTol = 3e-3; // 0.03 mm tolerance
  const used = new Uint8Array(segments.length);
  const loops: Pattern2DPoint[][] = [];

  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const loop: Pattern2DPoint[] = [segments[startIdx].a, segments[startIdx].b];
    let cur = segments[startIdx].b;
    const origin = segments[startIdx].a;

    let guard = 0;
    while (guard++ < segments.length + 4) {
      if (Math.hypot(cur.x - origin.x, cur.y - origin.y) <= snapTol && loop.length >= 4) {
        loop.pop(); // close cleanly without duplicating start
        break;
      }
      // Find unused segment whose start matches `cur`
      let bestIdx = -1;
      let bestDist = snapTol;
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const d = Math.hypot(segments[j].a.x - cur.x, segments[j].a.y - cur.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = j;
        }
      }
      if (bestIdx < 0) break;
      used[bestIdx] = 1;
      cur = segments[bestIdx].b;
      loop.push(cur);
    }

    if (loop.length >= 3 && Math.hypot(cur.x - origin.x, cur.y - origin.y) <= snapTol * 4) {
      loops.push(simplifyCollinearPolygon(loop));
    }
  }

  return loops.filter(l => l.length >= 3 && Math.abs(signedArea2D(l)) > 0.05);
}

function simplifyCollinearPolygon(poly: readonly Pattern2DPoint[]): Pattern2DPoint[] {
  const out: Pattern2DPoint[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const ax = curr.x - prev.x;
    const ay = curr.y - prev.y;
    const bx = next.x - curr.x;
    const by = next.y - curr.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < 1e-4 || lenB < 1e-4) continue;
    const cross = Math.abs(ax * by - ay * bx) / (lenA * lenB);
    const dot = (ax * bx + ay * by) / (lenA * lenB);
    if (cross < 1e-3 && dot > 0.999) {
      // Strictly collinear interior point along straight edge — drop it
      continue;
    }
    out.push({ x: Number(curr.x.toFixed(3)), y: Number(curr.y.toFixed(3)) });
  }
  return out.length >= 3 ? out : [...poly];
}

/**
 * Pure 2D polygon Boolean solver supporting Union (`A ∪ B`), Subtract (`A − B`), and Intersect (`A ∩ B`).
 * Returns an array of simple outer boundary polygons (non-degenerate, positive area).
 */
export function computePolygonBoolean2D(
  rawPolyA: readonly Pattern2DPoint[],
  rawPolyB: readonly Pattern2DPoint[],
  op: BooleanOperationKind
): Pattern2DPoint[][] {
  if (rawPolyA.length < 3 || rawPolyB.length < 3) return [];
  const polyA = ensurePositiveOrientation(rawPolyA);
  const polyB = ensurePositiveOrientation(perturbPolygonTiny(rawPolyB));

  const segsA = splitPolygonAgainstOther(polyA, polyB);
  const segsB = splitPolygonAgainstOther(polyB, polyA);

  // Check if any actual boundary crossings occurred
  const hasIntersections = segsA.length > polyA.length || segsB.length > polyB.length;

  if (!hasIntersections) {
    const aInB = isPointInPolygon2D(polyA[0].x, polyA[0].y, polyB);
    const bInA = isPointInPolygon2D(polyB[0].x, polyB[0].y, polyA);

    if (op === 'union') {
      if (aInB) return [polyB];
      if (bInA) return [polyA];
      return []; // Disjoint — cannot form single union contour without overlap
    }
    if (op === 'intersect') {
      if (aInB) return [polyA];
      if (bInA) return [polyB];
      return []; // Disjoint
    }
    // op === 'subtract' (A - B)
    if (aInB) return []; // A completely consumed by B
    if (bInA) {
      // B is strictly inside A -> create a clean keyhole bridge slit so A − B stays a valid simple polygon!
      let bestAi = 0;
      let bestBi = 0;
      let bestDistSq = Infinity;
      for (let i = 0; i < polyA.length; i++) {
        for (let j = 0; j < polyB.length; j++) {
          const dx = polyA[i].x - polyB[j].x;
          const dy = polyA[i].y - polyB[j].y;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestAi = i;
            bestBi = j;
          }
        }
      }
      const holeCW = [...polyB].reverse();
      const holeIdx = polyB.length - 1 - bestBi;
      const merged: Pattern2DPoint[] = [];
      for (let k = 0; k <= polyA.length; k++) {
        merged.push(polyA[(bestAi + k) % polyA.length]);
      }
      for (let k = 0; k <= holeCW.length; k++) {
        merged.push(holeCW[(holeIdx + k) % holeCW.length]);
      }
      return [merged];
    }
    // Disjoint: A - B is just A
    return [polyA];
  }

  const kept: DirSeg[] = [];

  for (const s of segsA) {
    const mx = (s.a.x + s.b.x) * 0.5;
    const my = (s.a.y + s.b.y) * 0.5;
    const insideB = isPointInPolygon2D(mx, my, polyB);
    if (op === 'union' && !insideB) kept.push(s);
    else if (op === 'intersect' && insideB) kept.push(s);
    else if (op === 'subtract' && !insideB) kept.push(s);
  }

  for (const s of segsB) {
    const mx = (s.a.x + s.b.x) * 0.5;
    const my = (s.a.y + s.b.y) * 0.5;
    const insideA = isPointInPolygon2D(mx, my, polyA);
    if (op === 'union' && !insideA) kept.push(s);
    else if (op === 'intersect' && insideA) kept.push(s);
    else if (op === 'subtract' && insideA) {
      // Reverse B segments inside A to carve out the subtracted cavity cleanly
      kept.push({ a: s.b, b: s.a });
    }
  }

  const loops = stitchDirectedSegmentsToLoops(kept);
  // Sort largest area first
  loops.sort((u, v) => Math.abs(signedArea2D(v)) - Math.abs(signedArea2D(u)));
  return loops;
}

/**
 * Applies a Boolean operation (`union`, `subtract`, `intersect`) between Piece A and Piece B
 * directly inside a `Pattern2DDocument`, producing a clean resulting `Pattern2DPiece` and pruning
 * stale sewing lines/features referencing removed pieces.
 */
export function applyBooleanOperationToPatternDoc(
  doc: Pattern2DDocument,
  pieceAId: string,
  pieceBId: string,
  op: BooleanOperationKind,
  options?: { readonly keepSecondPiece?: boolean }
): BooleanOperationResult {
  if (pieceAId === pieceBId) {
    return { ok: false, doc, reason: 'Select two different pattern pieces for a Boolean operation.' };
  }
  const pieceA = doc.pieces.find(p => p.id === pieceAId);
  const pieceB = doc.pieces.find(p => p.id === pieceBId);
  if (!pieceA || !pieceB) {
    return { ok: false, doc, reason: 'One or both selected pieces could not be found.' };
  }

  const polyA = samplePieceContourLocal(pieceA, 8).map(pt => ({
    x: pieceA.boardX + pt.x,
    y: pieceA.boardY + pt.y
  }));
  const polyB = samplePieceContourLocal(pieceB, 8).map(pt => ({
    x: pieceB.boardX + pt.x,
    y: pieceB.boardY + pt.y
  }));

  const results = computePolygonBoolean2D(polyA, polyB, op);
  if (results.length === 0) {
    const reason =
      op === 'union'
        ? 'Move the two pieces so they overlap before running Boolean Union.'
        : op === 'intersect'
          ? 'Selected pieces do not overlap — Intersect produced an empty shape.'
          : 'Boolean Subtract completely removed Piece A.';
    return { ok: false, doc, reason };
  }

  const primaryLoop = results[0];
  if (computePolygonAreaCm2(primaryLoop) < 1.0) {
    return { ok: false, doc, reason: 'Resulting Boolean shape area is too small (< 1 cm²).' };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of primaryLoop) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const resultPieceId = makeUid(`bool-${op}`);
  const opTag = op === 'union' ? '∪' : op === 'subtract' ? '−' : '∩';
  const resultPiece: Pattern2DPiece = {
    ...pieceA,
    id: resultPieceId,
    name: `${pieceA.name} ${opTag} ${pieceB.code}`,
    code: `${pieceA.code.slice(0, 3)}${op === 'union' ? 'U' : op === 'subtract' ? 'S' : 'I'}`,
    boardX: Number(cx.toFixed(2)),
    boardY: Number(cy.toFixed(2)),
    vertices: primaryLoop.map((pt, idx) => ({
      id: `${resultPieceId}-v${idx}`,
      x: Number((pt.x - cx).toFixed(3)),
      y: Number((pt.y - cy).toFixed(3))
    })),
    edgeCurves: {},
    edgeFinishes: undefined
  };

  const removeSet = new Set<string>([pieceAId]);
  if (!options?.keepSecondPiece) {
    removeSet.add(pieceBId);
  }

  const nextPieces = [
    ...doc.pieces.filter(p => !removeSet.has(p.id)),
    resultPiece
  ];
  const nextSewing = doc.sewingLines.filter(
    s => !removeSet.has(s.a.pieceId) && !removeSet.has(s.b.pieceId)
  );
  const nextFeatures = doc.features?.filter(f => !removeSet.has(f.pieceId));
  const nextInternalLines = doc.internalLines?.filter(l => !removeSet.has(l.pieceId));

  return {
    ok: true,
    resultPieceId,
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: nextPieces,
      sewingLines: nextSewing,
      ...(nextFeatures ? { features: nextFeatures } : {}),
      ...(nextInternalLines ? { internalLines: nextInternalLines } : {})
    }
  };
}

// ---------------------------------------------------------------------------
// IMMUTABLE UNDO / REDO HISTORY STACK
// ---------------------------------------------------------------------------

export interface HistoryEntry<T> {
  readonly state: T;
  readonly label: string;
}

export interface PatternHistoryState<T> {
  readonly past: readonly HistoryEntry<T>[];
  readonly present: HistoryEntry<T>;
  readonly future: readonly HistoryEntry<T>[];
  readonly maxDepth: number;
}

export function createHistoryState<T>(
  initial: T,
  label = 'Initial Pattern',
  maxDepth = 50
): PatternHistoryState<T> {
  return {
    past: [],
    present: { state: initial, label },
    future: [],
    maxDepth: Math.max(5, maxDepth)
  };
}

export function pushHistoryState<T>(
  history: PatternHistoryState<T>,
  next: T,
  label = 'Edit'
): PatternHistoryState<T> {
  if (Object.is(history.present.state, next)) return history;
  const nextPast = [...history.past, history.present];
  if (nextPast.length > history.maxDepth) {
    nextPast.splice(0, nextPast.length - history.maxDepth);
  }
  return {
    ...history,
    past: nextPast,
    present: { state: next, label },
    future: []
  };
}

/**
 * Updates `present` in place without pushing a new undo snapshot (used during live pointer drags;
 * push the pre-drag snapshot once before calling this or commit once on pointer up).
 */
export function replacePresentHistoryState<T>(
  history: PatternHistoryState<T>,
  next: T,
  label?: string
): PatternHistoryState<T> {
  return {
    ...history,
    present: { state: next, label: label ?? history.present.label }
  };
}

export function undoHistoryState<T>(history: PatternHistoryState<T>): PatternHistoryState<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, history.maxDepth)
  };
}

export function redoHistoryState<T>(history: PatternHistoryState<T>): PatternHistoryState<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    ...history,
    past: [...history.past, history.present].slice(-history.maxDepth),
    present: next,
    future: history.future.slice(1)
  };
}

export function canUndoHistory<T>(history: PatternHistoryState<T>): boolean {
  return history.past.length > 0;
}

export function canRedoHistory<T>(history: PatternHistoryState<T>): boolean {
  return history.future.length > 0;
}
