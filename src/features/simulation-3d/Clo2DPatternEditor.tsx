/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  GitCommitHorizontal,
  Layers,
  Link2,
  Maximize2,
  MousePointer2,
  PenTool,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Spline,
  Square,
  Trash2,
  X
} from 'lucide-react';
import {
  ANATOMICAL_BAND_SPECS,
  EDGE_FINISH_PRESETS,
  SEAM_TYPE_SPECS,
  addPattern2DSewingLine,
  applyPattern2DEdgeFinishPreset,
  autoApplyContactEdgeFinishes,
  autoApplyStayTapeToStructuralSeams,
  clearAllPattern2DSewingLines,
  computeEdgeArcLengthCm,
  computePolygonAreaCm2,
  createPattern2DPolygonPiece,
  createPattern2DRectanglePiece,
  deletePattern2DPiece,
  deletePattern2DSewingLine,
  deleteVertexFromPattern2DPiece,
  duplicatePattern2DPiece,
  evaluateEdgePointBoard,
  evaluateEdgeTangent,
  findEdgeParameterForArcLengthCm,
  flipAllPattern2DNormals,
  flipPattern2DPieceNormal,
  getPieceLocalBoundsCm,
  hitTestPattern2DEdge,
  hitTestPattern2DFace,
  hitTestPattern2DSewing,
  hitTestPattern2DVertex,
  insertVertexOnPattern2DEdge,
  inspectAnatomicalContactBands,
  movePattern2DEdge,
  movePattern2DPieceOnBoard,
  movePattern2DVertex,
  projectPointOntoEdgeBoard,
  samplePieceContourLocal,
  setPattern2DEdgeCurveControl,
  setPattern2DEdgeFinish,
  updateAllPattern2DSewingStrength,
  updateAnatomicalContactBand,
  updatePattern2DPieceMeta,
  updatePattern2DSewingLine,
  type AnatomicalBandZone,
  type Pattern2DArrangementZone,
  type Pattern2DDocument,
  type Pattern2DEdgeFinish,
  type Pattern2DEdgeFinishPreset,
  type Pattern2DPiece,
  type Pattern2DPoint,
  type Pattern2DSeamPress,
  type Pattern2DSeamType,
  type Pattern2DSewingLine,
  type Pattern2DToolId
} from './runtime/pattern-2d-cad-engine';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

const ARRANGEMENT_ZONE_OPTIONS: ReadonlyArray<{
  readonly value: Pattern2DArrangementZone;
  readonly label: string;
}> = [
  { value: 'skirt-front', label: 'Skirt Front' },
  { value: 'skirt-back-left', label: 'Skirt Back Left' },
  { value: 'skirt-back-right', label: 'Skirt Back Right' },
  { value: 'skirt-back', label: 'Skirt Back' },
  { value: 'waistband-front', label: 'Waistband Front' },
  { value: 'waistband-back', label: 'Waistband Back' },
  { value: 'bodice-front', label: 'Bodice Front' },
  { value: 'bodice-back', label: 'Bodice Back' },
  { value: 'neck-band', label: 'Neck Rib Band' },
  { value: 'jacket-front-left', label: 'Blazer Front Left' },
  { value: 'jacket-front-right', label: 'Blazer Front Right' },
  { value: 'jacket-back', label: 'Blazer Back' },
  { value: 'sleeve-left', label: 'Left Sleeve' },
  { value: 'sleeve-right', label: 'Right Sleeve' },
  { value: 'cuff-left', label: 'Left Wrist Cuff' },
  { value: 'cuff-right', label: 'Right Wrist Cuff' },
  { value: 'leg-front-left', label: 'Leg Front Left' },
  { value: 'leg-front-right', label: 'Leg Front Right' },
  { value: 'leg-back-left', label: 'Leg Back Left' },
  { value: 'leg-back-right', label: 'Leg Back Right' },
  { value: 'ankle-left', label: 'Left Ankle Cuff' },
  { value: 'ankle-right', label: 'Right Ankle Cuff' },
  { value: 'simple-cloth', label: 'Simple Cloth Sheet' },
  { value: 'custom-front', label: 'Custom Front' },
  { value: 'custom-back', label: 'Custom Back' }
];

interface ViewBoxState {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface FreeSewDraftState {
  readonly step: 1 | 2 | 3;
  readonly pieceAId: string;
  readonly edgeAIndex: number;
  readonly tStartA: number;
  readonly tEndA?: number;
  readonly lengthACm?: number;
  readonly pieceBId?: string;
  readonly edgeBIndex?: number;
  readonly tStartB?: number;
  readonly matchTB?: number;
}

interface SegmentSewDraftState {
  readonly pieceAId: string;
  readonly edgeAIndex: number;
}

type DragOperation =
  | {
      readonly kind: 'pan';
      readonly startClientX: number;
      readonly startClientY: number;
      readonly startViewBox: ViewBoxState;
    }
  | {
      readonly kind: 'move-face';
      readonly pieceId: string;
      readonly lastBoard: Pattern2DPoint;
    }
  | {
      readonly kind: 'move-vertex';
      readonly pieceId: string;
      readonly vertexIndex: number;
    }
  | {
      readonly kind: 'move-edge';
      readonly pieceId: string;
      readonly edgeIndex: number;
      readonly lastBoard: Pattern2DPoint;
    }
  | {
      readonly kind: 'move-curve';
      readonly pieceId: string;
      readonly edgeIndex: number;
    }
  | {
      readonly kind: 'create-rect';
      readonly startBoard: Pattern2DPoint;
      readonly currentBoard: Pattern2DPoint;
    };

function buildPieceSvgPath(piece: Pattern2DPiece): string {
  const n = piece.vertices.length;
  if (n < 2) return '';
  const parts: string[] = [];
  const p0 = piece.vertices[0];
  parts.push(`M ${(piece.boardX + p0.x).toFixed(2)} ${(piece.boardY + p0.y).toFixed(2)}`);
  for (let i = 0; i < n; i++) {
    const b = piece.vertices[(i + 1) % n];
    const curve = piece.edgeCurves[i];
    const bx = piece.boardX + b.x;
    const by = piece.boardY + b.y;
    if (curve) {
      const cx = piece.boardX + curve.cpX;
      const cy = piece.boardY + curve.cpY;
      parts.push(`Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}`);
    } else {
      parts.push(`L ${bx.toFixed(2)} ${by.toFixed(2)}`);
    }
  }
  parts.push('Z');
  return parts.join(' ');
}

function buildEdgeSubPath(
  piece: Pattern2DPiece,
  edgeIndex: number,
  tStart = 0,
  tEnd = 1,
  samples = 18
): string {
  const pts: string[] = [];
  for (let s = 0; s <= samples; s++) {
    const t = tStart + (tEnd - tStart) * (s / samples);
    const p = evaluateEdgePointBoard(piece, edgeIndex, t);
    pts.push(`${s === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`);
  }
  return pts.join(' ');
}

function computeDocumentBounds(doc: Pattern2DDocument): ViewBoxState {
  if (doc.pieces.length === 0) {
    return { x: -10, y: -10, w: 120, h: 120 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const piece of doc.pieces) {
    const b = getPieceLocalBoundsCm(piece);
    minX = Math.min(minX, piece.boardX + b.minX);
    minY = Math.min(minY, piece.boardY + b.minY);
    maxX = Math.max(maxX, piece.boardX + b.maxX);
    maxY = Math.max(maxY, piece.boardY + b.maxY);
  }
  const padX = Math.max(12, (maxX - minX) * 0.14);
  const padY = Math.max(12, (maxY - minY) * 0.14);
  return {
    x: minX - padX,
    y: minY - padY,
    w: Math.max(40, maxX - minX + padX * 2),
    h: Math.max(40, maxY - minY + padY * 2)
  };
}

function buildNotchTrianglePoints(
  pt: Pattern2DPoint,
  tangent: Pattern2DPoint,
  size: number
): string {
  const nx = -tangent.y;
  const ny = tangent.x;
  const tipX = pt.x + tangent.x * size * 1.15;
  const tipY = pt.y + tangent.y * size * 1.15;
  const baseX = pt.x - tangent.x * size * 0.65;
  const baseY = pt.y - tangent.y * size * 0.65;
  const p2x = baseX + nx * size * 0.72;
  const p2y = baseY + ny * size * 0.72;
  const p3x = baseX - nx * size * 0.72;
  const p3y = baseY - ny * size * 0.72;
  return `${tipX.toFixed(2)},${tipY.toFixed(2)} ${p2x.toFixed(2)},${p2y.toFixed(2)} ${p3x.toFixed(2)},${p3y.toFixed(2)}`;
}

const TOOL_GROUPS: ReadonlyArray<{
  readonly group: string;
  readonly items: ReadonlyArray<{
    readonly id: Pattern2DToolId;
    readonly label: string;
    readonly keyHint: string;
    readonly title: string;
    readonly Icon: React.FC<{ className?: string }>;
  }>;
}> = [
  {
    group: 'Select',
    items: [
      {
        id: 'select-face',
        label: 'Face',
        keyHint: 'A',
        title: 'Transform / Select Face Pattern (A) — Click to select, drag to move piece',
        Icon: MousePointer2
      },
      {
        id: 'select-edge',
        label: 'Edge',
        keyHint: 'E',
        title: 'Edit Edge & Bezier Curvature (E) — Drag edges or drag cyan Bezier handle to curve',
        Icon: Spline
      },
      {
        id: 'select-vertex',
        label: 'Vertex',
        keyHint: 'Z',
        title: 'Edit Pattern Vertices (Z) — Click & drag vertices to reshape pattern',
        Icon: GitCommitHorizontal
      }
    ]
  },
  {
    group: 'Create',
    items: [
      {
        id: 'create-polygon',
        label: 'Poly',
        keyHint: 'G',
        title: 'Create Polygon Pattern (G) — Click points on board, click start point or Finish to close',
        Icon: PenTool
      },
      {
        id: 'create-rect',
        label: 'Rect',
        keyHint: 'R',
        title: 'Create Rectangle Pattern (R) — Click and drag to draft a new panel',
        Icon: Square
      },
      {
        id: 'add-point',
        label: '+Pt',
        keyHint: 'X',
        title: 'Add Point / Split Edge (X) — Click any edge to insert a new vertex',
        Icon: PlusCircle
      }
    ]
  },
  {
    group: 'Sew & Edge',
    items: [
      {
        id: 'segment-sewing',
        label: 'Seg Sew',
        keyHint: 'N',
        title: 'Segment Sewing (N) — Click Edge A then Edge B to stitch full segments',
        Icon: Link2
      },
      {
        id: 'free-sewing',
        label: 'Free Sew',
        keyHint: 'M',
        title: 'Free Sewing (M) — Pick Start & End on Edge A, then Start & End on Edge B with auto-length match tick',
        Icon: Scissors
      },
      {
        id: 'edit-sewing',
        label: 'Edit Sew',
        keyHint: 'B',
        title: 'Edit Sewing Lines (B) — Click a seam to tune type, strength, fold angle, gather, or delete',
        Icon: Sliders
      },
      {
        id: 'edge-finish',
        label: 'Edge Fold',
        keyHint: 'K',
        title: 'Edge Fold & Contact Elastic (K) — Click any open edge to apply Neck, Wrist, Waist/Hip, Ankle, or Hem folding & elastic grip',
        Icon: Layers
      }
    ]
  }
];

/**
 * Interactive CLO3D-Grade 2D Pattern Creation, Face/Edge/Vertex Editing & Sewing Studio.
 * Synchronizes directly with the 3D Constrained Delaunay Cloth Solver in real time.
 */
export const Clo2DPatternEditor: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const doc = sim.pattern2DDocument;
  const tool = sim.pattern2DTool;
  const selection = sim.pattern2DSelection;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewBox, setViewBox] = useState<ViewBoxState>(() => computeDocumentBounds(doc));
  const [cursorBoard, setCursorBoard] = useState<Pattern2DPoint>({ x: 0, y: 0 });
  const [hoverEdge, setHoverEdge] = useState<{
    pieceId: string;
    edgeIndex: number;
    t: number;
    point: Pattern2DPoint;
  } | null>(null);
  const [hoverVertex, setHoverVertex] = useState<{
    pieceId: string;
    vertexIndex: number;
  } | null>(null);
  const [hoverSewingId, setHoverSewingId] = useState<string | null>(null);

  const [dragOp, setDragOp] = useState<DragOperation | null>(null);
  const [polyPoints, setPolyPoints] = useState<Pattern2DPoint[]>([]);
  const [segDraft, setSegDraft] = useState<SegmentSewDraftState | null>(null);
  const [freeDraft, setFreeDraft] = useState<FreeSewDraftState | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const lastArchetypeRef = useRef<string>(doc.archetypeId);
  useEffect(() => {
    if (doc.archetypeId !== lastArchetypeRef.current) {
      lastArchetypeRef.current = doc.archetypeId;
      setViewBox(computeDocumentBounds(doc));
      setPolyPoints([]);
      setSegDraft(null);
      setFreeDraft(null);
    }
  }, [doc]);

  // Clear in-progress multi-step drafts whenever switching tools
  useEffect(() => {
    setPolyPoints([]);
    setSegDraft(null);
    setFreeDraft(null);
  }, [tool]);

  const boardUnitsPerPx = useMemo(() => {
    const svg = svgRef.current;
    const widthPx = svg ? Math.max(240, svg.clientWidth) : 460;
    return viewBox.w / widthPx;
  }, [viewBox.w]);

  const handleFitView = useCallback(() => {
    setViewBox(computeDocumentBounds(doc));
  }, [doc]);

  const clientToBoard = useCallback(
    (clientX: number, clientY: number): Pattern2DPoint => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      const scale = Math.min(rect.width / viewBox.w, rect.height / viewBox.h);
      const renderedW = viewBox.w * scale;
      const renderedH = viewBox.h * scale;
      const offsetX = rect.left + (rect.width - renderedW) * 0.5;
      const offsetY = rect.top + (rect.height - renderedH) * 0.5;
      return {
        x: viewBox.x + (clientX - offsetX) / scale,
        y: viewBox.y + (clientY - offsetY) / scale
      };
    },
    [viewBox]
  );

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  const finishPolygonCreation = useCallback(() => {
    if (polyPoints.length < 3) {
      flashNotice('Place at least 3 points to close a polygon pattern.');
      return;
    }
    const result = createPattern2DPolygonPiece(doc, polyPoints, 'custom-front');
    if (!result) {
      flashNotice('Polygon area is too small — spread points further apart.');
      return;
    }
    sim.updatePattern2DDocument(() => result.doc, { immediateSync: true });
    sim.setPattern2DSelection({ kind: 'face', pieceId: result.pieceId });
    setPolyPoints([]);
    flashNotice('Created new polygon pattern and synced to 3D.');
  }, [doc, flashNotice, polyPoints, sim]);

  // Scoped 2D Editor Keyboard Shortcuts (CLO3D hotkeys)
  const handleEditorKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        e.preventDefault();
        setPolyPoints([]);
        setSegDraft(null);
        setFreeDraft(null);
        sim.setPattern2DSelection({ kind: 'none' });
      } else if (k === 'enter' && tool === 'create-polygon' && polyPoints.length >= 3) {
        e.preventDefault();
        finishPolygonCreation();
      } else if (k === 'a') {
        e.preventDefault();
        sim.setPattern2DTool('select-face');
      } else if (k === 'e') {
        e.preventDefault();
        sim.setPattern2DTool('select-edge');
      } else if (k === 'z') {
        e.preventDefault();
        sim.setPattern2DTool('select-vertex');
      } else if (k === 'g') {
        e.preventDefault();
        sim.setPattern2DTool('create-polygon');
      } else if (k === 'r') {
        e.preventDefault();
        sim.setPattern2DTool('create-rect');
      } else if (k === 'x') {
        e.preventDefault();
        sim.setPattern2DTool('add-point');
      } else if (k === 'n') {
        e.preventDefault();
        sim.setPattern2DTool('segment-sewing');
      } else if (k === 'm') {
        e.preventDefault();
        sim.setPattern2DTool('free-sewing');
      } else if (k === 'b') {
        e.preventDefault();
        sim.setPattern2DTool('edit-sewing');
      } else if (k === 'k') {
        e.preventDefault();
        sim.setPattern2DTool('edge-finish');
      } else if (k === 'f') {
        e.preventDefault();
        if (selection.kind === 'face' || selection.kind === 'edge' || selection.kind === 'vertex') {
          sim.updatePattern2DDocument(
            prev => flipPattern2DPieceNormal(prev, selection.pieceId),
            { immediateSync: true }
          );
          flashNotice('Flipped surface normal for selected pattern piece.');
        } else {
          sim.updatePattern2DDocument(prev => flipAllPattern2DNormals(prev), { immediateSync: true });
          flashNotice('Flipped 3D surface normals for all pattern pieces.');
        }
      } else if (k === 'backspace' || k === 'delete') {
        if (selection.kind === 'sewing') {
          e.preventDefault();
          sim.updatePattern2DDocument(prev => deletePattern2DSewingLine(prev, selection.sewingId), {
            immediateSync: true
          });
          sim.setPattern2DSelection({ kind: 'none' });
        } else if (selection.kind === 'vertex') {
          e.preventDefault();
          sim.updatePattern2DDocument(
            prev => deleteVertexFromPattern2DPiece(prev, selection.pieceId, selection.vertexIndex),
            { immediateSync: true }
          );
          sim.setPattern2DSelection({ kind: 'none' });
        } else if (selection.kind === 'face' && doc.pieces.length > 1) {
          e.preventDefault();
          sim.updatePattern2DDocument(prev => deletePattern2DPiece(prev, selection.pieceId), {
            immediateSync: true
          });
          sim.setPattern2DSelection({ kind: 'none' });
        }
      }
    },
    [doc.pieces.length, finishPolygonCreation, polyPoints.length, selection, sim, tool]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      const pt = clientToBoard(e.clientX, e.clientY);
      const factor = e.deltaY > 0 ? 1.12 : 0.89;
      setViewBox(prev => {
        const nextW = Math.max(24, Math.min(480, prev.w * factor));
        const nextH = Math.max(24, Math.min(480, prev.h * factor));
        const rx = (pt.x - prev.x) / prev.w;
        const ry = (pt.y - prev.y) / prev.h;
        return {
          x: pt.x - rx * nextW,
          y: pt.y - ry * nextH,
          w: nextW,
          h: nextH
        };
      });
    },
    [clientToBoard]
  );

  // Compute current selected edge's Bezier handle position (in board cm) for direct curve dragging
  const selectedEdgeCurveHandle = useMemo(() => {
    if (tool !== 'select-edge' || selection.kind !== 'edge') return null;
    const piece = doc.pieces.find(p => p.id === selection.pieceId);
    if (!piece) return null;
    const midPt = evaluateEdgePointBoard(piece, selection.edgeIndex, 0.5);
    const existing = piece.edgeCurves[selection.edgeIndex];
    const a = piece.vertices[selection.edgeIndex];
    const b = piece.vertices[(selection.edgeIndex + 1) % piece.vertices.length];
    if (!a || !b) return null;
    const ctrlBoard: Pattern2DPoint = existing
      ? { x: piece.boardX + existing.cpX, y: piece.boardY + existing.cpY }
      : {
          x: piece.boardX + (a.x + b.x) * 0.5,
          y: piece.boardY + (a.y + b.y) * 0.5
        };
    return {
      pieceId: piece.id,
      edgeIndex: selection.edgeIndex,
      midPt,
      ctrlBoard,
      isCurved: Boolean(existing)
    };
  }, [doc.pieces, selection, tool]);

  const handleBoardPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      // Middle-click or Alt+Left-click pans board
      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragOp({
          kind: 'pan',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startViewBox: viewBox
        });
        return;
      }
      if (e.button !== 0) return;

      const boardPt = clientToBoard(e.clientX, e.clientY);
      const hitTolVertex = Math.max(2.6, boardUnitsPerPx * 11);
      const hitTolEdge = Math.max(2.4, boardUnitsPerPx * 10);

      // 1. CREATE RECTANGLE
      if (tool === 'create-rect') {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragOp({
          kind: 'create-rect',
          startBoard: boardPt,
          currentBoard: boardPt
        });
        return;
      }

      // 2. CREATE POLYGON
      if (tool === 'create-polygon') {
        if (polyPoints.length >= 3) {
          const first = polyPoints[0];
          const closeDist = Math.hypot(boardPt.x - first.x, boardPt.y - first.y);
          if (closeDist <= hitTolVertex * 1.35) {
            finishPolygonCreation();
            return;
          }
        }
        setPolyPoints(prev => [
          ...prev,
          { x: Number(boardPt.x.toFixed(1)), y: Number(boardPt.y.toFixed(1)) }
        ]);
        return;
      }

      // 3. ADD POINT ON EDGE (SPLIT)
      if (tool === 'add-point') {
        const edgeHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.2);
        if (edgeHit) {
          const clampedT = Math.max(0.08, Math.min(0.92, edgeHit.t));
          sim.updatePattern2DDocument(
            prev => insertVertexOnPattern2DEdge(prev, edgeHit.pieceId, edgeHit.edgeIndex, clampedT),
            { immediateSync: true }
          );
          sim.setPattern2DSelection({
            kind: 'vertex',
            pieceId: edgeHit.pieceId,
            vertexIndex: edgeHit.edgeIndex + 1
          });
          flashNotice(`Inserted vertex on edge #${edgeHit.edgeIndex + 1}`);
        }
        return;
      }

      // 4. SEGMENT SEWING (N)
      if (tool === 'segment-sewing') {
        const edgeHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.3);
        if (!edgeHit) {
          setSegDraft(null);
          return;
        }
        if (!segDraft) {
          setSegDraft({ pieceAId: edgeHit.pieceId, edgeAIndex: edgeHit.edgeIndex });
          sim.setPattern2DSelection({
            kind: 'edge',
            pieceId: edgeHit.pieceId,
            edgeIndex: edgeHit.edgeIndex
          });
          return;
        }
        if (segDraft.pieceAId === edgeHit.pieceId && segDraft.edgeAIndex === edgeHit.edgeIndex) {
          setSegDraft(null);
          return;
        }
        const added = addPattern2DSewingLine(doc, {
          kind: 'segment',
          a: { pieceId: segDraft.pieceAId, edgeIndex: segDraft.edgeAIndex, tStart: 0, tEnd: 1 },
          b: { pieceId: edgeHit.pieceId, edgeIndex: edgeHit.edgeIndex, tStart: 0, tEnd: 1 }
        });
        sim.updatePattern2DDocument(() => added.doc, { immediateSync: true });
        sim.setPattern2DSelection({ kind: 'sewing', sewingId: added.sewingId });
        setSegDraft(null);
        flashNotice('Created Segment Sewing line & updated 3D mesh.');
        return;
      }

      // 5. FREE SEWING (M) — 4-Click CLO3D Partial Edge Sewing with Auto-Length Match Tick
      if (tool === 'free-sewing') {
        const edgeHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.35);
        if (!edgeHit) return;
        const piece = doc.pieces.find(p => p.id === edgeHit.pieceId);
        if (!piece) return;

        if (!freeDraft) {
          setFreeDraft({
            step: 1,
            pieceAId: edgeHit.pieceId,
            edgeAIndex: edgeHit.edgeIndex,
            tStartA: edgeHit.t
          });
          return;
        }

        if (freeDraft.step === 1) {
          if (edgeHit.pieceId !== freeDraft.pieceAId || edgeHit.edgeIndex !== freeDraft.edgeAIndex) {
            setFreeDraft({
              step: 1,
              pieceAId: edgeHit.pieceId,
              edgeAIndex: edgeHit.edgeIndex,
              tStartA: edgeHit.t
            });
            return;
          }
          const tA0 = Math.min(freeDraft.tStartA, edgeHit.t);
          const tA1 = Math.max(freeDraft.tStartA, edgeHit.t);
          const finalT1 = Math.abs(tA1 - tA0) < 0.04 ? Math.min(1, tA0 + 0.35) : tA1;
          const lenACm = computeEdgeArcLengthCm(piece, freeDraft.edgeAIndex, tA0, finalT1);
          setFreeDraft({
            step: 2,
            pieceAId: freeDraft.pieceAId,
            edgeAIndex: freeDraft.edgeAIndex,
            tStartA: tA0,
            tEndA: finalT1,
            lengthACm: lenACm
          });
          return;
        }

        if (freeDraft.step === 2) {
          const lenA = freeDraft.lengthACm ?? 12;
          const forwardT = findEdgeParameterForArcLengthCm(piece, edgeHit.edgeIndex, edgeHit.t, lenA, 1);
          const backwardT = findEdgeParameterForArcLengthCm(
            piece,
            edgeHit.edgeIndex,
            edgeHit.t,
            lenA,
            -1
          );
          const fwdLen = computeEdgeArcLengthCm(piece, edgeHit.edgeIndex, edgeHit.t, forwardT);
          const bwdLen = computeEdgeArcLengthCm(piece, edgeHit.edgeIndex, backwardT, edgeHit.t);
          const matchTB = Math.abs(fwdLen - lenA) <= Math.abs(bwdLen - lenA) ? forwardT : backwardT;
          setFreeDraft({
            ...freeDraft,
            step: 3,
            pieceBId: edgeHit.pieceId,
            edgeBIndex: edgeHit.edgeIndex,
            tStartB: edgeHit.t,
            matchTB
          });
          return;
        }

        if (freeDraft.step === 3 && freeDraft.pieceBId && freeDraft.edgeBIndex !== undefined) {
          const pieceB = doc.pieces.find(p => p.id === freeDraft.pieceBId);
          if (!pieceB) {
            setFreeDraft(null);
            return;
          }
          const projB = projectPointOntoEdgeBoard(pieceB, freeDraft.edgeBIndex, boardPt.x, boardPt.y);
          let endTB = projB.t;
          if (freeDraft.matchTB !== undefined && Math.abs(endTB - freeDraft.matchTB) < 0.08) {
            endTB = freeDraft.matchTB;
          }
          const rawStartB = freeDraft.tStartB ?? 0;
          const isReversed = endTB < rawStartB;
          const tB0 = Math.min(rawStartB, endTB);
          const tB1 = Math.max(rawStartB, endTB);
          const finalTB1 = Math.abs(tB1 - tB0) < 0.04 ? Math.min(1, tB0 + 0.35) : tB1;

          const added = addPattern2DSewingLine(doc, {
            kind: 'free',
            a: {
              pieceId: freeDraft.pieceAId,
              edgeIndex: freeDraft.edgeAIndex,
              tStart: freeDraft.tStartA,
              tEnd: freeDraft.tEndA ?? 1
            },
            b: {
              pieceId: freeDraft.pieceBId,
              edgeIndex: freeDraft.edgeBIndex,
              tStart: tB0,
              tEnd: finalTB1
            },
            reversed: isReversed
          });
          sim.updatePattern2DDocument(() => added.doc, { immediateSync: true });
          sim.setPattern2DSelection({ kind: 'sewing', sewingId: added.sewingId });
          setFreeDraft(null);
          flashNotice('Created Free Sewing seam & synced to 3D.');
          return;
        }
        return;
      }

      // 6. EDIT SEWING (B)
      if (tool === 'edit-sewing') {
        const sewHit = hitTestPattern2DSewing(doc, boardPt.x, boardPt.y, hitTolEdge * 1.4);
        if (sewHit) {
          sim.setPattern2DSelection({ kind: 'sewing', sewingId: sewHit.id });
        } else {
          sim.setPattern2DSelection({ kind: 'none' });
        }
        return;
      }

      // 6B. EDGE FOLD & CONTACT ELASTIC FINISH (K)
      if (tool === 'edge-finish') {
        const edgeHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.4);
        if (edgeHit) {
          sim.setPattern2DSelection({
            kind: 'edge',
            pieceId: edgeHit.pieceId,
            edgeIndex: edgeHit.edgeIndex
          });
        } else {
          sim.setPattern2DSelection({ kind: 'none' });
        }
        return;
      }

      // 7. SELECT / EDIT VERTEX (Z)
      if (tool === 'select-vertex') {
        const vHit = hitTestPattern2DVertex(doc, boardPt.x, boardPt.y, hitTolVertex * 1.25);
        if (vHit) {
          sim.setPattern2DSelection({
            kind: 'vertex',
            pieceId: vHit.pieceId,
            vertexIndex: vHit.vertexIndex
          });
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragOp({
            kind: 'move-vertex',
            pieceId: vHit.pieceId,
            vertexIndex: vHit.vertexIndex
          });
          return;
        }
        const fHit = hitTestPattern2DFace(doc, boardPt.x, boardPt.y);
        if (fHit) {
          sim.setPattern2DSelection({ kind: 'face', pieceId: fHit.id });
        } else {
          sim.setPattern2DSelection({ kind: 'none' });
        }
        return;
      }

      // 8. SELECT / EDIT EDGE & BEZIER CURVATURE (E)
      if (tool === 'select-edge') {
        if (selectedEdgeCurveHandle) {
          const distCtrl = Math.hypot(
            boardPt.x - selectedEdgeCurveHandle.ctrlBoard.x,
            boardPt.y - selectedEdgeCurveHandle.ctrlBoard.y
          );
          const distMid = Math.hypot(
            boardPt.x - selectedEdgeCurveHandle.midPt.x,
            boardPt.y - selectedEdgeCurveHandle.midPt.y
          );
          if (Math.min(distCtrl, distMid) <= hitTolVertex * 1.35) {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragOp({
              kind: 'move-curve',
              pieceId: selectedEdgeCurveHandle.pieceId,
              edgeIndex: selectedEdgeCurveHandle.edgeIndex
            });
            return;
          }
        }
        const edgeHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.25);
        if (edgeHit) {
          sim.setPattern2DSelection({
            kind: 'edge',
            pieceId: edgeHit.pieceId,
            edgeIndex: edgeHit.edgeIndex
          });
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragOp({
            kind: 'move-edge',
            pieceId: edgeHit.pieceId,
            edgeIndex: edgeHit.edgeIndex,
            lastBoard: boardPt
          });
          return;
        }
        const sewHit = hitTestPattern2DSewing(doc, boardPt.x, boardPt.y, hitTolEdge);
        if (sewHit) {
          sim.setPattern2DSelection({ kind: 'sewing', sewingId: sewHit.id });
        } else {
          sim.setPattern2DSelection({ kind: 'none' });
        }
        return;
      }

      // 9. SELECT / TRANSFORM FACE (A)
      const faceHit = hitTestPattern2DFace(doc, boardPt.x, boardPt.y);
      if (faceHit) {
        sim.setPattern2DSelection({ kind: 'face', pieceId: faceHit.id });
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragOp({
          kind: 'move-face',
          pieceId: faceHit.id,
          lastBoard: boardPt
        });
        return;
      }

      // Click empty space in Face mode: check sewing line or pan board
      const sewHit = hitTestPattern2DSewing(doc, boardPt.x, boardPt.y, hitTolEdge);
      if (sewHit) {
        sim.setPattern2DSelection({ kind: 'sewing', sewingId: sewHit.id });
        return;
      }
      sim.setPattern2DSelection({ kind: 'none' });
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragOp({
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startViewBox: viewBox
      });
    },
    [
      boardUnitsPerPx,
      clientToBoard,
      doc,
      finishPolygonCreation,
      flashNotice,
      freeDraft,
      polyPoints,
      segDraft,
      selectedEdgeCurveHandle,
      sim,
      tool,
      viewBox
    ]
  );

  const handleBoardPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const boardPt = clientToBoard(e.clientX, e.clientY);
      setCursorBoard(boardPt);

      if (dragOp) {
        if (dragOp.kind === 'pan') {
          const svg = svgRef.current;
          if (!svg) return;
          const rect = svg.getBoundingClientRect();
          const scale = Math.min(
            rect.width / dragOp.startViewBox.w,
            rect.height / dragOp.startViewBox.h
          );
          const dx = (e.clientX - dragOp.startClientX) / Math.max(0.01, scale);
          const dy = (e.clientY - dragOp.startClientY) / Math.max(0.01, scale);
          setViewBox({
            ...dragOp.startViewBox,
            x: dragOp.startViewBox.x - dx,
            y: dragOp.startViewBox.y - dy
          });
          return;
        }

        if (dragOp.kind === 'move-face') {
          const dx = boardPt.x - dragOp.lastBoard.x;
          const dy = boardPt.y - dragOp.lastBoard.y;
          if (Math.hypot(dx, dy) > 0.05) {
            setDragOp({ ...dragOp, lastBoard: boardPt });
            sim.updatePattern2DDocument(prev =>
              movePattern2DPieceOnBoard(prev, dragOp.pieceId, dx, dy)
            );
          }
          return;
        }

        if (dragOp.kind === 'move-vertex') {
          const piece = doc.pieces.find(p => p.id === dragOp.pieceId);
          if (!piece) return;
          const localX = boardPt.x - piece.boardX;
          const localY = boardPt.y - piece.boardY;
          sim.updatePattern2DDocument(prev =>
            movePattern2DVertex(prev, dragOp.pieceId, dragOp.vertexIndex, localX, localY)
          );
          return;
        }

        if (dragOp.kind === 'move-edge') {
          const dx = boardPt.x - dragOp.lastBoard.x;
          const dy = boardPt.y - dragOp.lastBoard.y;
          if (Math.hypot(dx, dy) > 0.05) {
            setDragOp({ ...dragOp, lastBoard: boardPt });
            sim.updatePattern2DDocument(prev =>
              movePattern2DEdge(prev, dragOp.pieceId, dragOp.edgeIndex, dx, dy)
            );
          }
          return;
        }

        if (dragOp.kind === 'move-curve') {
          const piece = doc.pieces.find(p => p.id === dragOp.pieceId);
          if (!piece) return;
          sim.updatePattern2DDocument(prev =>
            setPattern2DEdgeCurveControl(prev, dragOp.pieceId, dragOp.edgeIndex, {
              cpX: boardPt.x - piece.boardX,
              cpY: boardPt.y - piece.boardY
            })
          );
          return;
        }

        if (dragOp.kind === 'create-rect') {
          setDragOp({ ...dragOp, currentBoard: boardPt });
          return;
        }
      }

      // Live hover feedback tailored to the active tool
      const hitTolVertex = Math.max(2.6, boardUnitsPerPx * 11);
      const hitTolEdge = Math.max(2.4, boardUnitsPerPx * 10);

      if (tool === 'select-vertex') {
        const vHit = hitTestPattern2DVertex(doc, boardPt.x, boardPt.y, hitTolVertex * 1.2);
        setHoverVertex(vHit ? { pieceId: vHit.pieceId, vertexIndex: vHit.vertexIndex } : null);
        setHoverEdge(null);
        setHoverSewingId(null);
      } else if (
        tool === 'select-edge' ||
        tool === 'add-point' ||
        tool === 'segment-sewing' ||
        tool === 'free-sewing' ||
        tool === 'edge-finish'
      ) {
        const eHit = hitTestPattern2DEdge(doc, boardPt.x, boardPt.y, hitTolEdge * 1.3);
        setHoverEdge(
          eHit
            ? {
                pieceId: eHit.pieceId,
                edgeIndex: eHit.edgeIndex,
                t: eHit.t,
                point: eHit.pointBoard
              }
            : null
        );
        setHoverVertex(null);
        setHoverSewingId(null);
      } else if (tool === 'edit-sewing') {
        const sHit = hitTestPattern2DSewing(doc, boardPt.x, boardPt.y, hitTolEdge * 1.4);
        setHoverSewingId(sHit ? sHit.id : null);
        setHoverEdge(null);
        setHoverVertex(null);
      } else {
        setHoverEdge(null);
        setHoverVertex(null);
        setHoverSewingId(null);
      }
    },
    [boardUnitsPerPx, clientToBoard, doc, dragOp, sim, tool]
  );

  const handleBoardPointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (!dragOp) return;

      if (dragOp.kind === 'create-rect') {
        const x0 = Math.min(dragOp.startBoard.x, dragOp.currentBoard.x);
        const y0 = Math.min(dragOp.startBoard.y, dragOp.currentBoard.y);
        const w = Math.abs(dragOp.currentBoard.x - dragOp.startBoard.x);
        const h = Math.abs(dragOp.currentBoard.y - dragOp.startBoard.y);
        if (w >= 4 && h >= 4) {
          const created = createPattern2DRectanglePiece(doc, x0, y0, w, h, 'custom-front');
          sim.updatePattern2DDocument(() => created.doc, { immediateSync: true });
          sim.setPattern2DSelection({ kind: 'face', pieceId: created.pieceId });
          flashNotice(`Drafted ${w.toFixed(1)} × ${h.toFixed(1)} cm panel & synced to 3D.`);
        }
      }
      setDragOp(null);
    },
    [doc, dragOp, flashNotice, sim]
  );

  // Selected entity metadata for contextual bottom property bar
  const selectedPiece = useMemo(() => {
    if (selection.kind === 'face' || selection.kind === 'edge' || selection.kind === 'vertex') {
      return doc.pieces.find(p => p.id === selection.pieceId) ?? null;
    }
    return null;
  }, [doc.pieces, selection]);

  const selectedSewing = useMemo<Pattern2DSewingLine | null>(() => {
    if (selection.kind !== 'sewing') return null;
    return doc.sewingLines.find(s => s.id === selection.sewingId) ?? null;
  }, [doc.sewingLines, selection]);

  const selectedEdgeMetrics = useMemo(() => {
    if (selection.kind !== 'edge' || !selectedPiece) return null;
    const lenCm = computeEdgeArcLengthCm(selectedPiece, selection.edgeIndex, 0, 1);
    const hasCurve = Boolean(selectedPiece.edgeCurves[selection.edgeIndex]);
    return { lenCm, hasCurve };
  }, [selectedPiece, selection]);

  const selectedSewingMetrics = useMemo(() => {
    if (!selectedSewing) return null;
    const pA = doc.pieces.find(p => p.id === selectedSewing.a.pieceId);
    const pB = doc.pieces.find(p => p.id === selectedSewing.b.pieceId);
    if (!pA || !pB) return null;
    const lenA = computeEdgeArcLengthCm(
      pA,
      selectedSewing.a.edgeIndex,
      selectedSewing.a.tStart,
      selectedSewing.a.tEnd
    );
    const lenB = computeEdgeArcLengthCm(
      pB,
      selectedSewing.b.edgeIndex,
      selectedSewing.b.tStart,
      selectedSewing.b.tEnd
    );
    const ratio = lenB > 1e-3 ? lenA / lenB : 1;
    return { pA, pB, lenA, lenB, ratio };
  }, [doc.pieces, selectedSewing]);

  // Grid line positions in cm
  const gridLines = useMemo(() => {
    const step = viewBox.w > 190 ? 20 : viewBox.w > 95 ? 10 : 5;
    const xs: number[] = [];
    const ys: number[] = [];
    const startX = Math.floor(viewBox.x / step) * step;
    const endX = viewBox.x + viewBox.w;
    for (let x = startX; x <= endX; x += step) xs.push(x);
    const startY = Math.floor(viewBox.y / step) * step;
    const endY = viewBox.y + viewBox.h;
    for (let y = startY; y <= endY; y += step) ys.push(y);
    return { xs, ys, step };
  }, [viewBox]);

  const strokeUnit = Math.max(0.28, viewBox.w * 0.0024);

  const handleSewAndDrape = useCallback(() => {
    void sim.syncPattern2DTo3D(true).then(() => {
      sim.triggerLiveSewPanels();
    });
  }, [sim]);

  const handleCurveSelectedEdge = useCallback(() => {
    if (selection.kind !== 'edge' || !selectedPiece) return;
    const a = selectedPiece.vertices[selection.edgeIndex];
    const b = selectedPiece.vertices[(selection.edgeIndex + 1) % selectedPiece.vertices.length];
    if (!a || !b) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const offset = Math.max(2.0, len * 0.14);
    sim.updatePattern2DDocument(
      prev =>
        setPattern2DEdgeCurveControl(prev, selectedPiece.id, selection.edgeIndex, {
          cpX: (a.x + b.x) * 0.5 + nx * offset,
          cpY: (a.y + b.y) * 0.5 + ny * offset
        }),
      { immediateSync: true }
    );
  }, [selectedPiece, selection, sim]);

  const handleStraightenSelectedEdge = useCallback(() => {
    if (selection.kind !== 'edge' || !selectedPiece) return;
    sim.updatePattern2DDocument(
      prev => setPattern2DEdgeCurveControl(prev, selectedPiece.id, selection.edgeIndex, null),
      { immediateSync: true }
    );
  }, [selectedPiece, selection, sim]);

  const handleSplitSelectedEdge = useCallback(() => {
    if (selection.kind !== 'edge' || !selectedPiece) return;
    sim.updatePattern2DDocument(
      prev => insertVertexOnPattern2DEdge(prev, selectedPiece.id, selection.edgeIndex, 0.5),
      { immediateSync: true }
    );
    sim.setPattern2DSelection({
      kind: 'vertex',
      pieceId: selectedPiece.id,
      vertexIndex: selection.edgeIndex + 1
    });
  }, [selectedPiece, selection, sim]);

  return (
    <div
      data-testid="clo-2d-pattern-editor"
      tabIndex={0}
      onKeyDown={handleEditorKeyDown}
      className="w-[46%] min-w-[390px] max-w-[560px] h-full flex flex-col bg-[#F7F5F0] border-l border-neutral-300 text-neutral-900 select-none outline-none z-20 shrink-0"
    >
      {/* Top Studio Header & 2D -> 3D Pipeline Controls */}
      <div className="px-2.5 py-1.5 bg-white border-b border-neutral-300 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-[11px] font-semibold tracking-tight text-neutral-900 truncate">
            2D Pattern & Sewing
          </span>
          <span
            data-testid="sim3d-2d-stats"
            className="text-[10px] font-mono text-neutral-500 tabular-nums shrink-0"
          >
            {doc.pieces.length} pcs · {doc.sewingLines.length} seams
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="sim3d-2d-autosync-btn"
            aria-pressed={sim.pattern2DAutoSync}
            onClick={() => sim.setPattern2DAutoSync(!sim.pattern2DAutoSync)}
            title="Live Auto-Sync 2D Edits to 3D Cloth Mesh"
            className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono font-medium cursor-pointer transition-colors ${
              sim.pattern2DAutoSync
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-neutral-50 border-neutral-300 text-neutral-500'
            }`}
          >
            Auto
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-sync-btn"
            onClick={() => void sim.syncPattern2DTo3D(false)}
            title="Compile 2D Patterns & Sewing Lines into 3D Mesh Now"
            className="h-6 px-2 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sync 3D</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-arrange-btn"
            onClick={() => void sim.syncPattern2DTo3D(true)}
            title="Arrange 2D Panels around 3D Avatar with Live Sewing Threads"
            className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Arrange</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-sew-drape-btn"
            onClick={handleSewAndDrape}
            title="Arrange & Live Sew Panels onto 3D Avatar"
            className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>Sew</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-reset-btn"
            onClick={sim.resetPattern2DFromArchetype}
            title="Reset 2D Patterns to Tailored Block"
            className="h-6 w-6 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-600 flex items-center justify-center cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-close-btn"
            onClick={sim.togglePatternMiniMap}
            title="Close 2D Pattern & Sewing Editor"
            className="h-6 w-6 rounded-xs hover:bg-neutral-100 text-neutral-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* CLO3D 2D Tool Strip: Select (Face / Edge / Vertex), Create (Poly / Rect / +Pt), Sew (Seg / Free / Edit) */}
      <div
        data-testid="sim3d-2d-toolbar"
        className="px-2 py-1.5 bg-[#EFECE5] border-b border-neutral-300 flex flex-wrap items-center gap-1.5 shrink-0"
      >
        {TOOL_GROUPS.map((grp, gIdx) => (
          <React.Fragment key={grp.group}>
            {gIdx > 0 && <div className="h-4 w-px bg-neutral-300" aria-hidden="true" />}
            <div className="flex items-center gap-0.5" role="group" aria-label={grp.group}>
              {grp.items.map(({ id, label, keyHint, title, Icon }) => {
                const active = tool === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`sim3d-2d-tool-${id}`}
                    aria-pressed={active}
                    title={title}
                    onClick={() => sim.setPattern2DTool(id)}
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#C2593F] text-white shadow-xs'
                        : 'bg-white border border-neutral-300 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                    }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span>{label}</span>
                    <span
                      className={`text-[8.5px] font-mono ${active ? 'text-white/80' : 'text-neutral-400'}`}
                    >
                      {keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </React.Fragment>
        ))}

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            data-testid="sim3d-2d-auto-contact-btn"
            onClick={() => {
              sim.updatePattern2DDocument(prev => autoApplyContactEdgeFinishes(prev), {
                immediateSync: true
              });
              flashNotice('Applied elastic folding & contact grip to open neck, wrist, waist/hip, ankle & hem edges.');
            }}
            title="Auto-Apply Elastic Folding & Contact Grip on Open Neck, Wrist, Waist/Hip, Ankle & Hem Edges"
            className="h-6 px-1.5 rounded-xs bg-teal-50 border border-teal-300 hover:bg-teal-100 text-teal-900 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Layers className="w-3 h-3 shrink-0" />
            <span>Auto-Bind</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-stay-tape-btn"
            onClick={() => {
              sim.updatePattern2DDocument(prev => autoApplyStayTapeToStructuralSeams(prev), {
                immediateSync: true
              });
              flashNotice('Applied CLO3D Stay Tape reinforcement to structural shoulder, waist & zipper seams.');
            }}
            title="Apply CLO3D Non-Stretch Stay Tape to Structural Seams (Shoulders, Waistband, Zipper)"
            className="h-6 px-1.5 rounded-xs bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Link2 className="w-3 h-3 shrink-0" />
            <span>Stay Tape</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-flip-all-normals-btn"
            onClick={() => {
              sim.updatePattern2DDocument(prev => flipAllPattern2DNormals(prev), {
                immediateSync: true
              });
              flashNotice('Flipped 3D surface normals for all pattern pieces.');
            }}
            title="Flip 3D Surface Normals of All Pattern Pieces (F)"
            className="h-6 px-1.5 rounded-xs bg-white border border-neutral-300 hover:bg-neutral-100 text-neutral-700 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <FlipVertical2 className="w-3 h-3 shrink-0" />
            <span>Flip Normals</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-clear-seams-btn"
            disabled={doc.sewingLines.length === 0}
            onClick={() => {
              sim.updatePattern2DDocument(prev => clearAllPattern2DSewingLines(prev), {
                immediateSync: true
              });
              if (selection.kind === 'sewing') {
                sim.setPattern2DSelection({ kind: 'none' });
              }
              flashNotice('Removed all sewing lines — unsewn panels drop freely under gravity.');
            }}
            title="Remove All Sewing Lines (Unsewn Cloth Falls Freely)"
            className="h-6 px-1.5 rounded-xs bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span>Clear Seams</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-fit-btn"
            onClick={handleFitView}
            title="Fit All 2D Patterns to View"
            className="h-6 w-6 rounded-xs bg-white border border-neutral-300 hover:bg-neutral-100 text-neutral-600 flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Interactive Multi-Step Tool Guide Banner (Polygon Creation / Segment Sewing / Free Sewing / Edge Fold) */}
      {(tool === 'create-polygon' ||
        tool === 'segment-sewing' ||
        tool === 'free-sewing' ||
        tool === 'edge-finish' ||
        statusNotice) && (
        <div
          data-testid="sim3d-2d-tool-banner"
          className="px-2.5 py-1 bg-sky-50 border-b border-sky-200 text-[10px] text-sky-950 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="truncate font-medium">
            {statusNotice
              ? statusNotice
              : tool === 'edge-finish'
                ? 'Edge Fold & Contact Elastic (K): Click any pattern edge to fold/sew hems or bind Neck, Wrist, Waist/Hip & Ankle contact zones.'
                : tool === 'create-polygon'
                  ? polyPoints.length === 0
                    ? 'Polygon (G): Click points on the drafting board to trace a new pattern.'
                    : `Polygon (G): ${polyPoints.length} vertices placed — click start vertex or Finish to close.`
                  : tool === 'segment-sewing'
                    ? !segDraft
                      ? 'Segment Sewing (N): Click Edge A on any pattern piece.'
                      : 'Segment Sewing (N): Now click target Edge B to stitch the two segments.'
                    : !freeDraft
                      ? 'Free Sewing (M) [1/4]: Click Start point along Edge A.'
                      : freeDraft.step === 1
                        ? 'Free Sewing (M) [2/4]: Click End point along Edge A.'
                        : freeDraft.step === 2
                          ? `Free Sewing (M) [3/4]: Span A = ${(freeDraft.lengthACm ?? 0).toFixed(1)} cm — Click Start point on Edge B.`
                          : `Free Sewing (M) [4/4]: Click End on Edge B (blue tick = exact ${(freeDraft.lengthACm ?? 0).toFixed(1)} cm match).`}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {tool === 'create-polygon' && polyPoints.length >= 3 && (
              <button
                type="button"
                data-testid="sim3d-2d-finish-poly-btn"
                onClick={finishPolygonCreation}
                className="h-5 px-2 rounded-xs bg-sky-700 hover:bg-sky-800 text-white text-[9.5px] font-medium cursor-pointer"
              >
                Finish Polygon
              </button>
            )}
            {(polyPoints.length > 0 || segDraft || freeDraft) && (
              <button
                type="button"
                onClick={() => {
                  setPolyPoints([]);
                  setSegDraft(null);
                  setFreeDraft(null);
                }}
                className="h-5 px-1.5 rounded-xs border border-sky-300 bg-white hover:bg-sky-100 text-sky-900 text-[9.5px] cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Interactive SVG 2D Drafting & Sewing Canvas */}
      <div className="flex-1 min-h-0 relative overflow-hidden bg-[#F7F5F0]">
        <svg
          ref={svgRef}
          data-testid="sim3d-2d-svg-board"
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          onPointerDown={handleBoardPointerDown}
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onWheel={handleWheel}
          onDoubleClick={() => {
            if (tool === 'create-polygon' && polyPoints.length >= 3) {
              finishPolygonCreation();
            }
          }}
          className={`w-full h-full touch-none ${
            dragOp?.kind === 'pan'
              ? 'cursor-grabbing'
              : tool === 'select-face'
                ? 'cursor-default'
                : 'cursor-crosshair'
          }`}
        >
          {/* Metric 2D Drafting Grid */}
          <g stroke="#E5E0D6" strokeWidth={strokeUnit * 0.55}>
            {gridLines.xs.map(x => (
              <line key={`gx-${x}`} x1={x} y1={viewBox.y} x2={x} y2={viewBox.y + viewBox.h} />
            ))}
            {gridLines.ys.map(y => (
              <line key={`gy-${y}`} x1={viewBox.x} y1={y} x2={viewBox.x + viewBox.w} y2={y} />
            ))}
          </g>

          {/* 2D Pattern Pieces (Faces + Grainlines + Labels) */}
          {doc.pieces.map(piece => {
            const pathD = buildPieceSvgPath(piece);
            const bounds = getPieceLocalBoundsCm(piece);
            const cx = piece.boardX + (bounds.minX + bounds.maxX) * 0.5;
            const cy = piece.boardY + (bounds.minY + bounds.maxY) * 0.5;
            const isFaceSelected = selection.kind === 'face' && selection.pieceId === piece.id;
            const isPieceTargeted =
              (selection.kind === 'edge' || selection.kind === 'vertex') &&
              selection.pieceId === piece.id;
            const isThinBand = bounds.height < 10;
            const grainHalf = Math.max(4, Math.min(11, bounds.height * 0.2));

            const isFlipped = Boolean(piece.flippedNormal);
            const fillColor = isFlipped
              ? isFaceSelected
                ? '#DCE6F5'
                : '#E7EDF6'
              : isFaceSelected
                ? '#FDEEE8'
                : isPieceTargeted
                  ? '#FAF7F2'
                  : '#FFFFFF';

            return (
              <g key={piece.id} data-piece-id={piece.id} data-flipped={isFlipped ? 'true' : 'false'}>
                <path
                  d={pathD}
                  fill={fillColor}
                  stroke={isFaceSelected ? '#C2593F' : isFlipped ? '#475569' : '#2C2926'}
                  strokeWidth={isFaceSelected ? strokeUnit * 2.1 : strokeUnit * 1.15}
                  strokeLinejoin="round"
                />

                {/* Tailoring Grainline Arrow (omitted on thin bands like waistbands) */}
                {!isThinBand && (
                  <g stroke="#C7C0B4" strokeWidth={strokeUnit * 0.75} pointerEvents="none">
                    <line x1={cx} y1={cy - grainHalf} x2={cx} y2={cy + grainHalf} />
                    <polyline
                      fill="none"
                      points={`${(cx - strokeUnit * 2.5).toFixed(2)},${(cy - grainHalf + strokeUnit * 3).toFixed(2)} ${cx.toFixed(2)},${(cy - grainHalf).toFixed(2)} ${(cx + strokeUnit * 2.5).toFixed(2)},${(cy - grainHalf + strokeUnit * 3).toFixed(2)}`}
                    />
                  </g>
                )}

                {/* Piece Code & Name Label */}
                <text
                  x={cx}
                  y={isThinBand ? cy + Math.min(bounds.height * 0.18, strokeUnit * 2.1) : cy - strokeUnit * 1.2}
                  textAnchor="middle"
                  fontSize={
                    isThinBand
                      ? Math.min(bounds.height * 0.56, Math.max(2.1, strokeUnit * 6.5))
                      : Math.max(2.6, strokeUnit * 8.2)
                  }
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                  fill={isFaceSelected ? '#9E3E26' : isFlipped ? '#334155' : '#2C2926'}
                  pointerEvents="none"
                >
                  {piece.code}
                </text>
                {!isThinBand && (
                  <text
                    x={cx}
                    y={cy + strokeUnit * 8.2}
                    textAnchor="middle"
                    fontSize={Math.max(2.1, strokeUnit * 6.2)}
                    fill="#6E675F"
                    pointerEvents="none"
                  >
                    {piece.name}
                  </text>
                )}
                {isFlipped && !isThinBand && (
                  <text
                    x={cx}
                    y={cy + strokeUnit * 15.2}
                    textAnchor="middle"
                    fontSize={Math.max(1.9, strokeUnit * 5.2)}
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#334155"
                    pointerEvents="none"
                  >
                    NORM REV
                  </text>
                )}
              </g>
            );
          })}

          {/* Contact-Point Elastic Binding & Folded Edge Finish Overlays (Neck / Wrist / Waist / Ankle / Hem) */}
          {doc.pieces.map(piece => {
            if (!piece.edgeFinishes) return null;
            const entries = Object.entries(piece.edgeFinishes);
            if (entries.length === 0) return null;
            return (
              <g key={`edge-finishes-${piece.id}`} pointerEvents="none">
                {entries.map(([edgeIdxStr, fin]) => {
                  const eIdx = Number(edgeIdxStr);
                  if (!Number.isFinite(eIdx) || eIdx < 0 || eIdx >= piece.vertices.length) {
                    return null;
                  }
                  const spec = EDGE_FINISH_PRESETS[fin.preset] ?? EDGE_FINISH_PRESETS.none;
                  const pathD = buildEdgeSubPath(piece, eIdx, 0, 1);
                  const mid = evaluateEdgePointBoard(piece, eIdx, 0.5);
                  return (
                    <g
                      key={`ef-${piece.id}-${eIdx}`}
                      data-edge-finish={`${piece.id}:${eIdx}:${fin.preset}`}
                    >
                      <path
                        d={pathD}
                        fill="none"
                        stroke={spec.colorHex}
                        strokeWidth={strokeUnit * 3.1}
                        strokeLinecap="round"
                        strokeDasharray={
                          fin.elasticEnabled
                            ? `${(strokeUnit * 2.4).toFixed(2)} ${(strokeUnit * 1.5).toFixed(2)}`
                            : undefined
                        }
                        opacity={0.92}
                      />
                      {spec.badge && (
                        <text
                          x={mid.x}
                          y={mid.y - strokeUnit * 2.4}
                          textAnchor="middle"
                          fontSize={Math.max(1.8, strokeUnit * 5.2)}
                          fontFamily="ui-monospace, monospace"
                          fontWeight="700"
                          fill={spec.colorHex}
                        >
                          {spec.badge}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* CLO3D Color-Coded Sewing Lines, Directional Alignment Notches & 2D Stitch Threads */}
          {doc.sewingLines.map(seam => {
            const pA = doc.pieces.find(p => p.id === seam.a.pieceId);
            const pB = doc.pieces.find(p => p.id === seam.b.pieceId);
            if (!pA || !pB) return null;
            const isSelected = selection.kind === 'sewing' && selection.sewingId === seam.id;
            const isHovered = hoverSewingId === seam.id;

            const pathA = buildEdgeSubPath(pA, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd);
            const pathB = buildEdgeSubPath(pB, seam.b.edgeIndex, seam.b.tStart, seam.b.tEnd);

            const tNotchA = seam.a.tStart + (seam.a.tEnd - seam.a.tStart) * 0.35;
            const ptNotchA = evaluateEdgePointBoard(pA, seam.a.edgeIndex, tNotchA);
            const tanA = evaluateEdgeTangent(pA, seam.a.edgeIndex, tNotchA);

            const tNotchB = seam.reversed
              ? seam.b.tEnd - (seam.b.tEnd - seam.b.tStart) * 0.35
              : seam.b.tStart + (seam.b.tEnd - seam.b.tStart) * 0.35;
            const ptNotchB = evaluateEdgePointBoard(pB, seam.b.edgeIndex, tNotchB);
            const rawTanB = evaluateEdgeTangent(pB, seam.b.edgeIndex, tNotchB);
            const tanB = seam.reversed ? { x: -rawTanB.x, y: -rawTanB.y } : rawTanB;

            const notchSize = strokeUnit * (isSelected ? 4.8 : 3.7);
            const threadSamples = [0.2, 0.5, 0.8];

            return (
              <g key={seam.id} data-sewing-id={seam.id}>
                {/* 2D Stitch Thread Bridges (visually reveal straight vs crossed/twisted seams!) */}
                {threadSamples.map((u, idx) => {
                  const tA = seam.a.tStart + (seam.a.tEnd - seam.a.tStart) * u;
                  const tB = seam.reversed
                    ? seam.b.tEnd - (seam.b.tEnd - seam.b.tStart) * u
                    : seam.b.tStart + (seam.b.tEnd - seam.b.tStart) * u;
                  const ptA = evaluateEdgePointBoard(pA, seam.a.edgeIndex, tA);
                  const ptB = evaluateEdgePointBoard(pB, seam.b.edgeIndex, tB);
                  return (
                    <line
                      key={`${seam.id}-t-${idx}`}
                      x1={ptA.x}
                      y1={ptA.y}
                      x2={ptB.x}
                      y2={ptB.y}
                      stroke={seam.colorHex}
                      strokeWidth={strokeUnit * (isSelected || isHovered ? 1.55 : 0.85)}
                      strokeDasharray={`${(strokeUnit * 3.2).toFixed(2)} ${(strokeUnit * 2.2).toFixed(2)}`}
                      opacity={isSelected || isHovered ? 0.95 : 0.55}
                    />
                  );
                })}

                {/* Highlighted Sewn Edge Ranges A & B */}
                <path
                  d={pathA}
                  fill="none"
                  stroke={seam.colorHex}
                  strokeWidth={strokeUnit * (isSelected || isHovered ? 4.2 : 2.8)}
                  strokeLinecap="round"
                />
                <path
                  d={pathB}
                  fill="none"
                  stroke={seam.colorHex}
                  strokeWidth={strokeUnit * (isSelected || isHovered ? 4.2 : 2.8)}
                  strokeLinecap="round"
                />

                {/* CLO3D Directional Notch Ticks */}
                <polygon
                  points={buildNotchTrianglePoints(ptNotchA, tanA, notchSize)}
                  fill={seam.colorHex}
                  stroke="#FFFFFF"
                  strokeWidth={strokeUnit * 0.65}
                />
                <polygon
                  points={buildNotchTrianglePoints(ptNotchB, tanB, notchSize)}
                  fill={seam.colorHex}
                  stroke="#FFFFFF"
                  strokeWidth={strokeUnit * 0.65}
                />
              </g>
            );
          })}

          {/* Hovered Edge Highlight (for Edge / Add Point / Segment Sew / Free Sew) */}
          {hoverEdge && (() => {
            const p = doc.pieces.find(pc => pc.id === hoverEdge.pieceId);
            if (!p) return null;
            const d = buildEdgeSubPath(p, hoverEdge.edgeIndex, 0, 1);
            return (
              <g pointerEvents="none">
                <path
                  d={d}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={strokeUnit * 3.4}
                  strokeLinecap="round"
                  opacity={0.7}
                />
                {(tool === 'add-point' || tool === 'free-sewing') && (
                  <circle
                    cx={hoverEdge.point.x}
                    cy={hoverEdge.point.y}
                    r={strokeUnit * 3.4}
                    fill="#0284C7"
                    stroke="#FFFFFF"
                    strokeWidth={strokeUnit * 1.1}
                  />
                )}
              </g>
            );
          })()}

          {/* Selected Edge Highlight + Dimension Pill + Interactive Cyan Bezier Curvature Handle */}
          {selection.kind === 'edge' && selectedPiece && (() => {
            const d = buildEdgeSubPath(selectedPiece, selection.edgeIndex, 0, 1);
            const mid = evaluateEdgePointBoard(selectedPiece, selection.edgeIndex, 0.5);
            const lenCm = computeEdgeArcLengthCm(selectedPiece, selection.edgeIndex, 0, 1);
            const a = selectedPiece.vertices[selection.edgeIndex];
            const b =
              selectedPiece.vertices[(selection.edgeIndex + 1) % selectedPiece.vertices.length];
            return (
              <g>
                <path
                  d={d}
                  fill="none"
                  stroke="#C2593F"
                  strokeWidth={strokeUnit * 3.8}
                  strokeLinecap="round"
                />

                {/* Edge Length Label */}
                <text
                  x={mid.x}
                  y={mid.y - strokeUnit * 4.5}
                  textAnchor="middle"
                  fontSize={Math.max(2.4, strokeUnit * 7.2)}
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  fill="#9E3E26"
                  pointerEvents="none"
                >
                  {lenCm.toFixed(1)} cm
                </text>

                {/* Draggable Cyan Bezier Curvature Handle in Edit Edge mode */}
                {tool === 'select-edge' && selectedEdgeCurveHandle && a && b && (
                  <g>
                    <line
                      x1={selectedPiece.boardX + a.x}
                      y1={selectedPiece.boardY + a.y}
                      x2={selectedEdgeCurveHandle.ctrlBoard.x}
                      y2={selectedEdgeCurveHandle.ctrlBoard.y}
                      stroke="#0284C7"
                      strokeWidth={strokeUnit * 0.85}
                      strokeDasharray={`${(strokeUnit * 2.2).toFixed(2)} ${(strokeUnit * 1.8).toFixed(2)}`}
                    />
                    <line
                      x1={selectedPiece.boardX + b.x}
                      y1={selectedPiece.boardY + b.y}
                      x2={selectedEdgeCurveHandle.ctrlBoard.x}
                      y2={selectedEdgeCurveHandle.ctrlBoard.y}
                      stroke="#0284C7"
                      strokeWidth={strokeUnit * 0.85}
                      strokeDasharray={`${(strokeUnit * 2.2).toFixed(2)} ${(strokeUnit * 1.8).toFixed(2)}`}
                    />
                    <circle
                      cx={selectedEdgeCurveHandle.ctrlBoard.x}
                      cy={selectedEdgeCurveHandle.ctrlBoard.y}
                      r={strokeUnit * 4.2}
                      fill="#0284C7"
                      stroke="#FFFFFF"
                      strokeWidth={strokeUnit * 1.25}
                      className="cursor-move"
                    />
                  </g>
                )}
              </g>
            );
          })()}

          {/* Segment Sewing Draft Preview (Edge A -> Hovered Edge B) */}
          {segDraft && (() => {
            const pA = doc.pieces.find(p => p.id === segDraft.pieceAId);
            if (!pA) return null;
            const dA = buildEdgeSubPath(pA, segDraft.edgeAIndex, 0, 1);
            const midA = evaluateEdgePointBoard(pA, segDraft.edgeAIndex, 0.5);
            const targetPt = hoverEdge ? hoverEdge.point : cursorBoard;
            return (
              <g pointerEvents="none">
                <path
                  d={dA}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth={strokeUnit * 4.2}
                  strokeLinecap="round"
                />
                <line
                  x1={midA.x}
                  y1={midA.y}
                  x2={targetPt.x}
                  y2={targetPt.y}
                  stroke="#F59E0B"
                  strokeWidth={strokeUnit * 1.5}
                  strokeDasharray={`${(strokeUnit * 3.2).toFixed(2)} ${(strokeUnit * 2).toFixed(2)}`}
                />
              </g>
            );
          })()}

          {/* Free Sewing (M) Live Range & CLO3D Blue Match-Length Tick Overlay */}
          {freeDraft && (() => {
            const pA = doc.pieces.find(p => p.id === freeDraft.pieceAId);
            if (!pA) return null;
            const liveEndA =
              freeDraft.step === 1
                ? hoverEdge &&
                  hoverEdge.pieceId === freeDraft.pieceAId &&
                  hoverEdge.edgeIndex === freeDraft.edgeAIndex
                  ? hoverEdge.t
                  : freeDraft.tStartA
                : (freeDraft.tEndA ?? freeDraft.tStartA);
            const tA0 = Math.min(freeDraft.tStartA, liveEndA);
            const tA1 = Math.max(freeDraft.tStartA, liveEndA);
            const pathA = buildEdgeSubPath(pA, freeDraft.edgeAIndex, tA0, tA1);
            const ptStartA = evaluateEdgePointBoard(pA, freeDraft.edgeAIndex, freeDraft.tStartA);

            const pB = freeDraft.pieceBId
              ? doc.pieces.find(p => p.id === freeDraft.pieceBId)
              : null;
            const ptStartB =
              pB && freeDraft.edgeBIndex !== undefined && freeDraft.tStartB !== undefined
                ? evaluateEdgePointBoard(pB, freeDraft.edgeBIndex, freeDraft.tStartB)
                : null;
            const ptMatchB =
              pB && freeDraft.edgeBIndex !== undefined && freeDraft.matchTB !== undefined
                ? evaluateEdgePointBoard(pB, freeDraft.edgeBIndex, freeDraft.matchTB)
                : null;
            const livePathB =
              pB && freeDraft.edgeBIndex !== undefined && freeDraft.tStartB !== undefined
                ? buildEdgeSubPath(
                    pB,
                    freeDraft.edgeBIndex,
                    Math.min(
                      freeDraft.tStartB,
                      projectPointOntoEdgeBoard(pB, freeDraft.edgeBIndex, cursorBoard.x, cursorBoard.y)
                        .t
                    ),
                    Math.max(
                      freeDraft.tStartB,
                      projectPointOntoEdgeBoard(pB, freeDraft.edgeBIndex, cursorBoard.x, cursorBoard.y)
                        .t
                    )
                  )
                : null;

            return (
              <g pointerEvents="none">
                <path
                  d={pathA}
                  fill="none"
                  stroke="#E11D48"
                  strokeWidth={strokeUnit * 4.2}
                  strokeLinecap="round"
                />
                <circle
                  cx={ptStartA.x}
                  cy={ptStartA.y}
                  r={strokeUnit * 3.4}
                  fill="#E11D48"
                  stroke="#FFFFFF"
                  strokeWidth={strokeUnit}
                />
                {livePathB && (
                  <path
                    d={livePathB}
                    fill="none"
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 4.2}
                    strokeLinecap="round"
                  />
                )}
                {ptStartB && (
                  <circle
                    cx={ptStartB.x}
                    cy={ptStartB.y}
                    r={strokeUnit * 3.4}
                    fill="#0284C7"
                    stroke="#FFFFFF"
                    strokeWidth={strokeUnit}
                  />
                )}
                {/* CLO3D Blue Auto-Match Length Tick on Edge B */}
                {ptMatchB && (
                  <g>
                    <circle
                      cx={ptMatchB.x}
                      cy={ptMatchB.y}
                      r={strokeUnit * 4.6}
                      fill="#0EA5E9"
                      stroke="#FFFFFF"
                      strokeWidth={strokeUnit * 1.2}
                    />
                    <text
                      x={ptMatchB.x}
                      y={ptMatchB.y - strokeUnit * 6}
                      textAnchor="middle"
                      fontSize={Math.max(2.2, strokeUnit * 6.5)}
                      fontFamily="ui-monospace, monospace"
                      fontWeight="700"
                      fill="#0369A1"
                    >
                      Match {(freeDraft.lengthACm ?? 0).toFixed(1)}cm
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Vertex Handles (always shown in Vertex mode, or on the currently selected piece) */}
          {doc.pieces.map(piece => {
            const showVerts =
              tool === 'select-vertex' ||
              (selection.kind !== 'none' &&
                selection.kind !== 'sewing' &&
                selection.pieceId === piece.id);
            if (!showVerts) return null;
            return (
              <g key={`verts-${piece.id}`}>
                {piece.vertices.map((v, vIdx) => {
                  const isSel =
                    selection.kind === 'vertex' &&
                    selection.pieceId === piece.id &&
                    selection.vertexIndex === vIdx;
                  const isHov =
                    hoverVertex?.pieceId === piece.id && hoverVertex.vertexIndex === vIdx;
                  const half = strokeUnit * (isSel ? 3.8 : isHov ? 3.3 : 2.5);
                  const vx = piece.boardX + v.x;
                  const vy = piece.boardY + v.y;
                  return (
                    <rect
                      key={v.id}
                      x={vx - half}
                      y={vy - half}
                      width={half * 2}
                      height={half * 2}
                      fill={isSel ? '#C2593F' : isHov ? '#0284C7' : '#FFFFFF'}
                      stroke={isSel ? '#FFFFFF' : '#1F1D1B'}
                      strokeWidth={strokeUnit * 0.95}
                      pointerEvents="none"
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Create Polygon Live Draft Overlay */}
          {tool === 'create-polygon' && polyPoints.length > 0 && (
            <g pointerEvents="none">
              <polyline
                fill="rgba(194,89,63,0.12)"
                stroke="#C2593F"
                strokeWidth={strokeUnit * 2.2}
                points={[...polyPoints, cursorBoard]
                  .map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                  .join(' ')}
              />
              {polyPoints.map((pt, idx) => (
                <circle
                  key={`poly-pt-${idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={strokeUnit * (idx === 0 ? 4.2 : 2.8)}
                  fill={idx === 0 ? '#0284C7' : '#C2593F'}
                  stroke="#FFFFFF"
                  strokeWidth={strokeUnit}
                />
              ))}
            </g>
          )}

          {/* Create Rectangle Live Drag Preview */}
          {dragOp?.kind === 'create-rect' && (() => {
            const x = Math.min(dragOp.startBoard.x, dragOp.currentBoard.x);
            const y = Math.min(dragOp.startBoard.y, dragOp.currentBoard.y);
            const w = Math.abs(dragOp.currentBoard.x - dragOp.startBoard.x);
            const h = Math.abs(dragOp.currentBoard.y - dragOp.startBoard.y);
            return (
              <g pointerEvents="none">
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill="rgba(194,89,63,0.14)"
                  stroke="#C2593F"
                  strokeWidth={strokeUnit * 2.2}
                  strokeDasharray={`${(strokeUnit * 3).toFixed(2)} ${(strokeUnit * 2).toFixed(2)}`}
                />
                <text
                  x={x + w * 0.5}
                  y={y + h * 0.5}
                  textAnchor="middle"
                  fontSize={Math.max(2.6, strokeUnit * 8)}
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  fill="#9E3E26"
                >
                  {w.toFixed(1)} × {h.toFixed(1)} cm
                </text>
              </g>
            );
          })()}
        </svg>

        {/* Bottom-Left Metric Board Coordinate Readout */}
        <div className="pointer-events-none absolute bottom-2 left-2 px-1.5 py-0.5 rounded-xs bg-white/95 border border-neutral-300 text-[9.5px] font-mono text-neutral-600 tabular-nums">
          X {cursorBoard.x.toFixed(1)} cm · Y {cursorBoard.y.toFixed(1)} cm · Grid {gridLines.step}cm
        </div>
      </div>

      {/* Contextual Bottom Property Strip (Face / Edge / Vertex / Sewing Line Controls) */}
      <div
        data-testid="sim3d-2d-inspector"
        className="px-2.5 py-2 bg-white border-t border-neutral-300 text-[10.5px] shrink-0"
      >
        {selection.kind === 'face' && selectedPiece && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded-xs bg-[#C2593F] text-white font-mono text-[9.5px] font-semibold">
                {selectedPiece.code}
              </span>
              <span className="font-semibold text-neutral-900 truncate">{selectedPiece.name}</span>
              <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                {computePolygonAreaCm2(samplePieceContourLocal(selectedPiece, 6)).toFixed(0)} cm² ·{' '}
                {selectedPiece.vertices.length}v
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <label className="inline-flex items-center gap-1 text-[10px] text-neutral-600">
                <span>3D Zone</span>
                <select
                  data-testid="sim3d-2d-zone-select"
                  value={selectedPiece.arrangementZone}
                  onChange={e => {
                    const arrangementZone = e.target.value as Pattern2DArrangementZone;
                    sim.updatePattern2DDocument(
                      prev => updatePattern2DPieceMeta(prev, selectedPiece.id, { arrangementZone }),
                      { immediateSync: true }
                    );
                  }}
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900"
                >
                  {ARRANGEMENT_ZONE_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                data-testid="sim3d-2d-flip-normal-btn"
                aria-pressed={Boolean(selectedPiece.flippedNormal)}
                onClick={() => {
                  sim.updatePattern2DDocument(
                    prev => flipPattern2DPieceNormal(prev, selectedPiece.id),
                    { immediateSync: true }
                  );
                  flashNotice(
                    selectedPiece.flippedNormal
                      ? `Restored outward normal on ${selectedPiece.code}.`
                      : `Flipped 3D surface normal on ${selectedPiece.code}.`
                  );
                }}
                title="Flip 3D Surface Normal of Selected Pattern Piece (F)"
                className={`h-6 px-1.5 rounded-xs border inline-flex items-center gap-1 text-[10px] font-medium cursor-pointer ${
                  selectedPiece.flippedNormal
                    ? 'bg-slate-700 border-slate-800 text-white'
                    : 'border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800'
                }`}
              >
                <FlipVertical2 className="w-3 h-3" />
                <span>{selectedPiece.flippedNormal ? 'Normal: Flipped' : 'Flip Normal'}</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-2d-piece-duplicate"
                onClick={() => {
                  const res = duplicatePattern2DPiece(doc, selectedPiece.id, false);
                  if (!res) return;
                  sim.updatePattern2DDocument(() => res.doc, { immediateSync: true });
                  sim.setPattern2DSelection({ kind: 'face', pieceId: res.pieceId });
                }}
                title="Duplicate Pattern Piece"
                className="h-6 px-1.5 rounded-xs border border-neutral-300 hover:bg-neutral-100 inline-flex items-center gap-1 text-[10px] cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-2d-piece-mirror"
                onClick={() => {
                  const res = duplicatePattern2DPiece(doc, selectedPiece.id, true);
                  if (!res) return;
                  sim.updatePattern2DDocument(() => res.doc, { immediateSync: true });
                  sim.setPattern2DSelection({ kind: 'face', pieceId: res.pieceId });
                }}
                title="Duplicate & Mirror Horizontally"
                className="h-6 px-1.5 rounded-xs border border-neutral-300 hover:bg-neutral-100 inline-flex items-center gap-1 text-[10px] cursor-pointer"
              >
                <FlipHorizontal2 className="w-3 h-3" />
                <span>Mirror</span>
              </button>

              {doc.pieces.length > 1 && (
                <button
                  type="button"
                  data-testid="sim3d-2d-piece-delete"
                  onClick={() => {
                    sim.updatePattern2DDocument(
                      prev => deletePattern2DPiece(prev, selectedPiece.id),
                      { immediateSync: true }
                    );
                    sim.setPattern2DSelection({ kind: 'none' });
                  }}
                  title="Delete Selected Piece"
                  className="h-6 px-1.5 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center gap-1 text-[10px] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {selection.kind === 'edge' && selectedPiece && selectedEdgeMetrics && (() => {
          const activeFinish: Pattern2DEdgeFinish =
            selectedPiece.edgeFinishes?.[selection.edgeIndex] ?? EDGE_FINISH_PRESETS.none.finish;
          const hasFinish =
            activeFinish.preset !== 'none' ||
            activeFinish.elasticEnabled ||
            activeFinish.foldEnabled ||
            activeFinish.contactGrip > 0;
          const patchFinish = (patch: Partial<Pattern2DEdgeFinish>) => {
            const nextFinish: Pattern2DEdgeFinish = {
              ...activeFinish,
              ...patch,
              preset:
                patch.preset ??
                (activeFinish.preset === 'none' ? 'folded-hem' : activeFinish.preset)
            };
            sim.updatePattern2DDocument(
              prev => setPattern2DEdgeFinish(prev, selectedPiece.id, selection.edgeIndex, nextFinish),
              { immediateSync: true }
            );
          };

          const presetButtons: ReadonlyArray<{
            readonly id: Pattern2DEdgeFinishPreset;
            readonly short: string;
          }> = [
            { id: 'none', short: 'Raw' },
            { id: 'neck-band', short: 'Neck' },
            { id: 'wrist-cuff', short: 'Wrist' },
            { id: 'waist-hip-elastic', short: 'Waist/Hip' },
            { id: 'ankle-foot-cuff', short: 'Ankle' },
            { id: 'folded-hem', short: 'Fold Hem' },
            { id: 'rolled-hem', short: 'Rolled' },
            { id: 'bias-binding', short: 'Binding' },
            { id: 'piping', short: 'Piping' }
          ];

          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded-xs bg-sky-700 text-white font-mono text-[9.5px] font-semibold">
                    EDGE #{selection.edgeIndex + 1} · {selectedPiece.code}
                  </span>
                  <span className="font-mono text-neutral-900 font-semibold tabular-nums">
                    {selectedEdgeMetrics.lenCm.toFixed(1)} cm
                  </span>
                  <span className="text-[10px] text-neutral-500">
                    {selectedEdgeMetrics.hasCurve ? 'Bezier' : 'Straight'}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="sim3d-2d-edge-curve"
                    onClick={handleCurveSelectedEdge}
                    className="h-6 px-2 rounded-xs border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-[10px] font-medium cursor-pointer"
                  >
                    Curve
                  </button>
                  {selectedEdgeMetrics.hasCurve && (
                    <button
                      type="button"
                      data-testid="sim3d-2d-edge-straighten"
                      onClick={handleStraightenSelectedEdge}
                      className="h-6 px-2 rounded-xs border border-neutral-300 hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium cursor-pointer"
                    >
                      Straighten
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="sim3d-2d-edge-split"
                    onClick={handleSplitSelectedEdge}
                    className="h-6 px-2 rounded-xs border border-neutral-300 hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium cursor-pointer"
                  >
                    Split (+Pt)
                  </button>
                </div>
              </div>

              {/* Contact-Point Elastic & Edge Folding Presets */}
              <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-neutral-200">
                <span className="text-[9.5px] font-mono uppercase tracking-wide text-neutral-500 mr-0.5">
                  Edge Fold / Contact:
                </span>
                {presetButtons.map(btn => {
                  const active = activeFinish.preset === btn.id;
                  const spec = EDGE_FINISH_PRESETS[btn.id];
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      data-testid={`sim3d-2d-edge-preset-${btn.id}`}
                      aria-pressed={active}
                      title={spec.label}
                      onClick={() => {
                        sim.updatePattern2DDocument(
                          prev =>
                            applyPattern2DEdgeFinishPreset(
                              prev,
                              selectedPiece.id,
                              selection.edgeIndex,
                              btn.id
                            ),
                          { immediateSync: true }
                        );
                      }}
                      className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#C2593F] text-white border-[#C2593F]'
                          : 'bg-neutral-50 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      {btn.short}
                    </button>
                  );
                })}
              </div>

              {/* Fine Elastic, Fold Angle, Hem Width & Skin Contact Grip Sliders */}
              {hasFinish && (
                <div className="grid grid-cols-3 gap-x-2.5 gap-y-1.5 pt-1 border-t border-neutral-200">
                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="inline-flex items-center gap-1 text-neutral-600">
                        <input
                          type="checkbox"
                          checked={activeFinish.elasticEnabled}
                          onChange={e => patchFinish({ elasticEnabled: e.target.checked })}
                          className="accent-[#C2593F]"
                        />
                        Elastic %
                      </span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.elasticRatioPct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-elastic-ratio"
                      min={55}
                      max={100}
                      step={1}
                      disabled={!activeFinish.elasticEnabled}
                      value={activeFinish.elasticRatioPct}
                      onChange={e => patchFinish({ elasticRatioPct: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer disabled:opacity-40"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-neutral-600">Elastic Str</span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.elasticStrength}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-elastic-strength"
                      min={0}
                      max={100}
                      step={2}
                      disabled={!activeFinish.elasticEnabled}
                      value={activeFinish.elasticStrength}
                      onChange={e => patchFinish({ elasticStrength: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer disabled:opacity-40"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-neutral-600">Contact Grip</span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.contactGrip}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-contact-grip"
                      min={0}
                      max={100}
                      step={2}
                      value={activeFinish.contactGrip}
                      onChange={e => patchFinish({ contactGrip: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="inline-flex items-center gap-1 text-neutral-600">
                        <input
                          type="checkbox"
                          checked={activeFinish.foldEnabled}
                          onChange={e => patchFinish({ foldEnabled: e.target.checked })}
                          className="accent-[#C2593F]"
                        />
                        Fold Angle
                      </span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.foldAngleDeg}°
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-fold-angle"
                      min={0}
                      max={360}
                      step={5}
                      disabled={!activeFinish.foldEnabled}
                      value={activeFinish.foldAngleDeg}
                      onChange={e => patchFinish({ foldAngleDeg: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer disabled:opacity-40"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-neutral-600">Fold Str</span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.foldStrength}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-fold-strength"
                      min={0}
                      max={100}
                      step={2}
                      disabled={!activeFinish.foldEnabled}
                      value={activeFinish.foldStrength}
                      onChange={e => patchFinish({ foldStrength: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer disabled:opacity-40"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-neutral-600">Hem Width</span>
                      <span className="tabular-nums font-semibold">
                        {activeFinish.foldWidthMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-edge-fold-width"
                      min={5}
                      max={40}
                      step={1}
                      disabled={!activeFinish.foldEnabled}
                      value={activeFinish.foldWidthMm}
                      onChange={e => patchFinish({ foldWidthMm: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer disabled:opacity-40"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })()}

        {selection.kind === 'vertex' && selectedPiece && (() => {
          const v = selectedPiece.vertices[selection.vertexIndex];
          if (!v) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded-xs bg-neutral-900 text-white font-mono text-[9.5px] font-semibold">
                  V{selection.vertexIndex + 1} · {selectedPiece.code}
                </span>
                <span className="font-mono text-neutral-700 tabular-nums">
                  Local ({v.x.toFixed(1)}, {v.y.toFixed(1)}) cm
                </span>
              </div>
              {selectedPiece.vertices.length > 3 && (
                <button
                  type="button"
                  data-testid="sim3d-2d-vertex-delete"
                  onClick={() => {
                    sim.updatePattern2DDocument(
                      prev =>
                        deleteVertexFromPattern2DPiece(
                          prev,
                          selectedPiece.id,
                          selection.vertexIndex
                        ),
                      { immediateSync: true }
                    );
                    sim.setPattern2DSelection({ kind: 'face', pieceId: selectedPiece.id });
                  }}
                  className="h-6 px-2 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete Vertex</span>
                </button>
              )}
            </div>
          );
        })()}

        {selection.kind === 'sewing' && selectedSewing && selectedSewingMetrics && (() => {
          const seamSpec = SEAM_TYPE_SPECS[selectedSewing.seamType] ?? SEAM_TYPE_SPECS.standard;
          const seamStrength = selectedSewing.strength ?? seamSpec.defaultStrength;
          const seamFoldAngle = selectedSewing.foldAngleDeg ?? seamSpec.defaultFoldAngleDeg;
          const seamFoldStrength = selectedSewing.foldStrength ?? seamSpec.defaultFoldStrength;
          const seamGatherPct = selectedSewing.gatherRatioPct ?? seamSpec.defaultGatherRatioPct;
          const seamStayTape = Boolean(selectedSewing.stayTape);
          const seamPress: Pattern2DSeamPress = selectedSewing.seamPress ?? 'flat';
          const seamPuckering = selectedSewing.puckering ?? 0;

          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: selectedSewing.colorHex }}
                  />
                  <span className="font-semibold text-neutral-900 truncate">
                    {selectedSewing.label}
                  </span>
                  <span className="font-mono text-[10px] text-neutral-600 tabular-nums">
                    {selectedSewingMetrics.lenA.toFixed(1)} cm ↔{' '}
                    {selectedSewingMetrics.lenB.toFixed(1)} cm ·{' '}
                    {selectedSewingMetrics.ratio.toFixed(2)}×
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-testid="sim3d-2d-seam-flip"
                    onClick={() => {
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, {
                            reversed: !selectedSewing.reversed
                          }),
                        { immediateSync: true }
                      );
                    }}
                    title="Reverse Sewing Direction (Un-twist Crossed Seam)"
                    className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>Flip</span>
                  </button>

                  <select
                    aria-label="Sewing seam type"
                    data-testid="sim3d-2d-seam-type"
                    value={selectedSewing.seamType}
                    onChange={e => {
                      const seamType = e.target.value as Pattern2DSeamType;
                      sim.updatePattern2DDocument(
                        prev => updatePattern2DSewingLine(prev, selectedSewing.id, { seamType }),
                        { immediateSync: true }
                      );
                    }}
                    className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900"
                  >
                    {Object.values(SEAM_TYPE_SPECS).map(spec => (
                      <option key={spec.id} value={spec.id}>
                        {spec.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    data-testid="sim3d-2d-seam-stay-tape"
                    aria-pressed={seamStayTape}
                    title="CLO3D Stay Tape — prevents seam stretching or sagging under load"
                    onClick={() => {
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, {
                            stayTape: !seamStayTape
                          }),
                        { immediateSync: true }
                      );
                    }}
                    className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                      seamStayTape
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    Stay Tape {seamStayTape ? 'ON' : 'OFF'}
                  </button>

                  <div
                    role="group"
                    aria-label="Seam press finish"
                    className="inline-flex items-center rounded-xs border border-neutral-300 overflow-hidden"
                  >
                    {(['flat', 'open', 'ridge'] as const).map(press => (
                      <button
                        key={press}
                        type="button"
                        data-testid={`sim3d-2d-seam-press-${press}`}
                        aria-pressed={seamPress === press}
                        onClick={() => {
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DSewingLine(prev, selectedSewing.id, {
                                seamPress: press
                              }),
                            { immediateSync: true }
                          );
                        }}
                        className={`h-6 px-1.5 text-[9.5px] font-mono capitalize cursor-pointer ${
                          seamPress === press
                            ? 'bg-[#C2593F] text-white'
                            : 'bg-white hover:bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {press}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    data-testid="sim3d-2d-seam-strength-all"
                    title="Apply this seam strength to every sewing line in the garment"
                    onClick={() => {
                      sim.updatePattern2DDocument(
                        prev => updateAllPattern2DSewingStrength(prev, seamStrength),
                        { immediateSync: true }
                      );
                      flashNotice(`Applied ${seamStrength}% sewing strength to all seams.`);
                    }}
                    className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 text-[9.5px] font-mono cursor-pointer"
                  >
                    All {seamStrength}%
                  </button>

                  <button
                    type="button"
                    data-testid="sim3d-2d-seam-delete"
                    onClick={() => {
                      sim.updatePattern2DDocument(
                        prev => deletePattern2DSewingLine(prev, selectedSewing.id),
                        { immediateSync: true }
                      );
                      sim.setPattern2DSelection({ kind: 'none' });
                    }}
                    title="Delete Sewing Line"
                    className="h-6 px-1.5 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Per-Seam Physics Sliders: Sewing Strength, Fold Angle, Fold Strength, Gather, Puckering */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-2.5 gap-y-1 pt-1 border-t border-neutral-200">
                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">Seam Str</span>
                    <span className="tabular-nums font-semibold">{seamStrength}%</span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-seam-strength"
                    min={0}
                    max={100}
                    step={2}
                    value={seamStrength}
                    onChange={e => {
                      const strength = Number(e.target.value);
                      sim.updatePattern2DDocument(
                        prev => updatePattern2DSewingLine(prev, selectedSewing.id, { strength }),
                        { immediateSync: true }
                      );
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">Fold Angle</span>
                    <span className="tabular-nums font-semibold">{seamFoldAngle}°</span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-seam-fold-angle"
                    min={0}
                    max={360}
                    step={5}
                    value={seamFoldAngle}
                    onChange={e => {
                      const foldAngleDeg = Number(e.target.value);
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, { foldAngleDeg }),
                        { immediateSync: true }
                      );
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">Fold Str</span>
                    <span className="tabular-nums font-semibold">{seamFoldStrength}%</span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-seam-fold-strength"
                    min={0}
                    max={100}
                    step={2}
                    value={seamFoldStrength}
                    onChange={e => {
                      const foldStrength = Number(e.target.value);
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, { foldStrength }),
                        { immediateSync: true }
                      );
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">Gather</span>
                    <span className="tabular-nums font-semibold">{seamGatherPct}%</span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-seam-gather"
                    min={60}
                    max={130}
                    step={2}
                    value={seamGatherPct}
                    onChange={e => {
                      const gatherRatioPct = Number(e.target.value);
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, { gatherRatioPct }),
                        { immediateSync: true }
                      );
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">Puckering</span>
                    <span className="tabular-nums font-semibold">{seamPuckering}%</span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-seam-puckering"
                    min={0}
                    max={100}
                    step={2}
                    value={seamPuckering}
                    onChange={e => {
                      const puckering = Number(e.target.value);
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, { puckering }),
                        { immediateSync: true }
                      );
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          );
        })()}

        {selection.kind === 'none' && (() => {
          const bands = inspectAnatomicalContactBands(doc);
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-600">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="font-mono text-[9.5px] uppercase text-neutral-500 mr-0.5">
                  Bands:
                </span>
                {(['waist', 'neck', 'hands', 'feet'] as const).map((zoneId: AnatomicalBandZone) => {
                  const summary = bands[zoneId];
                  const spec = ANATOMICAL_BAND_SPECS[zoneId];
                  return (
                    <button
                      key={zoneId}
                      type="button"
                      data-testid={`sim3d-2d-quick-band-${zoneId}`}
                      disabled={summary.edgeCount === 0}
                      title={`${spec.label}: ${summary.edgeCount > 0 ? 'Click to toggle band elastic & grip' : 'Not present on this block'}`}
                      onClick={() => {
                        sim.updatePattern2DDocument(
                          prev =>
                            updateAnatomicalContactBand(prev, zoneId, {
                              enabled: !summary.enabled
                            }),
                          { immediateSync: true }
                        );
                        flashNotice(
                          `${spec.label} ${!summary.enabled ? 'enabled' : 'disabled'} (${summary.edgeCount} edge${summary.edgeCount === 1 ? '' : 's'}).`
                        );
                      }}
                      className={`h-5 px-1.5 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                        summary.enabled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-neutral-50 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      <span>{spec.shortLabel}</span>
                      <span>{summary.edgeCount === 0 ? '—' : summary.enabled ? 'ON' : 'OFF'}</span>
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-neutral-400 shrink-0">
                Face(A) · Edge(E) · Fold(K) · Sew(N/M/B)
              </span>
            </div>
          );
        })()}
      </div>
    </div>
  );
});

Clo2DPatternEditor.displayName = 'Clo2DPatternEditor';
