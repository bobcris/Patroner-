/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Combine,
  Copy,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  FoldVertical,
  Gem,
  GitCommitHorizontal,
  Grid3X3,
  Layers,
  Link2,
  Magnet,
  Maximize2,
  MousePointer2,
  Move,
  PenTool,
  PlusCircle,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  Scaling,
  Scissors,
  Shapes,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Undo2,
  Upload,
  X
} from 'lucide-react';
import { EXTENDED_SIMULATION_FABRICS } from '../../engine/fabric/simulation-fabric-library';
import type { TextilePrintFinishId } from './ports/simulation-ports';
import {
  BUTTON_THREAD_STYLE_CATALOG,
  BUTTON_THREAD_STYLE_LIST,
  CORDON_STYLE_LIST,
  COUTURE_STITCH_STYLE_LIST,
  GARMENT_CRAFT_PART_LIST,
  ZIPPER_STYLE_CATALOG,
  ZIPPER_STYLE_LIST,
  generate2DStitchMotifSegments,
  type ButtonThreadStyleId,
  type CordonStyleId,
  type CoutureStitchStyleId,
  type ZipperStyleId
} from './runtime/couture-craft-specs';
import {
  ANATOMICAL_BAND_SPECS,
  EDGE_FINISH_PRESETS,
  GARMENT_FEATURE_SPECS,
  SEAM_TYPE_SPECS,
  addPattern2DGarmentFeature,
  addPattern2DSewingLine,
  applyPattern2DEdgeFinishPreset,
  autoApplyContactEdgeFinishes,
  autoApplyStayTapeToStructuralSeams,
  clearAllPattern2DSewingLines,
  computeEdgeArcLengthCm,
  computePolygonAreaCm2,
  createPattern2DPolygonPiece,
  createPattern2DRectanglePiece,
  deletePattern2DGarmentFeature,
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
  updatePattern2DGarmentFeature,
  updatePattern2DPieceMeta,
  updatePattern2DSewingLine,
  type AnatomicalBandZone,
  type Pattern2DArrangementZone,
  type Pattern2DDocument,
  type Pattern2DEdgeFinish,
  type Pattern2DEdgeFinishPreset,
  type Pattern2DGarmentFeature,
  type Pattern2DGarmentFeatureKind,
  type Pattern2DHardwareFinish,
  type Pattern2DInternalLine,
  type Pattern2DPiece,
  type Pattern2DPoint,
  type Pattern2DSeamPress,
  type Pattern2DSeamType,
  type Pattern2DSewingLine,
  type Pattern2DStitchStyle,
  type Pattern2DToolId
} from './runtime/pattern-2d-cad-engine';
import {
  PATTERN_2D_FORM_LIST,
  type BooleanOperationKind
} from './runtime/pattern-2d-booleans';
import { exportPattern2DToSvg } from './runtime/pattern-file-importer';
import { PatternImportModal } from './PatternImportModal';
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
    }
  | {
      readonly kind: 'measure-tape';
      readonly startBoard: Pattern2DPoint;
      readonly currentBoard: Pattern2DPoint;
    }
  | {
      readonly kind: 'scale-piece';
      readonly pieceId: string;
      readonly centerBoard: Pattern2DPoint;
      readonly startDist: number;
      readonly prevScale: number;
    }
  | {
      readonly kind: 'rotate-piece';
      readonly pieceId: string;
      readonly centerBoard: Pattern2DPoint;
      readonly prevAngleDeg: number;
    };

interface SavedBoardMeasurement {
  readonly id: string;
  readonly a: Pattern2DPoint;
  readonly b: Pattern2DPoint;
}

interface BoardGuideLine {
  readonly id: string;
  readonly orientation: 'v' | 'h';
  readonly posCm: number;
}

const HARDWARE_FINISH_OPTIONS: ReadonlyArray<{
  readonly id: Pattern2DHardwareFinish;
  readonly label: string;
  readonly hex: string;
}> = [
  { id: 'brass', label: 'Antique Brass', hex: '#C8A15A' },
  { id: 'silver', label: 'Polished Silver', hex: '#D4D9DF' },
  { id: 'gunmetal', label: 'Gunmetal', hex: '#4B525C' },
  { id: 'pearl', label: 'Mother of Pearl', hex: '#F4F1EA' },
  { id: 'matte-black', label: 'Matte Black', hex: '#232428' },
  { id: 'horn', label: 'Natural Horn', hex: '#6B4E37' }
];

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
  readonly id: string;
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
    id: 'select',
    group: 'Select',
    items: [
      {
        id: 'select-face',
        label: 'Face',
        keyHint: 'A',
        title: 'Select Face Pattern (A) — Click to select, drag to move piece',
        Icon: MousePointer2
      },
      {
        id: 'select-edge',
        label: 'Edge',
        keyHint: 'E',
        title: 'Edit Edge & Bezier Curvature (E) — Drag edges or cyan Bezier handle',
        Icon: Spline
      },
      {
        id: 'select-vertex',
        label: 'Vertex',
        keyHint: 'Z',
        title: 'Edit Pattern Vertices (Z) — Drag vertices to reshape pattern',
        Icon: GitCommitHorizontal
      }
    ]
  },
  {
    id: 'transform',
    group: 'Transform',
    items: [
      {
        id: 'transform-move',
        label: 'Move',
        keyHint: 'V',
        title: 'Move Pattern Piece (V) — Drag piece or nudge X/Y precision',
        Icon: Move
      },
      {
        id: 'transform-scale',
        label: 'Scale',
        keyHint: 'S',
        title: 'Scale Pattern Piece (S) — Drag corner handles or enter W/H %',
        Icon: Scaling
      },
      {
        id: 'transform-rotate',
        label: 'Rotate',
        keyHint: 'Q',
        title: 'Rotate Pattern Piece (Q) — Drag rotation handle or dial angle',
        Icon: RotateCw
      }
    ]
  },
  {
    id: 'create',
    group: 'Create',
    items: [
      {
        id: 'create-form',
        label: 'Forms',
        keyHint: 'O',
        title: 'Parametric Forms (O) — Place Circle, Collar, Sleeve, Pocket, Trapezoid, Ruffle',
        Icon: Shapes
      },
      {
        id: 'create-rect',
        label: 'Rect',
        keyHint: 'R',
        title: 'Create Rectangle Pattern (R) — Click and drag to draft a new panel',
        Icon: Square
      },
      {
        id: 'create-polygon',
        label: 'Poly',
        keyHint: 'G',
        title: 'Create Polygon Pattern (G) — Click points on board to trace custom shape',
        Icon: PenTool
      },
      {
        id: 'add-point',
        label: '+Pt',
        keyHint: 'X',
        title: 'Add Point / Split Edge (X) — Click any edge to insert a vertex',
        Icon: PlusCircle
      }
    ]
  },
  {
    id: 'boolean',
    group: 'Boolean',
    items: [
      {
        id: 'boolean-ops',
        label: 'Boolean',
        keyHint: 'U',
        title: '2D Pattern Booleans (U) — Union, Subtract, or Intersect two overlapping patterns',
        Icon: Combine
      }
    ]
  },
  {
    id: 'lines',
    group: 'Lines',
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
        title: 'Free Sewing (M) — Pick partial spans on Edge A & Edge B with length match tick',
        Icon: Scissors
      },
      {
        id: 'edit-sewing',
        label: 'Edit Sew',
        keyHint: 'B',
        title: 'Edit Sewing Lines (B) — Tune seam strength, fold angle, gather, or delete',
        Icon: Sliders
      },
      {
        id: 'internal-fold',
        label: 'Fold',
        keyHint: 'L',
        title: 'Internal Fold / Crease Line (L) — Draw fold line inside a piece (bakes 3D crease physics)',
        Icon: FoldVertical
      },
      {
        id: 'internal-stitch',
        label: 'Stitch',
        keyHint: 'I',
        title: 'Internal Topstitch / Stitch Line (I) — Draw decorative stitch lines synced to 3D',
        Icon: Spline
      }
    ]
  },
  {
    id: 'finish',
    group: 'Trims',
    items: [
      {
        id: 'edge-finish',
        label: 'Edge Fold',
        keyHint: 'K',
        title: 'Edge Fold & Contact Elastic (K) — Bind Neck, Wrist, Waist/Hip, Ankle & Hem edges',
        Icon: Layers
      },
      {
        id: 'garment-feature',
        label: 'Trims',
        keyHint: 'H',
        title: 'Garment Features (H) — Add Zippers, Buttons, Snaps, Belt Loops, Darts & Notches',
        Icon: Gem
      },
      {
        id: 'measure',
        label: 'Tape',
        keyHint: 'T',
        title: '2D Tape Measure (T) — Drag to measure exact distance, ΔX, ΔY & angle',
        Icon: Ruler
      }
    ]
  }
];

const STITCH_STYLES_2D: ReadonlyArray<{ readonly id: Pattern2DStitchStyle; readonly label: string }> =
  COUTURE_STITCH_STYLE_LIST.map(s => ({ id: s.id, label: s.shortLabel }));

const PIECE_PRINT_OPTIONS: ReadonlyArray<{
  readonly id: TextilePrintFinishId;
  readonly label: string;
}> = [
  { id: 'solid', label: 'Solid' },
  { id: 'houndstooth', label: 'Houndstooth' },
  { id: 'pinstripe', label: 'Pinstripe' },
  { id: 'tartan', label: 'Tartan' },
  { id: 'velvet', label: 'Velvet' },
  { id: 'metallic-lame', label: 'Metallic Lamé' },
  { id: 'silk-organza', label: 'Silk Organza' },
  { id: 'quilted-puffer', label: 'Quilted' },
  { id: 'algerian-fetla', label: 'Fetla Gold' },
  { id: 'royal-brocade', label: 'Brocade' }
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

  // Rulers, Drafting Grid, Snap-to-Grid, Guides, Tape Measure, Garment Features & Pattern Importer
  const [showRulers, setShowRulers] = useState<boolean>(true);
  const [unitSystem, setUnitSystem] = useState<'cm' | 'in'>('cm');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [gridStepChoice, setGridStepChoice] = useState<'auto' | 1 | 5 | 10>('auto');
  const [snapStepCm, setSnapStepCm] = useState<0 | 0.5 | 1 | 2>(0);
  const [guides, setGuides] = useState<BoardGuideLine[]>([]);
  const [measurements, setMeasurements] = useState<SavedBoardMeasurement[]>([]);
  const [activeFeatureKind, setActiveFeatureKind] = useState<Pattern2DGarmentFeatureKind>('zipper');
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [booleanPieceAId, setBooleanPieceAId] = useState<string>('');
  const [booleanPieceBId, setBooleanPieceBId] = useState<string>('');
  const [internalLineDraft, setInternalLineDraft] = useState<{
    readonly pieceId: string;
    readonly x1: number;
    readonly y1: number;
  } | null>(null);

  const snapPt = useCallback(
    (pt: Pattern2DPoint): Pattern2DPoint => {
      if (snapStepCm <= 0) return pt;
      return {
        x: Math.round(pt.x / snapStepCm) * snapStepCm,
        y: Math.round(pt.y / snapStepCm) * snapStepCm
      };
    },
    [snapStepCm]
  );

  const formatDist = useCallback(
    (cm: number): string => {
      return unitSystem === 'in' ? `${(cm / 2.54).toFixed(2)} in` : `${cm.toFixed(1)} cm`;
    },
    [unitSystem]
  );

  const lastArchetypeRef = useRef<string>(doc.archetypeId);
  const lastPieceCountRef = useRef<number>(doc.pieces.length);
  useEffect(() => {
    if (doc.archetypeId !== lastArchetypeRef.current) {
      lastArchetypeRef.current = doc.archetypeId;
      lastPieceCountRef.current = doc.pieces.length;
      setViewBox(computeDocumentBounds(doc));
      setPolyPoints([]);
      setSegDraft(null);
      setFreeDraft(null);
    } else if (doc.pieces.length > lastPieceCountRef.current) {
      lastPieceCountRef.current = doc.pieces.length;
      setViewBox(computeDocumentBounds(doc));
    } else if (doc.pieces.length !== lastPieceCountRef.current) {
      lastPieceCountRef.current = doc.pieces.length;
    }
  }, [doc]);

  // Clear in-progress multi-step drafts whenever switching tools
  useEffect(() => {
    setPolyPoints([]);
    setSegDraft(null);
    setFreeDraft(null);
    setInternalLineDraft(null);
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
      } else if (k === 'v') {
        e.preventDefault();
        sim.setPattern2DTool('transform-move');
      } else if (k === 's') {
        e.preventDefault();
        sim.setPattern2DTool('transform-scale');
      } else if (k === 'q') {
        e.preventDefault();
        sim.setPattern2DTool('transform-rotate');
      } else if (k === 'o') {
        e.preventDefault();
        sim.setPattern2DTool('create-form');
      } else if (k === 'u') {
        e.preventDefault();
        sim.setPattern2DTool('boolean-ops');
      } else if (k === 'l') {
        e.preventDefault();
        sim.setPattern2DTool('internal-fold');
      } else if (k === 'i') {
        e.preventDefault();
        sim.setPattern2DTool('internal-stitch');
      } else if (k === 't') {
        e.preventDefault();
        sim.setPattern2DTool('measure');
      } else if (k === 'h') {
        e.preventDefault();
        sim.setPattern2DTool('garment-feature');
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
        if (selection.kind === 'internal-line') {
          e.preventDefault();
          sim.deleteInternalLine(selection.lineId);
          sim.setPattern2DSelection({ kind: 'none' });
        } else if (selection.kind === 'feature') {
          e.preventDefault();
          sim.updatePattern2DDocument(
            prev => deletePattern2DGarmentFeature(prev, selection.featureId),
            { immediateSync: true }
          );
          sim.setPattern2DSelection({ kind: 'none' });
        } else if (selection.kind === 'sewing') {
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
    [doc.pieces.length, finishPolygonCreation, flashNotice, polyPoints.length, selection, sim, tool]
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

      const rawBoardPt = clientToBoard(e.clientX, e.clientY);
      const boardPt = snapPt(rawBoardPt);
      const hitTolVertex = Math.max(2.6, boardUnitsPerPx * 11);
      const hitTolEdge = Math.max(2.4, boardUnitsPerPx * 10);

      setOpenMenuId(null);

      // 0A. TAPE MEASURE TOOL (T)
      if (tool === 'measure') {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragOp({
          kind: 'measure-tape',
          startBoard: boardPt,
          currentBoard: boardPt
        });
        return;
      }

      // 0A-2. PARAMETRIC FORMS CREATOR (O) — click board to place active preset
      if (tool === 'create-form') {
        const createdId = sim.createFormPiece(sim.activeFormPreset, {
          boardX: boardPt.x,
          boardY: boardPt.y
        });
        sim.setPattern2DSelection({ kind: 'face', pieceId: createdId });
        flashNotice(`Placed parametric ${sim.activeFormPreset} form & synced to 3D.`);
        return;
      }

      // 0A-3. 2D BOOLEAN OPS (U) — click assigns Piece A, Shift+Click (or 2nd click) assigns Piece B
      if (tool === 'boolean-ops') {
        const faceHit = hitTestPattern2DFace(doc, rawBoardPt.x, rawBoardPt.y);
        if (faceHit) {
          if (e.shiftKey || (booleanPieceAId && booleanPieceAId !== faceHit.id)) {
            setBooleanPieceBId(faceHit.id);
            flashNotice(`Boolean Cutter B = ${faceHit.code} (${faceHit.name}). Click Union / Subtract / Intersect.`);
          } else {
            setBooleanPieceAId(faceHit.id);
            sim.setPattern2DSelection({ kind: 'face', pieceId: faceHit.id });
            flashNotice(`Boolean Base A = ${faceHit.code} (${faceHit.name}). Click a 2nd piece for B.`);
          }
        }
        return;
      }

      // 0A-4. INTERNAL FOLD LINE (L) & INTERNAL STITCH LINE (I) — 2-click inside piece
      if (tool === 'internal-fold' || tool === 'internal-stitch') {
        // Check if clicking existing internal line to select it
        for (const line of doc.internalLines ?? []) {
          const lp = doc.pieces.find(p => p.id === line.pieceId);
          if (!lp) continue;
          const ax = lp.boardX + line.x1;
          const ay = lp.boardY + line.y1;
          const bx = lp.boardX + line.x2;
          const by = lp.boardY + line.y2;
          const dx = bx - ax;
          const dy = by - ay;
          const lenSq = Math.max(1e-4, dx * dx + dy * dy);
          const t = Math.max(0, Math.min(1, ((rawBoardPt.x - ax) * dx + (rawBoardPt.y - ay) * dy) / lenSq));
          const px = ax + dx * t;
          const py = ay + dy * t;
          if (Math.hypot(rawBoardPt.x - px, rawBoardPt.y - py) <= hitTolEdge * 1.4) {
            sim.setPattern2DSelection({ kind: 'internal-line', lineId: line.id });
            setInternalLineDraft(null);
            return;
          }
        }

        const faceHit = hitTestPattern2DFace(doc, rawBoardPt.x, rawBoardPt.y);
        if (!faceHit) {
          setInternalLineDraft(null);
          flashNotice('Click inside a pattern piece to start a fold or stitch line.');
          return;
        }
        const localX = boardPt.x - faceHit.boardX;
        const localY = boardPt.y - faceHit.boardY;
        if (!internalLineDraft || internalLineDraft.pieceId !== faceHit.id) {
          setInternalLineDraft({ pieceId: faceHit.id, x1: localX, y1: localY });
          sim.setPattern2DSelection({ kind: 'face', pieceId: faceHit.id });
          flashNotice(
            `${tool === 'internal-fold' ? 'Fold' : 'Stitch'} start set on ${faceHit.code} — click 2nd point.`
          );
        } else {
          const lineId = sim.addInternalLine({
            pieceId: faceHit.id,
            kind: tool === 'internal-fold' ? 'fold' : 'stitch',
            x1: internalLineDraft.x1,
            y1: internalLineDraft.y1,
            x2: localX,
            y2: localY,
            foldAngleDeg: sim.activeInternalFoldAngle,
            foldStrength: sim.activeInternalFoldStrength,
            stitchStyle: sim.activeStitchStyle,
            colorHex: tool === 'internal-fold' ? '#F59E0B' : sim.activeStitchColorHex
          });
          setInternalLineDraft(null);
          sim.setPattern2DSelection({ kind: 'internal-line', lineId });
        }
        return;
      }

      // 0A-5. 2D TRANSFORM TOOLS (Move / Scale / Rotate with Interactive Handles)
      if (
        tool === 'transform-move' ||
        tool === 'transform-scale' ||
        tool === 'transform-rotate'
      ) {
        const activePiece =
          selection.kind === 'face' || selection.kind === 'edge' || selection.kind === 'vertex'
            ? doc.pieces.find(p => p.id === selection.pieceId)
            : null;
        if (activePiece) {
          const b = getPieceLocalBoundsCm(activePiece);
          const bx0 = activePiece.boardX + b.minX;
          const by0 = activePiece.boardY + b.minY;
          const bx1 = activePiece.boardX + b.maxX;
          const by1 = activePiece.boardY + b.maxY;
          const centerBoard = { x: (bx0 + bx1) * 0.5, y: (by0 + by1) * 0.5 };
          const rotHandlePt = { x: centerBoard.x, y: by0 - Math.max(4, b.height * 0.14) };

          if (
            (tool === 'transform-rotate' || tool === 'transform-scale') &&
            Math.hypot(rawBoardPt.x - rotHandlePt.x, rawBoardPt.y - rotHandlePt.y) <=
              hitTolVertex * 1.6
          ) {
            sim.beginPatternHistoryBatch(`Rotate ${activePiece.code}`);
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragOp({
              kind: 'rotate-piece',
              pieceId: activePiece.id,
              centerBoard,
              prevAngleDeg: (Math.atan2(rawBoardPt.y - centerBoard.y, rawBoardPt.x - centerBoard.x) * 180) / Math.PI
            });
            return;
          }

          const corners = [
            { x: bx0, y: by0 },
            { x: bx1, y: by0 },
            { x: bx1, y: by1 },
            { x: bx0, y: by1 }
          ];
          const hitCorner = corners.find(
            c => Math.hypot(rawBoardPt.x - c.x, rawBoardPt.y - c.y) <= hitTolVertex * 1.6
          );
          if (hitCorner && (tool === 'transform-scale' || tool === 'transform-move')) {
            sim.beginPatternHistoryBatch(`Scale ${activePiece.code}`);
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragOp({
              kind: 'scale-piece',
              pieceId: activePiece.id,
              centerBoard,
              startDist: Math.max(2, Math.hypot(rawBoardPt.x - centerBoard.x, rawBoardPt.y - centerBoard.y)),
              prevScale: 1
            });
            return;
          }
        }

        const faceHit = hitTestPattern2DFace(doc, rawBoardPt.x, rawBoardPt.y);
        if (faceHit) {
          sim.setPattern2DSelection({ kind: 'face', pieceId: faceHit.id });
          const b = getPieceLocalBoundsCm(faceHit);
          const centerBoard = {
            x: faceHit.boardX + (b.minX + b.maxX) * 0.5,
            y: faceHit.boardY + (b.minY + b.maxY) * 0.5
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (tool === 'transform-rotate') {
            sim.beginPatternHistoryBatch(`Rotate ${faceHit.code}`);
            setDragOp({
              kind: 'rotate-piece',
              pieceId: faceHit.id,
              centerBoard,
              prevAngleDeg: (Math.atan2(rawBoardPt.y - centerBoard.y, rawBoardPt.x - centerBoard.x) * 180) / Math.PI
            });
          } else if (tool === 'transform-scale') {
            sim.beginPatternHistoryBatch(`Scale ${faceHit.code}`);
            setDragOp({
              kind: 'scale-piece',
              pieceId: faceHit.id,
              centerBoard,
              startDist: Math.max(2, Math.hypot(rawBoardPt.x - centerBoard.x, rawBoardPt.y - centerBoard.y)),
              prevScale: 1
            });
          } else {
            sim.beginPatternHistoryBatch(`Move ${faceHit.code}`);
            setDragOp({
              kind: 'move-face',
              pieceId: faceHit.id,
              lastBoard: boardPt
            });
          }
          return;
        }
        sim.setPattern2DSelection({ kind: 'none' });
        return;
      }

      // 0B. GARMENT FEATURES TOOL (H) — Place Zippers, Buttons, Snaps, Belt Loops, Darts, Notches, Topstitch
      if (tool === 'garment-feature') {
        // First check if user clicked an existing feature to select it
        for (const feat of doc.features ?? []) {
          const fp = doc.pieces.find(p => p.id === feat.pieceId);
          if (!fp) continue;
          const ax = fp.boardX + feat.localX;
          const ay = fp.boardY + feat.localY;
          const bx = fp.boardX + (feat.localX2 ?? feat.localX);
          const by = fp.boardY + (feat.localY2 ?? feat.localY);
          const mx = (ax + bx) * 0.5;
          const my = (ay + by) * 0.5;
          if (
            Math.hypot(rawBoardPt.x - mx, rawBoardPt.y - my) <= hitTolEdge * 1.6 ||
            Math.hypot(rawBoardPt.x - ax, rawBoardPt.y - ay) <= hitTolEdge * 1.2 ||
            Math.hypot(rawBoardPt.x - bx, rawBoardPt.y - by) <= hitTolEdge * 1.2
          ) {
            sim.setPattern2DSelection({ kind: 'feature', featureId: feat.id });
            return;
          }
        }

        // Check if clicking near an edge (ideal for Zippers, Notches, Topstitch, Belt Loops)
        const edgeHit = hitTestPattern2DEdge(doc, rawBoardPt.x, rawBoardPt.y, hitTolEdge * 1.8);
        const faceHit = hitTestPattern2DFace(doc, rawBoardPt.x, rawBoardPt.y);
        const targetPiece = edgeHit
          ? doc.pieces.find(p => p.id === edgeHit.pieceId)
          : faceHit;
        if (!targetPiece) {
          flashNotice('Click on a pattern piece or edge to place this garment feature.');
          return;
        }

        const bounds = getPieceLocalBoundsCm(targetPiece);
        const localClick: Pattern2DPoint = {
          x: boardPt.x - targetPiece.boardX,
          y: boardPt.y - targetPiece.boardY
        };

        let startLocal = localClick;
        let endLocal: Pattern2DPoint = { x: localClick.x, y: localClick.y + 12 };
        let attachedEdgeIndex: number | undefined;
        let attachedSewingId: string | undefined;

        if (activeFeatureKind === 'zipper' || activeFeatureKind === 'topstitch') {
          if (edgeHit && edgeHit.pieceId === targetPiece.id) {
            attachedEdgeIndex = edgeHit.edgeIndex;
            const p0 = evaluateEdgePointBoard(targetPiece, edgeHit.edgeIndex, 0.06);
            const p1 = evaluateEdgePointBoard(targetPiece, edgeHit.edgeIndex, 0.94);
            startLocal = { x: p0.x - targetPiece.boardX, y: p0.y - targetPiece.boardY };
            endLocal = { x: p1.x - targetPiece.boardX, y: p1.y - targetPiece.boardY };
            if (activeFeatureKind === 'zipper') {
              const matchedSeam = doc.sewingLines.find(
                s =>
                  (s.a.pieceId === targetPiece.id && s.a.edgeIndex === edgeHit.edgeIndex) ||
                  (s.b.pieceId === targetPiece.id && s.b.edgeIndex === edgeHit.edgeIndex)
              );
              attachedSewingId = matchedSeam?.id;
            }
          } else {
            const halfLen = Math.max(8, Math.min(20, bounds.height * 0.36));
            startLocal = { x: localClick.x, y: Math.max(bounds.minY + 1, localClick.y - halfLen * 0.5) };
            endLocal = { x: localClick.x, y: Math.min(bounds.maxY - 1, localClick.y + halfLen * 0.5) };
          }
        } else if (activeFeatureKind === 'button-row') {
          const rowHalf = Math.max(6, Math.min(18, bounds.height * 0.34));
          startLocal = { x: localClick.x, y: Math.max(bounds.minY + 2, localClick.y - rowHalf) };
          endLocal = { x: localClick.x, y: Math.min(bounds.maxY - 2, localClick.y + rowHalf) };
        } else if (activeFeatureKind === 'snap-rivet') {
          startLocal = localClick;
          endLocal = { x: localClick.x, y: localClick.y + 0.5 };
        } else if (activeFeatureKind === 'belt-loop') {
          startLocal = { x: localClick.x, y: localClick.y - 2.2 };
          endLocal = { x: localClick.x, y: localClick.y + 2.2 };
        } else if (activeFeatureKind === 'drawstring') {
          startLocal = { x: localClick.x - 1.8, y: localClick.y };
          endLocal = { x: localClick.x + 1.8, y: localClick.y };
        } else if (activeFeatureKind === 'dart') {
          startLocal = { x: localClick.x, y: Math.max(bounds.minY + 1, localClick.y - 5.5) };
          endLocal = { x: localClick.x, y: Math.min(bounds.maxY - 1, localClick.y + 5.5) };
        } else if (activeFeatureKind === 'notch') {
          if (edgeHit && edgeHit.pieceId === targetPiece.id) {
            attachedEdgeIndex = edgeHit.edgeIndex;
            const ep = evaluateEdgePointBoard(targetPiece, edgeHit.edgeIndex, edgeHit.t);
            const tan = evaluateEdgeTangent(targetPiece, edgeHit.edgeIndex, edgeHit.t);
            startLocal = { x: ep.x - targetPiece.boardX, y: ep.y - targetPiece.boardY };
            endLocal = {
              x: startLocal.x - tan.y * 1.4,
              y: startLocal.y + tan.x * 1.4
            };
          } else {
            startLocal = localClick;
            endLocal = { x: localClick.x, y: localClick.y + 1.4 };
          }
        }

        if (activeFeatureKind === 'zipper' || activeFeatureKind === 'button-row') {
          const splitFrac = Math.max(
            0.18,
            Math.min(0.82, (localClick.x - bounds.minX) / Math.max(1e-4, bounds.width))
          );
          sim.addOpeningHardware(activeFeatureKind, targetPiece.id, {
            splitFractionX: splitFrac,
            openRatio: activeFeatureKind === 'zipper' ? 0.35 : 0.25,
            zipperStyle: activeFeatureKind === 'zipper' ? sim.activeZipperStyle : undefined,
            buttonThreadStyle:
              activeFeatureKind === 'button-row' ? sim.activeButtonThreadStyle : undefined
          });
          return;
        }

        const spec = GARMENT_FEATURE_SPECS[activeFeatureKind];
        const added = addPattern2DGarmentFeature(doc, {
          kind: activeFeatureKind,
          label: `${spec.label} (${targetPiece.code})`,
          pieceId: targetPiece.id,
          localX: startLocal.x,
          localY: startLocal.y,
          localX2: endLocal.x,
          localY2: endLocal.y,
          edgeIndex: attachedEdgeIndex,
          sewingId: attachedSewingId,
          count: spec.defaultCount,
          sizeMm: spec.defaultSizeMm,
          openRatio: undefined,
          finish: spec.defaultFinish,
          colorHex: spec.defaultColorHex
        });
        sim.updatePattern2DDocument(() => added.doc, { immediateSync: true });
        sim.setPattern2DSelection({ kind: 'feature', featureId: added.featureId });
        flashNotice(
          `Added ${spec.label} to ${targetPiece.code}${attachedSewingId ? ' (linked to 3D seam!)' : ' & synced to 3D'}.`
        );
        return;
      }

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
      activeFeatureKind,
      boardUnitsPerPx,
      booleanPieceAId,
      clientToBoard,
      doc,
      finishPolygonCreation,
      flashNotice,
      freeDraft,
      internalLineDraft,
      polyPoints,
      segDraft,
      selectedEdgeCurveHandle,
      selection,
      sim,
      snapPt,
      tool,
      viewBox
    ]
  );

  const handleBoardPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const rawBoardPt = clientToBoard(e.clientX, e.clientY);
      const boardPt = snapPt(rawBoardPt);
      setCursorBoard(rawBoardPt);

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

        if (dragOp.kind === 'measure-tape') {
          setDragOp({ ...dragOp, currentBoard: boardPt });
          return;
        }

        if (dragOp.kind === 'move-face') {
          const dx = boardPt.x - dragOp.lastBoard.x;
          const dy = boardPt.y - dragOp.lastBoard.y;
          if (Math.hypot(dx, dy) > 0.05) {
            setDragOp({ ...dragOp, lastBoard: boardPt });
            sim.updatePattern2DDocument(
              prev => movePattern2DPieceOnBoard(prev, dragOp.pieceId, dx, dy),
              { skipHistory: true }
            );
          }
          return;
        }

        if (dragOp.kind === 'scale-piece') {
          const curDist = Math.max(
            1,
            Math.hypot(rawBoardPt.x - dragOp.centerBoard.x, rawBoardPt.y - dragOp.centerBoard.y)
          );
          const totalScale = Math.max(0.4, Math.min(2.5, curDist / dragOp.startDist));
          const stepFactor = totalScale / Math.max(0.05, dragOp.prevScale);
          if (Math.abs(stepFactor - 1) > 0.01) {
            setDragOp({ ...dragOp, prevScale: totalScale });
            sim.transformPiece2D(
              dragOp.pieceId,
              { scaleX: stepFactor, scaleY: stepFactor },
              { skipHistory: true, immediateSync: false }
            );
          }
          return;
        }

        if (dragOp.kind === 'rotate-piece') {
          const curAngleDeg =
            (Math.atan2(rawBoardPt.y - dragOp.centerBoard.y, rawBoardPt.x - dragOp.centerBoard.x) *
              180) /
            Math.PI;
          let deltaDeg = curAngleDeg - dragOp.prevAngleDeg;
          if (deltaDeg > 180) deltaDeg -= 360;
          if (deltaDeg < -180) deltaDeg += 360;
          if (Math.abs(deltaDeg) >= 0.6) {
            setDragOp({ ...dragOp, prevAngleDeg: curAngleDeg });
            sim.transformPiece2D(
              dragOp.pieceId,
              { rotateDeg: deltaDeg },
              { skipHistory: true, immediateSync: false }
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
        const vHit = hitTestPattern2DVertex(doc, rawBoardPt.x, rawBoardPt.y, hitTolVertex * 1.2);
        setHoverVertex(vHit ? { pieceId: vHit.pieceId, vertexIndex: vHit.vertexIndex } : null);
        setHoverEdge(null);
        setHoverSewingId(null);
      } else if (
        tool === 'select-edge' ||
        tool === 'add-point' ||
        tool === 'segment-sewing' ||
        tool === 'free-sewing' ||
        tool === 'edge-finish' ||
        (tool === 'garment-feature' &&
          (activeFeatureKind === 'zipper' ||
            activeFeatureKind === 'notch' ||
            activeFeatureKind === 'topstitch'))
      ) {
        const eHit = hitTestPattern2DEdge(doc, rawBoardPt.x, rawBoardPt.y, hitTolEdge * 1.3);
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
        const sHit = hitTestPattern2DSewing(doc, rawBoardPt.x, rawBoardPt.y, hitTolEdge * 1.4);
        setHoverSewingId(sHit ? sHit.id : null);
        setHoverEdge(null);
        setHoverVertex(null);
      } else {
        setHoverEdge(null);
        setHoverVertex(null);
        setHoverSewingId(null);
      }
    },
    [activeFeatureKind, boardUnitsPerPx, clientToBoard, doc, dragOp, sim, snapPt, tool]
  );

  const handleBoardPointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (!dragOp) return;

      if (dragOp.kind === 'measure-tape') {
        const dist = Math.hypot(
          dragOp.currentBoard.x - dragOp.startBoard.x,
          dragOp.currentBoard.y - dragOp.startBoard.y
        );
        if (dist >= 1.0) {
          setMeasurements(prev => [
            ...prev.slice(-7),
            {
              id: `meas-${Date.now().toString(36)}`,
              a: dragOp.startBoard,
              b: dragOp.currentBoard
            }
          ]);
          flashNotice(`Measured ${formatDist(dist)}`);
        }
      } else if (dragOp.kind === 'create-rect') {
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
      } else if (dragOp.kind === 'scale-piece' || dragOp.kind === 'rotate-piece') {
        void sim.syncPattern2DTo3D();
      }
      setDragOp(null);
    },
    [doc, dragOp, flashNotice, formatDist, sim]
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

  const selectedFeature = useMemo<Pattern2DGarmentFeature | null>(() => {
    if (selection.kind !== 'feature') return null;
    return (doc.features ?? []).find(f => f.id === selection.featureId) ?? null;
  }, [doc.features, selection]);

  const selectedInternalLine = useMemo<Pattern2DInternalLine | null>(() => {
    if (selection.kind !== 'internal-line') return null;
    return (doc.internalLines ?? []).find(l => l.id === selection.lineId) ?? null;
  }, [doc.internalLines, selection]);

  const effectiveBoolPieceA =
    doc.pieces.find(p => p.id === booleanPieceAId) ??
    (selectedPiece ?? doc.pieces[0] ?? null);
  const effectiveBoolPieceB =
    doc.pieces.find(p => p.id === booleanPieceBId && p.id !== effectiveBoolPieceA?.id) ??
    doc.pieces.find(p => p.id !== effectiveBoolPieceA?.id) ??
    null;

  const handleExportSvg = useCallback(() => {
    const svgText = exportPattern2DToSvg(doc);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `patroner-pattern-${doc.archetypeId}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashNotice('Exported 1:1 metric 2D pattern as SVG.');
  }, [doc, flashNotice]);

  // Grid line positions in cm (configurable step + major/minor lines)
  const gridLines = useMemo(() => {
    const autoStep = viewBox.w > 190 ? 20 : viewBox.w > 95 ? 10 : 5;
    const step = gridStepChoice === 'auto' ? autoStep : gridStepChoice;
    const xs: number[] = [];
    const ys: number[] = [];
    const startX = Math.floor(viewBox.x / step) * step;
    const endX = viewBox.x + viewBox.w;
    for (let x = startX; x <= endX && xs.length < 240; x += step) xs.push(x);
    const startY = Math.floor(viewBox.y / step) * step;
    const endY = viewBox.y + viewBox.h;
    for (let y = startY; y <= endY && ys.length < 240; y += step) ys.push(y);
    return { xs, ys, step };
  }, [gridStepChoice, viewBox]);

  // Calibrated Top & Left Ruler Ticks
  const rulerTicks = useMemo(() => {
    const unitPerCm = unitSystem === 'in' ? 1 / 2.54 : 1;
    const majorUnit = unitSystem === 'in' ? (viewBox.w > 150 ? 10 : 5) : viewBox.w > 180 ? 20 : 10;
    const majorCm = majorUnit / unitPerCm;
    const minorCm = majorCm / 5;
    const xTicks: Array<{ posCm: number; label: string | null; major: boolean }> = [];
    const yTicks: Array<{ posCm: number; label: string | null; major: boolean }> = [];
    const xStart = Math.floor(viewBox.x / minorCm) * minorCm;
    const xEnd = viewBox.x + viewBox.w;
    for (let x = xStart; x <= xEnd && xTicks.length < 220; x += minorCm) {
      const idx = Math.round(x / minorCm);
      const major = idx % 5 === 0;
      xTicks.push({
        posCm: x,
        label: major ? `${Math.round(x * unitPerCm)}` : null,
        major
      });
    }
    const yStart = Math.floor(viewBox.y / minorCm) * minorCm;
    const yEnd = viewBox.y + viewBox.h;
    for (let y = yStart; y <= yEnd && yTicks.length < 220; y += minorCm) {
      const idx = Math.round(y / minorCm);
      const major = idx % 5 === 0;
      yTicks.push({
        posCm: y,
        label: major ? `${Math.round(y * unitPerCm)}` : null,
        major
      });
    }
    return { xTicks, yTicks };
  }, [unitSystem, viewBox]);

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
      {/* Row 1: Clean Single-Line 2D Studio Header with Undo/Redo & Actions Menu */}
      <div className="px-2.5 py-1.5 bg-white border-b border-neutral-300 flex items-center justify-between gap-1.5 shrink-0">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-[11px] font-semibold tracking-tight text-neutral-900 whitespace-nowrap">
            2D Pattern
          </span>
          <span
            data-testid="sim3d-2d-stats"
            className="text-[9.5px] font-mono text-neutral-500 tabular-nums whitespace-nowrap"
          >
            {doc.pieces.length}p · {doc.sewingLines.length}s
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Unified Undo / Redo */}
          <button
            type="button"
            data-testid="sim3d-2d-undo-btn"
            disabled={!sim.canUndo}
            onClick={sim.undoPatternEdit}
            title={sim.undoLabel ? `Undo: ${sim.undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
            className="h-6 w-6 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 disabled:opacity-35 text-neutral-700 flex items-center justify-center cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="sim3d-2d-redo-btn"
            disabled={!sim.canRedo}
            onClick={sim.redoPatternEdit}
            title={sim.redoLabel ? `Redo: ${sim.redoLabel} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'}
            className="h-6 w-6 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 disabled:opacity-35 text-neutral-700 flex items-center justify-center cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-neutral-300 mx-0.5" aria-hidden="true" />

          {/* Clean File, Pattern Ops & Drafting View Popover Menu */}
          <div className="relative">
            <button
              type="button"
              data-testid="sim3d-2d-actions-menu-btn"
              aria-expanded={openMenuId === 'actions'}
              onClick={() => setOpenMenuId(prev => (prev === 'actions' ? null : 'actions'))}
              className={`h-6 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                openMenuId === 'actions'
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Menu</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-70" />
            </button>

            {openMenuId === 'actions' && (
              <div
                data-testid="sim3d-2d-actions-menu"
                className="absolute right-0 top-7 w-56 bg-white border border-neutral-300 rounded-sm shadow-lg p-1.5 z-40 space-y-1.5 text-[10.5px]"
              >
                <div className="px-1.5 pt-0.5 text-[9px] font-mono uppercase tracking-wider text-neutral-400">
                  Pattern File & Sync
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    data-testid="sim3d-2d-import-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      setImportModalOpen(true);
                    }}
                    className="h-6 px-2 rounded-xs border border-[#C2593F]/40 bg-[#FDEEE8] hover:bg-[#F8DBD0] text-[#9E3E26] text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Import</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-export-svg-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      handleExportSvg();
                    }}
                    className="h-6 px-2 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Export SVG</span>
                  </button>
                </div>

                <div className="h-px bg-neutral-200" />
                <div className="px-1.5 text-[9px] font-mono uppercase tracking-wider text-neutral-400">
                  Sewing & Construction
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    data-testid="sim3d-2d-autosync-btn"
                    aria-pressed={sim.pattern2DAutoSync}
                    onClick={() => sim.setPattern2DAutoSync(!sim.pattern2DAutoSync)}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center justify-between cursor-pointer"
                  >
                    <span>Auto-Sync to 3D</span>
                    <span className={`font-mono text-[9.5px] ${sim.pattern2DAutoSync ? 'text-emerald-700 font-semibold' : 'text-neutral-400'}`}>
                      {sim.pattern2DAutoSync ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-arrange-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      void sim.syncPattern2DTo3D(true);
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-sky-600" />
                    <span>Arrange Panels in 3D</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-auto-contact-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      sim.updatePattern2DDocument(prev => autoApplyContactEdgeFinishes(prev), {
                        immediateSync: true
                      });
                      flashNotice('Applied elastic contact grip to neck, wrist, waist & ankle edges.');
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3 h-3 text-teal-600" />
                    <span>Auto-Bind Contact Edges</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-stay-tape-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      sim.updatePattern2DDocument(prev => autoApplyStayTapeToStructuralSeams(prev), {
                        immediateSync: true
                      });
                      flashNotice('Applied Stay Tape reinforcement to structural seams.');
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3 text-amber-600" />
                    <span>Apply Stay Tape to Seams</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-flip-all-normals-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      sim.updatePattern2DDocument(prev => flipAllPattern2DNormals(prev), {
                        immediateSync: true
                      });
                      flashNotice('Flipped 3D surface normals for all pattern pieces.');
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <FlipVertical2 className="w-3 h-3 text-neutral-600" />
                    <span>Flip All Normals (F)</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-clear-seams-btn"
                    disabled={doc.sewingLines.length === 0}
                    onClick={() => {
                      setOpenMenuId(null);
                      sim.updatePattern2DDocument(prev => clearAllPattern2DSewingLines(prev), {
                        immediateSync: true
                      });
                      if (selection.kind === 'sewing') sim.setPattern2DSelection({ kind: 'none' });
                      flashNotice('Cleared all sewing lines.');
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-rose-50 disabled:opacity-40 text-rose-700 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear All Seams</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-reset-btn"
                    onClick={() => {
                      setOpenMenuId(null);
                      sim.resetPattern2DFromArchetype();
                    }}
                    className="h-6 px-2 rounded-xs hover:bg-neutral-100 text-left flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Block to Archetype</span>
                  </button>
                </div>

                <div className="h-px bg-neutral-200" />
                <div className="px-1.5 text-[9px] font-mono uppercase tracking-wider text-neutral-400">
                  Drafting Board
                </div>
                <div className="flex flex-wrap items-center gap-1 px-1 pb-0.5 text-[9.5px] font-mono">
                  <button
                    type="button"
                    data-testid="sim3d-2d-toggle-rulers"
                    aria-pressed={showRulers}
                    onClick={() => setShowRulers(v => !v)}
                    className={`h-5 px-1.5 rounded-xs border cursor-pointer ${showRulers ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white border-neutral-300'}`}
                  >
                    Rulers
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-toggle-units"
                    onClick={() => setUnitSystem(u => (u === 'cm' ? 'in' : 'cm'))}
                    className="h-5 px-1.5 rounded-xs border border-neutral-300 bg-white cursor-pointer"
                  >
                    {unitSystem.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-2d-toggle-grid"
                    aria-pressed={showGrid}
                    onClick={() => setShowGrid(v => !v)}
                    className={`h-5 px-1.5 rounded-xs border cursor-pointer ${showGrid ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white border-neutral-300'}`}
                  >
                    Grid
                  </button>
                  <select
                    aria-label="Drafting grid spacing"
                    data-testid="sim3d-2d-grid-step"
                    value={gridStepChoice}
                    onChange={e =>
                      setGridStepChoice(
                        e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 5 | 10)
                      )
                    }
                    className="h-5 px-1 rounded-xs border border-neutral-300 bg-white text-[9.5px]"
                  >
                    <option value="auto">Auto</option>
                    <option value="1">1cm</option>
                    <option value="5">5cm</option>
                    <option value="10">10cm</option>
                  </select>
                  <select
                    aria-label="Snap to grid increment"
                    data-testid="sim3d-2d-snap-select"
                    value={snapStepCm}
                    onChange={e => setSnapStepCm(Number(e.target.value) as 0 | 0.5 | 1 | 2)}
                    className="h-5 px-1 rounded-xs border border-neutral-300 bg-white text-[9.5px]"
                  >
                    <option value="0">Snap Off</option>
                    <option value="0.5">0.5cm</option>
                    <option value="1">1cm</option>
                    <option value="2">2cm</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="sim3d-2d-sync-btn"
            onClick={() => void sim.syncPattern2DTo3D(false)}
            title="Compile 2D Patterns & Sewing Lines into 3D Mesh Now"
            className="h-6 px-2 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sync</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-sew-drape-btn"
            onClick={handleSewAndDrape}
            title="Arrange & Live Sew Panels onto 3D Avatar"
            className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            <span>Sew</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-2d-fit-btn"
            onClick={handleFitView}
            title="Fit All 2D Patterns to View"
            className="h-6 w-6 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-600 flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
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

      {/* Row 2: Clean Categorized CAD Tool Bar with Dropdown Sub-Menus (Zero Clipping) */}
      <div
        data-testid="sim3d-2d-toolbar"
        className="px-1.5 py-1 bg-[#EFECE5] border-b border-neutral-300 flex flex-wrap items-center gap-1 shrink-0 relative z-30"
      >
        {TOOL_GROUPS.map(grp => {
          const activeItem = grp.items.find(item => item.id === tool);
          const displayItem = activeItem ?? grp.items[0];
          const isSingle = grp.items.length === 1;
          const isOpen = openMenuId === `grp-${grp.id}`;
          const DisplayIcon = displayItem.Icon;
          const alignRight = grp.id === 'lines' || grp.id === 'finish';

          return (
            <div key={grp.id} className="relative">
              <button
                type="button"
                data-testid={
                  isSingle ? `sim3d-2d-tool-${displayItem.id}` : `sim3d-2d-group-${grp.id}`
                }
                aria-pressed={Boolean(activeItem)}
                aria-expanded={isSingle ? undefined : isOpen}
                title={displayItem.title}
                onClick={() => {
                  if (isSingle) {
                    sim.setPattern2DTool(displayItem.id);
                    setOpenMenuId(null);
                  } else {
                    setOpenMenuId(prev => (prev === `grp-${grp.id}` ? null : `grp-${grp.id}`));
                  }
                }}
                className={`h-6.5 px-1.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  activeItem
                    ? 'bg-[#C2593F] text-white border-[#C2593F] shadow-2xs'
                    : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                }`}
              >
                <DisplayIcon className="w-3 h-3 shrink-0" />
                <span>{activeItem ? activeItem.label : grp.group}</span>
                {!isSingle && <ChevronDown className="w-2.5 h-2.5 opacity-70" />}
              </button>

              {!isSingle && isOpen && (
                <div
                  data-testid={`sim3d-2d-group-menu-${grp.id}`}
                  className={`absolute ${alignRight ? 'right-0' : 'left-0'} top-7.5 min-w-[148px] bg-white border border-neutral-300 rounded-sm shadow-lg p-1 z-40 flex flex-col gap-0.5`}
                >
                  {grp.items.map(({ id, label, keyHint, title, Icon }) => {
                    const active = tool === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`sim3d-2d-tool-${id}`}
                        aria-pressed={active}
                        title={title}
                        onClick={() => {
                          sim.setPattern2DTool(id);
                          setOpenMenuId(null);
                        }}
                        className={`h-6.5 px-2 rounded-xs text-[10.5px] font-medium flex items-center justify-between gap-2 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#C2593F] text-white'
                            : 'text-neutral-800 hover:bg-neutral-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </span>
                        <span className={`text-[9px] font-mono ${active ? 'text-white/80' : 'text-neutral-400'}`}>
                          {keyHint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Quick Drafting Status & Clear Guides/Measurements */}
        <div className="ml-auto flex items-center gap-1 text-[9.5px] font-mono text-neutral-500">
          {guides.length > 0 && (
            <button
              type="button"
              data-testid="sim3d-2d-clear-guides"
              onClick={() => setGuides([])}
              className="h-5 px-1.5 rounded-xs border border-sky-300 bg-sky-50 text-sky-900 cursor-pointer whitespace-nowrap"
            >
              ×{guides.length}G
            </button>
          )}
          {measurements.length > 0 && (
            <button
              type="button"
              data-testid="sim3d-2d-clear-measures"
              onClick={() => setMeasurements([])}
              className="h-5 px-1.5 rounded-xs border border-amber-300 bg-amber-50 text-amber-900 cursor-pointer whitespace-nowrap"
            >
              ×{measurements.length}T
            </button>
          )}
          <span className="hidden xl:inline">
            <Grid3X3 className="w-3 h-3 inline mr-0.5 opacity-60" />
            {gridLines.step}cm
          </span>
          {snapStepCm > 0 && (
            <span className="text-[#C2593F]">
              <Magnet className="w-2.5 h-2.5 inline" />
              {snapStepCm}
            </span>
          )}
        </div>
      </div>

      {/* Contextual Active Tool Options Bar (Transform / Forms / Boolean / Fold / Stitch / Trims) */}
      {(tool === 'transform-move' ||
        tool === 'transform-scale' ||
        tool === 'transform-rotate') && (
        <div
          data-testid="sim3d-2d-transform-bar"
          className="px-2.5 py-1 bg-[#F5F2EB] border-b border-neutral-300 flex flex-wrap items-center gap-1.5 text-[10px] font-mono shrink-0"
        >
          <span className="font-semibold text-neutral-700">
            {selectedPiece ? `${selectedPiece.code}:` : 'Select a piece'}
          </span>
          {tool === 'transform-move' && selectedPiece && (
            <>
              {(
                [
                  ['← X', -5, 0],
                  ['X →', 5, 0],
                  ['↑ Y', 0, -5],
                  ['Y ↓', 0, 5]
                ] as const
              ).map(([lbl, dx, dy]) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => sim.transformPiece2D(selectedPiece.id, { dxCm: dx, dyCm: dy })}
                  className="h-5.5 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 cursor-pointer"
                >
                  {lbl} 5cm
                </button>
              ))}
              <span className="text-neutral-500 ml-1">or drag piece</span>
            </>
          )}
          {tool === 'transform-scale' && selectedPiece && (
            <>
              {(
                [
                  ['-10%', 0.9, 0.9],
                  ['+10%', 1.1, 1.1],
                  ['W +10%', 1.1, 1],
                  ['H +10%', 1, 1.1]
                ] as const
              ).map(([lbl, sx, sy]) => (
                <button
                  key={lbl}
                  type="button"
                  data-testid={`sim3d-2d-scale-${lbl.replace(/[^a-z0-9]/gi, '').toLowerCase()}`}
                  onClick={() => sim.transformPiece2D(selectedPiece.id, { scaleX: sx, scaleY: sy })}
                  className="h-5.5 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 cursor-pointer"
                >
                  {lbl}
                </button>
              ))}
              <span className="text-neutral-500 ml-1">or drag corner handle</span>
            </>
          )}
          {tool === 'transform-rotate' && selectedPiece && (
            <>
              {([-45, -15, 15, 45, 90] as const).map(deg => (
                <button
                  key={deg}
                  type="button"
                  data-testid={`sim3d-2d-rot-${deg}`}
                  onClick={() => sim.transformPiece2D(selectedPiece.id, { rotateDeg: deg })}
                  className="h-5.5 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 cursor-pointer"
                >
                  {deg > 0 ? `+${deg}°` : `${deg}°`}
                </button>
              ))}
              <span className="text-neutral-500 ml-1">or drag top knob</span>
            </>
          )}
        </div>
      )}

      {tool === 'create-form' && (
        <div
          data-testid="sim3d-2d-forms-bar"
          className="px-2 py-1 bg-[#F5F2EB] border-b border-neutral-300 flex flex-wrap items-center gap-1 shrink-0"
        >
          {PATTERN_2D_FORM_LIST.map(form => {
            const active = sim.activeFormPreset === form.id;
            return (
              <button
                key={form.id}
                type="button"
                data-testid={`sim3d-2d-form-${form.id}`}
                aria-pressed={active}
                onClick={() => sim.setActiveFormPreset(form.id)}
                className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {form.label}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="sim3d-2d-form-add-btn"
            onClick={() => {
              const id = sim.createFormPiece(sim.activeFormPreset);
              sim.setPattern2DSelection({ kind: 'face', pieceId: id });
              flashNotice(`Added ${sim.activeFormPreset} form & synced to 3D.`);
            }}
            className="h-5.5 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[9.5px] font-semibold cursor-pointer ml-auto"
          >
            + Place Form
          </button>
        </div>
      )}

      {tool === 'boolean-ops' && (
        <div
          data-testid="sim3d-2d-boolean-bar"
          className="px-2 py-1 bg-[#F5F2EB] border-b border-neutral-300 flex flex-wrap items-center gap-1.5 text-[10px] font-mono shrink-0"
        >
          <select
            data-testid="sim3d-2d-bool-a"
            aria-label="Boolean Piece A"
            value={effectiveBoolPieceA?.id ?? ''}
            onChange={e => setBooleanPieceAId(e.target.value)}
            className="h-5.5 px-1 rounded-xs border border-neutral-300 bg-white text-[9.5px]"
          >
            {doc.pieces.map(p => (
              <option key={p.id} value={p.id}>
                A: {p.code} ({p.name})
              </option>
            ))}
          </select>
          <select
            data-testid="sim3d-2d-bool-b"
            aria-label="Boolean Piece B"
            value={effectiveBoolPieceB?.id ?? ''}
            onChange={e => setBooleanPieceBId(e.target.value)}
            className="h-5.5 px-1 rounded-xs border border-neutral-300 bg-white text-[9.5px]"
          >
            {doc.pieces
              .filter(p => p.id !== effectiveBoolPieceA?.id)
              .map(p => (
                <option key={p.id} value={p.id}>
                  B: {p.code} ({p.name})
                </option>
              ))}
          </select>
          {(
            [
              ['union', 'Union A∪B'],
              ['subtract', 'Subtract A−B'],
              ['intersect', 'Intersect A∩B']
            ] as ReadonlyArray<readonly [BooleanOperationKind, string]>
          ).map(([opId, label]) => (
            <button
              key={opId}
              type="button"
              data-testid={`sim3d-2d-bool-run-${opId}`}
              disabled={!effectiveBoolPieceA || !effectiveBoolPieceB}
              onClick={() => {
                if (effectiveBoolPieceA && effectiveBoolPieceB) {
                  const res = sim.runBooleanOperation(
                    effectiveBoolPieceA.id,
                    effectiveBoolPieceB.id,
                    opId
                  );
                  if (res.ok && res.resultPieceId) {
                    sim.setPattern2DSelection({ kind: 'face', pieceId: res.resultPieceId });
                  } else if (!res.ok) {
                    flashNotice(res.reason ?? 'Overlap pieces on the 2D board before running Boolean.');
                  }
                }
              }}
              className="h-5.5 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] disabled:opacity-40 text-white text-[9.5px] font-semibold cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tool === 'internal-fold' && (
        <div
          data-testid="sim3d-2d-fold-bar"
          className="px-2 py-1 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono shrink-0"
        >
          <span className="font-semibold text-amber-900">Fold:</span>
          <label className="inline-flex items-center gap-1">
            <span>Angle</span>
            <input
              type="range"
              min={0}
              max={180}
              step={5}
              value={sim.activeInternalFoldAngle}
              onChange={e => sim.setActiveInternalFoldAngle(Number(e.target.value))}
              className="w-14 h-1 accent-amber-600 cursor-pointer"
            />
            <span className="tabular-nums w-7">{sim.activeInternalFoldAngle}°</span>
          </label>
          <label className="inline-flex items-center gap-1">
            <span>Stiff</span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={sim.activeInternalFoldStrength}
              onChange={e => sim.setActiveInternalFoldStrength(Number(e.target.value))}
              className="w-12 h-1 accent-amber-600 cursor-pointer"
            />
            <span className="tabular-nums w-8">{Math.round(sim.activeInternalFoldStrength)}%</span>
          </label>
          <button
            type="button"
            data-testid="sim3d-2d-fold-quick-add"
            disabled={!selectedPiece && doc.pieces.length === 0}
            onClick={() => {
              const target = selectedPiece ?? doc.pieces[0];
              if (!target) return;
              const b = getPieceLocalBoundsCm(target);
              const cx = (b.minX + b.maxX) * 0.5;
              const lineId = sim.addInternalLine({
                pieceId: target.id,
                kind: 'fold',
                x1: cx,
                y1: b.minY + b.height * 0.1,
                x2: cx,
                y2: b.maxY - b.height * 0.1,
                foldAngleDeg: sim.activeInternalFoldAngle,
                foldStrength: sim.activeInternalFoldStrength,
                colorHex: '#F59E0B'
              });
              sim.setPattern2DSelection({ kind: 'internal-line', lineId });
            }}
            className="h-5.5 px-2 rounded-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer ml-auto whitespace-nowrap"
          >
            + Center Fold
          </button>
        </div>
      )}

      {tool === 'internal-stitch' && (
        <div
          data-testid="sim3d-2d-stitch-bar"
          className="px-2 py-1 bg-[#F5F2EB] border-b border-neutral-300 flex flex-wrap items-center gap-1 text-[9.5px] font-mono shrink-0"
        >
          <span className="font-semibold text-neutral-700 mr-0.5">Stitch:</span>
          {STITCH_STYLES_2D.map(st => (
            <button
              key={st.id}
              type="button"
              data-testid={`sim3d-2d-stitch-style-${st.id}`}
              aria-pressed={sim.activeStitchStyle === st.id}
              onClick={() => sim.setActiveStitchStyle(st.id)}
              className={`h-5.5 px-1.5 rounded-xs border cursor-pointer ${
                sim.activeStitchStyle === st.id
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white border-neutral-300 text-neutral-700'
              }`}
            >
              {st.label}
            </button>
          ))}
          <input
            type="color"
            aria-label="Stitch line color"
            value={sim.activeStitchColorHex}
            onChange={e => sim.setActiveStitchColorHex(e.target.value)}
            className="h-5.5 w-6 rounded-xs border border-neutral-300 cursor-pointer"
          />
          <label className="inline-flex items-center gap-1 text-[9px] text-neutral-700 ml-1">
            <span>Len</span>
            <input
              type="range"
              min={2}
              max={10}
              step={0.5}
              value={sim.activeStitchLengthMm}
              onChange={e => sim.setActiveStitchLengthMm(Number(e.target.value))}
              className="w-12 h-1 accent-[#C2593F] cursor-pointer"
            />
            <span className="tabular-nums">{sim.activeStitchLengthMm.toFixed(1)}mm</span>
          </label>
          <button
            type="button"
            data-testid="sim3d-2d-stitch-apply-seams"
            onClick={() => sim.applyStitchToAllSeams()}
            className="h-5.5 px-2 rounded-xs border border-neutral-400 bg-white hover:bg-neutral-100 text-neutral-800 font-semibold cursor-pointer"
          >
            Apply All Seams
          </button>
          <button
            type="button"
            data-testid="sim3d-2d-stitch-quick-add"
            disabled={!selectedPiece && doc.pieces.length === 0}
            onClick={() => {
              const target = selectedPiece ?? doc.pieces[0];
              if (!target) return;
              const b = getPieceLocalBoundsCm(target);
              const cy = (b.minY + b.maxY) * 0.5;
              const lineId = sim.addInternalLine({
                pieceId: target.id,
                kind: 'stitch',
                x1: b.minX + b.width * 0.1,
                y1: cy,
                x2: b.maxX - b.width * 0.1,
                y2: cy,
                stitchStyle: sim.activeStitchStyle,
                stitchLengthMm: sim.activeStitchLengthMm,
                stitchWidthMm: sim.activeStitchWidthMm,
                colorHex: sim.activeStitchColorHex
              });
              sim.setPattern2DSelection({ kind: 'internal-line', lineId });
            }}
            className="h-5.5 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white font-semibold cursor-pointer ml-auto"
          >
            + Stitch Line
          </button>
        </div>
      )}

      {/* Garment Feature Sub-Toolbar when Garment Feature Tool (H) is active */}
      {tool === 'garment-feature' && (
        <div
          data-testid="sim3d-2d-feature-bar"
          className="px-2 py-1 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-1 shrink-0"
        >
          <span className="text-[9.5px] font-mono font-semibold text-amber-900 mr-0.5">
            Place:
          </span>
          {(Object.keys(GARMENT_FEATURE_SPECS) as Pattern2DGarmentFeatureKind[]).map(kind => {
            const spec = GARMENT_FEATURE_SPECS[kind];
            const active = activeFeatureKind === kind;
            return (
              <button
                key={kind}
                type="button"
                data-testid={`sim3d-2d-feature-kind-${kind}`}
                aria-pressed={active}
                onClick={() => setActiveFeatureKind(kind)}
                className={`h-5.5 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#C2593F] text-white border-[#C2593F]'
                    : 'bg-white border-amber-300 text-amber-950 hover:bg-amber-100'
                }`}
              >
                {spec.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Multi-Step Tool Guide Banner (Polygon / Sewing / Edge Fold / Measure / Features) */}
      {(tool === 'create-polygon' ||
        tool === 'segment-sewing' ||
        tool === 'free-sewing' ||
        tool === 'edge-finish' ||
        tool === 'measure' ||
        statusNotice) && (
        <div
          data-testid="sim3d-2d-tool-banner"
          className="px-2.5 py-1 bg-sky-50 border-b border-sky-200 text-[10px] text-sky-950 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="truncate font-medium">
            {statusNotice
              ? statusNotice
              : tool === 'measure'
                ? 'Tape Measure (T): Click and drag anywhere on the pattern board to measure distance, ΔX, ΔY & angle.'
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

      {/* Main Interactive SVG 2D Drafting & Sewing Canvas with Calibrated Top & Left Rulers */}
      <div className="flex-1 min-h-0 relative overflow-hidden bg-[#F7F5F0]">
        {/* Top Calibrated Horizontal Ruler (Click to add Vertical Guide Line) */}
        {showRulers && (
          <div
            data-testid="sim3d-2d-ruler-top"
            title="Click horizontal ruler to drop a vertical Guide Line"
            onClick={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = (e.clientX - rect.left) / Math.max(1, rect.width);
              const posCm = viewBox.x + frac * viewBox.w;
              setGuides(prev => [
                ...prev,
                { id: `gv-${Date.now().toString(36)}`, orientation: 'v', posCm }
              ]);
              flashNotice(`Added vertical guide at X = ${formatDist(posCm)}`);
            }}
            className="absolute top-0 left-5 right-0 h-5 z-10 bg-[#ECE8DF] border-b border-neutral-300 cursor-col-resize overflow-hidden"
          >
            <svg className="w-full h-full" preserveAspectRatio="none">
              {rulerTicks.xTicks.map((tk, idx) => {
                const pct = ((tk.posCm - viewBox.x) / viewBox.w) * 100;
                return (
                  <g key={`rx-${idx}`}>
                    <line
                      x1={`${pct}%`}
                      y1={tk.major ? 4 : 12}
                      x2={`${pct}%`}
                      y2={20}
                      stroke={tk.major ? '#525252' : '#A3A3A3'}
                      strokeWidth={1}
                    />
                    {tk.label !== null && (
                      <text
                        x={`${pct}%`}
                        y={11}
                        dx={2}
                        fontSize={8.5}
                        fontFamily="ui-monospace, monospace"
                        fill="#404040"
                      >
                        {tk.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {/* Live Cursor Tick */}
              <line
                x1={`${((cursorBoard.x - viewBox.x) / viewBox.w) * 100}%`}
                y1={0}
                x2={`${((cursorBoard.x - viewBox.x) / viewBox.w) * 100}%`}
                y2={20}
                stroke="#C2593F"
                strokeWidth={1.5}
              />
            </svg>
          </div>
        )}

        {/* Left Calibrated Vertical Ruler (Click to add Horizontal Guide Line) */}
        {showRulers && (
          <div
            data-testid="sim3d-2d-ruler-left"
            title="Click vertical ruler to drop a horizontal Guide Line"
            onClick={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = (e.clientY - rect.top) / Math.max(1, rect.height);
              const posCm = viewBox.y + frac * viewBox.h;
              setGuides(prev => [
                ...prev,
                { id: `gh-${Date.now().toString(36)}`, orientation: 'h', posCm }
              ]);
              flashNotice(`Added horizontal guide at Y = ${formatDist(posCm)}`);
            }}
            className="absolute top-5 left-0 bottom-0 w-5 z-10 bg-[#ECE8DF] border-r border-neutral-300 cursor-row-resize overflow-hidden"
          >
            <svg className="w-full h-full" preserveAspectRatio="none">
              {rulerTicks.yTicks.map((tk, idx) => {
                const pct = ((tk.posCm - viewBox.y) / viewBox.h) * 100;
                return (
                  <g key={`ry-${idx}`}>
                    <line
                      x1={tk.major ? 4 : 12}
                      y1={`${pct}%`}
                      x2={20}
                      y2={`${pct}%`}
                      stroke={tk.major ? '#525252' : '#A3A3A3'}
                      strokeWidth={1}
                    />
                    {tk.label !== null && (
                      <text
                        x={2}
                        y={`${pct}%`}
                        dy={9}
                        fontSize={8}
                        fontFamily="ui-monospace, monospace"
                        fill="#404040"
                      >
                        {tk.label}
                      </text>
                    )}
                  </g>
                );
              })}
              <line
                x1={0}
                y1={`${((cursorBoard.y - viewBox.y) / viewBox.h) * 100}%`}
                x2={20}
                y2={`${((cursorBoard.y - viewBox.y) / viewBox.h) * 100}%`}
                stroke="#C2593F"
                strokeWidth={1.5}
              />
            </svg>
          </div>
        )}

        {/* Ruler Corner Unit Badge */}
        {showRulers && (
          <div className="absolute top-0 left-0 w-5 h-5 z-20 bg-[#E5E0D6] border-r border-b border-neutral-300 flex items-center justify-center text-[7.5px] font-mono font-bold text-neutral-700">
            {unitSystem}
          </div>
        )}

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
          className={`w-full h-full touch-none ${showRulers ? 'pt-5 pl-5' : ''} ${
            dragOp?.kind === 'pan'
              ? 'cursor-grabbing'
              : tool === 'select-face'
                ? 'cursor-default'
                : 'cursor-crosshair'
          }`}
        >
          {/* Metric 2D Drafting Grid */}
          {showGrid && (
            <g stroke="#E5E0D6" strokeWidth={strokeUnit * 0.55}>
              {gridLines.xs.map(x => {
                const isMajor = Math.abs(x % (gridLines.step * 5)) < 1e-4;
                return (
                  <line
                    key={`gx-${x}`}
                    x1={x}
                    y1={viewBox.y}
                    x2={x}
                    y2={viewBox.y + viewBox.h}
                    stroke={isMajor ? '#D4CEC2' : '#E8E3D9'}
                    strokeWidth={isMajor ? strokeUnit * 0.85 : strokeUnit * 0.45}
                  />
                );
              })}
              {gridLines.ys.map(y => {
                const isMajor = Math.abs(y % (gridLines.step * 5)) < 1e-4;
                return (
                  <line
                    key={`gy-${y}`}
                    x1={viewBox.x}
                    y1={y}
                    x2={viewBox.x + viewBox.w}
                    y2={y}
                    stroke={isMajor ? '#D4CEC2' : '#E8E3D9'}
                    strokeWidth={isMajor ? strokeUnit * 0.85 : strokeUnit * 0.45}
                  />
                );
              })}
            </g>
          )}

          {/* User-Dropped Guide Lines */}
          {guides.length > 0 && (
            <g pointerEvents="none">
              {guides.map(g =>
                g.orientation === 'v' ? (
                  <line
                    key={g.id}
                    x1={g.posCm}
                    y1={viewBox.y}
                    x2={g.posCm}
                    y2={viewBox.y + viewBox.h}
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 0.9}
                    strokeDasharray={`${(strokeUnit * 4).toFixed(2)} ${(strokeUnit * 2.5).toFixed(2)}`}
                  />
                ) : (
                  <line
                    key={g.id}
                    x1={viewBox.x}
                    y1={g.posCm}
                    x2={viewBox.x + viewBox.w}
                    y2={g.posCm}
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 0.9}
                    strokeDasharray={`${(strokeUnit * 4).toFixed(2)} ${(strokeUnit * 2.5).toFixed(2)}`}
                  />
                )
              )}
            </g>
          )}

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
                {piece.colorHex && (
                  <path
                    d={pathD}
                    fill={piece.colorHex}
                    fillOpacity={isFaceSelected ? 0.24 : 0.16}
                    pointerEvents="none"
                  />
                )}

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
                {(piece.fabricId || piece.printFinish) && !isThinBand && (
                  <text
                    x={cx}
                    y={cy + strokeUnit * 14.5}
                    textAnchor="middle"
                    fontSize={Math.max(1.8, strokeUnit * 4.8)}
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#9E3E26"
                    pointerEvents="none"
                  >
                    {(piece.fabricId ?? 'custom').slice(0, 11)}
                    {piece.printFinish && piece.printFinish !== 'solid' ? ` · ${piece.printFinish.split('-')[0]}` : ''}
                  </text>
                )}
                {isFlipped && !isThinBand && (
                  <text
                    x={cx}
                    y={cy + strokeUnit * (piece.fabricId ? 20.5 : 15.2)}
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
                  const edgeColor = fin.threadColorHex || spec.colorHex;
                  const motifStyle = fin.stitchStyle;
                  const edgePts = motifStyle
                    ? Array.from({ length: 7 }, (_, si) => evaluateEdgePointBoard(piece, eIdx, si / 6))
                    : null;
                  const motifSegs =
                    motifStyle && edgePts
                      ? edgePts.slice(0, -1).flatMap((pa, si) => {
                          const pb = edgePts[si + 1];
                          return generate2DStitchMotifSegments(
                            motifStyle,
                            pa.x,
                            pa.y,
                            pb.x,
                            pb.y,
                            Math.max(0.45, strokeUnit * 3.6),
                            Math.max(0.32, strokeUnit * 2.5)
                          );
                        })
                      : [];
                  return (
                    <g
                      key={`ef-${piece.id}-${eIdx}`}
                      data-edge-finish={`${piece.id}:${eIdx}:${fin.preset}`}
                    >
                      <path
                        d={pathD}
                        fill="none"
                        stroke={edgeColor}
                        strokeWidth={strokeUnit * (motifSegs.length > 0 ? 1.7 : 3.1)}
                        strokeLinecap="round"
                        strokeDasharray={
                          fin.elasticEnabled
                            ? `${(strokeUnit * 2.4).toFixed(2)} ${(strokeUnit * 1.5).toFixed(2)}`
                            : undefined
                        }
                        opacity={motifSegs.length > 0 ? 0.55 : 0.92}
                      />
                      {motifSegs.length > 0 && (
                        <path
                          d={motifSegs
                            .map(
                              s =>
                                `M${s.x1.toFixed(2)},${s.y1.toFixed(2)}L${s.x2.toFixed(2)},${s.y2.toFixed(2)}`
                            )
                            .join('')}
                          fill="none"
                          stroke={edgeColor}
                          strokeWidth={strokeUnit * 1.05}
                          strokeLinecap="round"
                          opacity={0.95}
                        />
                      )}
                      {spec.badge && (
                        <text
                          x={mid.x}
                          y={mid.y - strokeUnit * 2.4}
                          textAnchor="middle"
                          fontSize={Math.max(1.8, strokeUnit * 5.2)}
                          fontFamily="ui-monospace, monospace"
                          fontWeight="700"
                          fill={edgeColor}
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
                selection.kind !== 'feature' &&
                selection.kind !== 'internal-line' &&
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
          {/* Garment Features Overlay: Zippers, Buttons, Snaps, Belt Loops, Darts, Notches, Topstitch */}
          {(doc.features ?? []).map(feat => {
            const piece = doc.pieces.find(p => p.id === feat.pieceId);
            if (!piece) return null;
            const ax = piece.boardX + feat.localX;
            const ay = piece.boardY + feat.localY;
            const bx = piece.boardX + (feat.localX2 ?? feat.localX);
            const by = piece.boardY + (feat.localY2 ?? feat.localY);
            const dx = bx - ax;
            const dy = by - ay;
            const len = Math.max(0.5, Math.hypot(dx, dy));
            const ux = dx / len;
            const uy = dy / len;
            const nx = -uy;
            const ny = ux;
            const isSel = selection.kind === 'feature' && selection.featureId === feat.id;
            const color = feat.colorHex || '#C8A15A';

            return (
              <g
                key={feat.id}
                data-feature-id={feat.id}
                data-feature-kind={feat.kind}
                onClick={ev => {
                  ev.stopPropagation();
                  sim.setPattern2DSelection({ kind: 'feature', featureId: feat.id });
                }}
                className="cursor-pointer"
              >
                {feat.kind === 'zipper' && (() => {
                  const zSpec = ZIPPER_STYLE_CATALOG[feat.zipperStyle ?? 'metal-exposed'];
                  const teethCount = Math.max(5, Math.min(26, Math.round(len / (1.4 / zSpec.toothScale))));
                  const openRatio = Math.max(0, Math.min(1, feat.openRatio ?? 0));
                  const sx = ax + dx * openRatio;
                  const sy = ay + dy * openRatio;
                  const tapeColor = feat.tapeColorHex || '#27292E';
                  return (
                    <g>
                      <line
                        x1={ax}
                        y1={ay}
                        x2={bx}
                        y2={by}
                        stroke={isSel ? '#C2593F' : tapeColor}
                        strokeWidth={strokeUnit * (zSpec.tapeWidthMm * 0.24)}
                        strokeLinecap="round"
                        opacity={0.42}
                      />
                      {zSpec.showExposedTeeth ? (
                        Array.from({ length: teethCount }).map((_, idx) => {
                          const t = idx / Math.max(1, teethCount - 1);
                          const tx = ax + dx * t;
                          const ty = ay + dy * t;
                          const split = t < openRatio ? strokeUnit * 2.3 : strokeUnit * 0.7;
                          return (
                            <line
                              key={idx}
                              x1={tx - nx * (strokeUnit * 1.4 * zSpec.toothScale + split)}
                              y1={ty - ny * (strokeUnit * 1.4 * zSpec.toothScale + split)}
                              x2={tx + nx * (strokeUnit * 1.4 * zSpec.toothScale + split)}
                              y2={ty + ny * (strokeUnit * 1.4 * zSpec.toothScale + split)}
                              stroke={color}
                              strokeWidth={strokeUnit * (1.15 * zSpec.toothScale)}
                            />
                          );
                        })
                      ) : (
                        <line
                          x1={ax}
                          y1={ay}
                          x2={bx}
                          y2={by}
                          stroke={color}
                          strokeWidth={strokeUnit * 0.9}
                          strokeDasharray={`${(strokeUnit * 1.6).toFixed(2)} ${(strokeUnit * 1.2).toFixed(2)}`}
                        />
                      )}
                      {/* Primary Zipper Slider Pull */}
                      <rect
                        x={sx - strokeUnit * 2.6}
                        y={sy - strokeUnit * 2.6}
                        width={strokeUnit * 5.2}
                        height={strokeUnit * 5.2}
                        rx={strokeUnit * 0.9}
                        fill={color}
                        stroke={isSel ? '#C2593F' : '#1F1D1B'}
                        strokeWidth={strokeUnit * 1.1}
                      />
                      {/* Second opposing slider for Two-Way Separating Zippers */}
                      {zSpec.dualSliders && (
                        <rect
                          x={bx - strokeUnit * 2.4}
                          y={by - strokeUnit * 2.4}
                          width={strokeUnit * 4.8}
                          height={strokeUnit * 4.8}
                          rx={strokeUnit * 0.9}
                          fill={color}
                          stroke={isSel ? '#C2593F' : '#1F1D1B'}
                          strokeWidth={strokeUnit * 1.0}
                        />
                      )}
                    </g>
                  );
                })()}

                {feat.kind === 'button-row' && (() => {
                  const count = Math.max(1, Math.min(12, feat.count ?? 5));
                  const rad = Math.max(strokeUnit * 2.6, ((feat.sizeMm ?? 14) / 10) * 0.56);
                  const holes = feat.buttonHoles === 2 ? 2 : 4;
                  const threadStyle = BUTTON_THREAD_STYLE_CATALOG[feat.buttonThreadStyle ?? 'x-cross'];
                  const threadColor = feat.threadColorHex || '#292524';
                  const bars: ReadonlyArray<readonly [number, number, number, number]> =
                    holes === 2 ? [[-0.28, 0, 0.28, 0]] : threadStyle.threadBars;
                  return (
                    <g>
                      {Array.from({ length: count }).map((_, idx) => {
                        const t = count === 1 ? 0.5 : idx / (count - 1);
                        const cx = ax + dx * t;
                        const cy = ay + dy * t;
                        return (
                          <g key={idx}>
                            <line
                              x1={cx - nx * rad * 1.4}
                              y1={cy - ny * rad * 1.4}
                              x2={cx + nx * rad * 1.4}
                              y2={cy + ny * rad * 1.4}
                              stroke="#78716C"
                              strokeWidth={strokeUnit * 0.7}
                            />
                            <circle
                              cx={cx}
                              cy={cy}
                              r={rad}
                              fill={color}
                              stroke={isSel ? '#C2593F' : '#292524'}
                              strokeWidth={strokeUnit * 0.95}
                            />
                            {(holes === 2
                              ? [
                                  [-0.28, 0],
                                  [0.28, 0]
                                ]
                              : [
                                  [-0.28, -0.28],
                                  [0.28, -0.28],
                                  [-0.28, 0.28],
                                  [0.28, 0.28]
                                ]
                            ).map(([hx, hy], hi) => (
                              <circle
                                key={hi}
                                cx={cx + hx * rad}
                                cy={cy + hy * rad}
                                r={rad * 0.13}
                                fill="#1C1917"
                              />
                            ))}
                            {bars.map(([x0, y0, x1, y1], bi) => (
                              <line
                                key={bi}
                                x1={cx + x0 * rad}
                                y1={cy + y0 * rad}
                                x2={cx + x1 * rad}
                                y2={cy + y1 * rad}
                                stroke={threadColor}
                                strokeWidth={Math.max(strokeUnit * 0.72, rad * 0.18)}
                                strokeLinecap="round"
                              />
                            ))}
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}

                {feat.kind === 'snap-rivet' && (
                  <g>
                    <circle
                      cx={ax}
                      cy={ay}
                      r={strokeUnit * 3.0}
                      fill={color}
                      stroke={isSel ? '#C2593F' : '#1F1D1B'}
                      strokeWidth={strokeUnit * 1.0}
                    />
                    <circle
                      cx={ax}
                      cy={ay}
                      r={strokeUnit * 1.3}
                      fill="none"
                      stroke="#1F1D1B"
                      strokeWidth={strokeUnit * 0.7}
                    />
                  </g>
                )}

                {feat.kind === 'belt-loop' && (
                  <g>
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke={color}
                      strokeWidth={strokeUnit * 3.8}
                      strokeLinecap="butt"
                    />
                    <line
                      x1={ax - nx * strokeUnit * 2.4}
                      y1={ay - ny * strokeUnit * 2.4}
                      x2={ax + nx * strokeUnit * 2.4}
                      y2={ay + ny * strokeUnit * 2.4}
                      stroke={isSel ? '#C2593F' : '#1F1D1B'}
                      strokeWidth={strokeUnit * 1.1}
                    />
                    <line
                      x1={bx - nx * strokeUnit * 2.4}
                      y1={by - ny * strokeUnit * 2.4}
                      x2={bx + nx * strokeUnit * 2.4}
                      y2={by + ny * strokeUnit * 2.4}
                      stroke={isSel ? '#C2593F' : '#1F1D1B'}
                      strokeWidth={strokeUnit * 1.1}
                    />
                  </g>
                )}

                {feat.kind === 'drawstring' && (
                  <g>
                    <circle
                      cx={ax}
                      cy={ay}
                      r={strokeUnit * 2.6}
                      fill="none"
                      stroke={isSel ? '#C2593F' : '#94A3B8'}
                      strokeWidth={strokeUnit * 1.2}
                    />
                    <circle
                      cx={bx}
                      cy={by}
                      r={strokeUnit * 2.6}
                      fill="none"
                      stroke={isSel ? '#C2593F' : '#94A3B8'}
                      strokeWidth={strokeUnit * 1.2}
                    />
                    <line
                      x1={ax}
                      y1={ay}
                      x2={ax - strokeUnit * 1.5}
                      y2={ay + strokeUnit * 14}
                      stroke={color}
                      strokeWidth={strokeUnit * 1.6}
                      strokeLinecap="round"
                    />
                    <line
                      x1={bx}
                      y1={by}
                      x2={bx + strokeUnit * 1.5}
                      y2={by + strokeUnit * 14}
                      stroke={color}
                      strokeWidth={strokeUnit * 1.6}
                      strokeLinecap="round"
                    />
                  </g>
                )}

                {feat.kind === 'dart' && (() => {
                  const mx = (ax + bx) * 0.5;
                  const my = (ay + by) * 0.5;
                  const w = Math.max(1.2, (feat.sizeMm ?? 18) / 10);
                  return (
                    <polygon
                      points={`${ax.toFixed(2)},${ay.toFixed(2)} ${(mx + nx * w * 0.5).toFixed(2)},${(my + ny * w * 0.5).toFixed(2)} ${bx.toFixed(2)},${by.toFixed(2)} ${(mx - nx * w * 0.5).toFixed(2)},${(my - ny * w * 0.5).toFixed(2)}`}
                      fill="rgba(225,29,72,0.14)"
                      stroke={isSel ? '#C2593F' : '#E11D48'}
                      strokeWidth={strokeUnit * 1.4}
                    />
                  );
                })()}

                {feat.kind === 'notch' && (
                  <g>
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke={isSel ? '#C2593F' : '#0284C7'}
                      strokeWidth={strokeUnit * 2.1}
                    />
                    <line
                      x1={bx - nx * strokeUnit * 2.4}
                      y1={by - ny * strokeUnit * 2.4}
                      x2={bx + nx * strokeUnit * 2.4}
                      y2={by + ny * strokeUnit * 2.4}
                      stroke={isSel ? '#C2593F' : '#0284C7'}
                      strokeWidth={strokeUnit * 1.8}
                    />
                  </g>
                )}

                {feat.kind === 'topstitch' && (() => {
                  const motifSegs = generate2DStitchMotifSegments(
                    feat.stitchStyle ?? 'double-needle',
                    ax,
                    ay,
                    bx,
                    by,
                    Math.max(0.55, strokeUnit * 4.2),
                    Math.max(0.45, strokeUnit * 3.0)
                  );
                  return (
                    <path
                      d={motifSegs
                        .map(
                          s =>
                            `M${s.x1.toFixed(2)},${s.y1.toFixed(2)}L${s.x2.toFixed(2)},${s.y2.toFixed(2)}`
                        )
                        .join('')}
                      fill="none"
                      stroke={isSel ? '#0284C7' : color}
                      strokeWidth={strokeUnit * 1.2}
                      strokeLinecap="round"
                    />
                  );
                })()}
              </g>
            );
          })}

          {/* Saved & Active 2D Tape Measurements (Distance, ΔX, ΔY, Angle) */}
          {[
            ...measurements,
            ...(dragOp?.kind === 'measure-tape'
              ? [{ id: 'live-measure', a: dragOp.startBoard, b: dragOp.currentBoard }]
              : [])
          ].map(m => {
            const dx = m.b.x - m.a.x;
            const dy = m.b.y - m.a.y;
            const dist = Math.hypot(dx, dy);
            const angDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
            const mx = (m.a.x + m.b.x) * 0.5;
            const my = (m.a.y + m.b.y) * 0.5;
            return (
              <g key={m.id} pointerEvents="none">
                <line
                  x1={m.a.x}
                  y1={m.a.y}
                  x2={m.b.x}
                  y2={m.b.y}
                  stroke="#D97706"
                  strokeWidth={strokeUnit * 1.8}
                  strokeDasharray={`${(strokeUnit * 3).toFixed(2)} ${(strokeUnit * 1.8).toFixed(2)}`}
                />
                <circle cx={m.a.x} cy={m.a.y} r={strokeUnit * 2.6} fill="#D97706" stroke="#FFFFFF" strokeWidth={strokeUnit * 0.9} />
                <circle cx={m.b.x} cy={m.b.y} r={strokeUnit * 2.6} fill="#D97706" stroke="#FFFFFF" strokeWidth={strokeUnit * 0.9} />
                <text
                  x={mx}
                  y={my - strokeUnit * 4.5}
                  textAnchor="middle"
                  fontSize={Math.max(2.3, strokeUnit * 6.8)}
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                  fill="#92400E"
                >
                  {formatDist(dist)} ({Math.abs(dx).toFixed(1)}×{Math.abs(dy).toFixed(1)} · {angDeg.toFixed(0)}°)
                </text>
              </g>
            );
          })}
          {/* Internal Fold & Stitch Lines Overlay (Synced to 3D Crease Physics & Topstitch Lines) */}
          {(doc.internalLines ?? []).map(line => {
            const piece = doc.pieces.find(p => p.id === line.pieceId);
            if (!piece) return null;
            const ax = piece.boardX + line.x1;
            const ay = piece.boardY + line.y1;
            const bx = piece.boardX + line.x2;
            const by = piece.boardY + line.y2;
            const isSel = selection.kind === 'internal-line' && selection.lineId === line.id;
            const dx = bx - ax;
            const dy = by - ay;
            const len = Math.max(0.5, Math.hypot(dx, dy));
            const nx = -dy / len;
            const ny = dx / len;
            const color = line.colorHex || (line.kind === 'fold' ? '#F59E0B' : '#C2593F');
            const motifSegs =
              line.kind === 'stitch'
                ? generate2DStitchMotifSegments(
                    line.stitchStyle ?? 'single',
                    ax,
                    ay,
                    bx,
                    by,
                    Math.max(0.55, strokeUnit * 4.2),
                    Math.max(0.45, strokeUnit * 3.1)
                  )
                : null;
            return (
              <g
                key={line.id}
                data-internal-line-id={line.id}
                data-internal-line-kind={line.kind}
                onClick={ev => {
                  ev.stopPropagation();
                  sim.setPattern2DSelection({ kind: 'internal-line', lineId: line.id });
                }}
                className="cursor-pointer"
              >
                {line.kind === 'fold' ? (
                  <line
                    x1={ax}
                    y1={ay}
                    x2={bx}
                    y2={by}
                    stroke={isSel ? '#0284C7' : color}
                    strokeWidth={strokeUnit * (isSel ? 2.6 : 1.7)}
                    strokeDasharray={`${(strokeUnit * 3.8).toFixed(2)} ${(strokeUnit * 2.2).toFixed(2)}`}
                  />
                ) : (
                  <>
                    {/* Hit-area invisible guide for easy clicking */}
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke="transparent"
                      strokeWidth={strokeUnit * 5.0}
                    />
                    <path
                      d={(motifSegs ?? [])
                        .map(
                          s =>
                            `M${s.x1.toFixed(2)},${s.y1.toFixed(2)}L${s.x2.toFixed(2)},${s.y2.toFixed(2)}`
                        )
                        .join('')}
                      fill="none"
                      stroke={isSel ? '#0284C7' : color}
                      strokeWidth={strokeUnit * (isSel ? 1.9 : 1.25)}
                      strokeLinecap="round"
                    />
                  </>
                )}
                {line.kind === 'fold' && (
                  <text
                    x={(ax + bx) * 0.5}
                    y={(ay + by) * 0.5 - strokeUnit * 3.2}
                    textAnchor="middle"
                    fontSize={Math.max(2.1, strokeUnit * 5.8)}
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    fill="#B45309"
                    pointerEvents="none"
                  >
                    Fold {line.foldAngleDeg ?? 90}°
                  </text>
                )}
              </g>
            );
          })}

          {/* In-Progress Internal Fold / Stitch Line Draft */}
          {internalLineDraft && (() => {
            const p = doc.pieces.find(pc => pc.id === internalLineDraft.pieceId);
            if (!p) return null;
            return (
              <line
                x1={p.boardX + internalLineDraft.x1}
                y1={p.boardY + internalLineDraft.y1}
                x2={cursorBoard.x}
                y2={cursorBoard.y}
                stroke={tool === 'internal-fold' ? '#F59E0B' : sim.activeStitchColorHex}
                strokeWidth={strokeUnit * 2}
                strokeDasharray={`${(strokeUnit * 3).toFixed(2)} ${(strokeUnit * 2).toFixed(2)}`}
                pointerEvents="none"
              />
            );
          })()}

          {/* Interactive 2D Transform Bounding Box & Scale / Rotate Handles */}
          {(tool === 'transform-move' ||
            tool === 'transform-scale' ||
            tool === 'transform-rotate') &&
            selectedPiece && (() => {
              const b = getPieceLocalBoundsCm(selectedPiece);
              const bx0 = selectedPiece.boardX + b.minX;
              const by0 = selectedPiece.boardY + b.minY;
              const bx1 = selectedPiece.boardX + b.maxX;
              const by1 = selectedPiece.boardY + b.maxY;
              const cx = (bx0 + bx1) * 0.5;
              const rotY = by0 - Math.max(4, b.height * 0.14);
              const hs = strokeUnit * 3.2;
              return (
                <g pointerEvents="none" data-testid="sim3d-2d-transform-gizmo">
                  <rect
                    x={bx0}
                    y={by0}
                    width={b.width}
                    height={b.height}
                    fill="none"
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 1.3}
                    strokeDasharray={`${(strokeUnit * 3).toFixed(2)} ${(strokeUnit * 2).toFixed(2)}`}
                  />
                  {/* Rotation Stem & Top Knob */}
                  <line
                    x1={cx}
                    y1={by0}
                    x2={cx}
                    y2={rotY}
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 1.2}
                  />
                  <circle
                    cx={cx}
                    cy={rotY}
                    r={hs * 1.15}
                    fill={tool === 'transform-rotate' ? '#C2593F' : '#FFFFFF'}
                    stroke="#0284C7"
                    strokeWidth={strokeUnit * 1.1}
                  />
                  {/* 4 Corner Scale Handles */}
                  {[
                    [bx0, by0],
                    [bx1, by0],
                    [bx1, by1],
                    [bx0, by1]
                  ].map(([hx, hy], i) => (
                    <rect
                      key={`th-${i}`}
                      x={hx - hs}
                      y={hy - hs}
                      width={hs * 2}
                      height={hs * 2}
                      fill={tool === 'transform-scale' ? '#C2593F' : '#FFFFFF'}
                      stroke="#0284C7"
                      strokeWidth={strokeUnit * 1.1}
                    />
                  ))}
                </g>
              );
            })()}
        </svg>

        {/* Bottom-Left Metric Board Coordinate Readout */}
        <div
          className={`pointer-events-none absolute bottom-2 ${showRulers ? 'left-7' : 'left-2'} px-1.5 py-0.5 rounded-xs bg-white/95 border border-neutral-300 text-[9.5px] font-mono text-neutral-600 tabular-nums`}
        >
          X {formatDist(cursorBoard.x)} · Y {formatDist(cursorBoard.y)} · Grid {gridLines.step}cm
          {snapStepCm > 0 ? ` · Snap ${snapStepCm}cm` : ''}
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

              <label className="inline-flex items-center gap-1 text-[10px] text-neutral-600">
                <span>Grain</span>
                <select
                  data-testid="sim3d-2d-grain-select"
                  aria-label="Piece grainline orientation"
                  value={Math.round(selectedPiece.grainAngleDeg ?? 0)}
                  onChange={e => {
                    const grainAngleDeg = Number(e.target.value);
                    sim.updatePattern2DDocument(
                      prev => updatePattern2DPieceMeta(prev, selectedPiece.id, { grainAngleDeg }),
                      { immediateSync: true }
                    );
                  }}
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] font-mono text-neutral-900"
                >
                  <option value={0}>0° Warp</option>
                  <option value={45}>45° Bias</option>
                  <option value={-45}>-45° Bias</option>
                  <option value={90}>90° Weft</option>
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

            {/* Per-Piece Multi-Fabric Physics, Print, Patchwork Split & Craft Parts */}
            <div className="w-full flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-neutral-200">
              <label className="inline-flex items-center gap-1 text-[10px] text-neutral-600">
                <span className="font-mono uppercase text-[9.5px]">Fabric</span>
                <select
                  data-testid="sim3d-2d-piece-fabric"
                  value={selectedPiece.fabricId ?? ''}
                  onChange={e =>
                    sim.setPieceMaterialOverride(selectedPiece.id, {
                      fabricId: e.target.value || undefined
                    })
                  }
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900 max-w-[130px]"
                >
                  <option value="">Garment Default</option>
                  {EXTENDED_SIMULATION_FABRICS.map(f => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1 text-[10px] text-neutral-600">
                <span className="font-mono uppercase text-[9.5px]">Print</span>
                <select
                  data-testid="sim3d-2d-piece-print"
                  value={selectedPiece.printFinish ?? 'solid'}
                  onChange={e =>
                    sim.setPieceMaterialOverride(selectedPiece.id, {
                      printFinish: e.target.value as TextilePrintFinishId
                    })
                  }
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900"
                >
                  {PIECE_PRINT_OPTIONS.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <input
                type="color"
                aria-label="Piece fabric swatch color"
                data-testid="sim3d-2d-piece-color"
                value={selectedPiece.colorHex ?? '#C2593F'}
                onChange={e =>
                  sim.setPieceMaterialOverride(selectedPiece.id, { colorHex: e.target.value })
                }
                className="h-6 w-7 rounded-xs border border-neutral-300 cursor-pointer"
              />

              <button
                type="button"
                data-testid="sim3d-2d-patchwork-2x2"
                onClick={() => sim.splitPieceToPatchwork(selectedPiece.id, 2, 2)}
                className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium cursor-pointer"
              >
                Patchwork 2×2
              </button>
              <button
                type="button"
                data-testid="sim3d-2d-patchwork-3x2"
                onClick={() => sim.splitPieceToPatchwork(selectedPiece.id, 3, 2)}
                className="h-6 px-2 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium cursor-pointer"
              >
                3×2
              </button>

              <span className="text-[9.5px] font-mono text-neutral-400 ml-1">+ Part:</span>
              {GARMENT_CRAFT_PART_LIST.map(part => (
                <button
                  key={part.id}
                  type="button"
                  data-testid={`sim3d-2d-add-part-${part.id}`}
                  title={part.description}
                  onClick={() =>
                    sim.addCraftPart(part.id, { hostPieceId: selectedPiece.id })
                  }
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 text-[9.5px] font-medium cursor-pointer"
                >
                  +{part.shortLabel}
                </button>
              ))}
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
            { id: 'serged-overlock', short: 'Serged' },
            { id: 'serged-folded-facing', short: 'Serged Facing' },
            { id: 'hong-kong-bound', short: 'Hong Kong' },
            { id: 'french-enclosed', short: 'French' },
            { id: 'zigzag-overcast', short: 'Zigzag' },
            { id: 'blanket-edge', short: 'Blanket' },
            { id: 'folded-hem', short: 'Fold Hem' },
            { id: 'rolled-hem', short: 'Rolled' },
            { id: 'bias-binding', short: 'Binding' },
            { id: 'piping', short: 'Piping' },
            { id: 'neck-band', short: 'Neck' },
            { id: 'wrist-cuff', short: 'Wrist' },
            { id: 'waist-hip-elastic', short: 'Waist/Hip' },
            { id: 'ankle-foot-cuff', short: 'Ankle' }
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
                <select
                  aria-label="Edge finish stitch style"
                  data-testid="sim3d-2d-edge-stitch-style"
                  value={activeFinish.stitchStyle ?? ''}
                  onChange={e =>
                    patchFinish({
                      stitchStyle: (e.target.value || undefined) as CoutureStitchStyleId | undefined
                    })
                  }
                  className="h-5.5 px-1 rounded-xs border border-neutral-300 bg-white text-[9.5px] text-neutral-800 ml-1"
                >
                  <option value="">Default Stitch</option>
                  {COUTURE_STITCH_STYLE_LIST.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.shortLabel}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  aria-label="Edge finish thread color"
                  value={activeFinish.threadColorHex ?? EDGE_FINISH_PRESETS[activeFinish.preset]?.colorHex ?? '#C2593F'}
                  onChange={e => patchFinish({ threadColorHex: e.target.value })}
                  className="h-5.5 w-6 rounded-xs border border-neutral-300 cursor-pointer"
                />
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

                  <select
                    aria-label="Seam stitch style"
                    data-testid="sim3d-2d-seam-stitch-style"
                    value={selectedSewing.stitchStyle ?? ''}
                    onChange={e => {
                      const stitchStyle = (e.target.value || undefined) as CoutureStitchStyleId | undefined;
                      sim.updatePattern2DDocument(
                        prev => updatePattern2DSewingLine(prev, selectedSewing.id, { stitchStyle }),
                        { immediateSync: true }
                      );
                    }}
                    className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900"
                  >
                    <option value="">Auto Stitch</option>
                    {COUTURE_STITCH_STYLE_LIST.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.shortLabel}
                      </option>
                    ))}
                  </select>

                  <input
                    type="color"
                    aria-label="Seam thread color"
                    value={selectedSewing.threadColorHex || '#D4A039'}
                    onChange={e =>
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DSewingLine(prev, selectedSewing.id, {
                            threadColorHex: e.target.value
                          }),
                        { immediateSync: true }
                      )
                    }
                    className="h-6 w-6 rounded-xs border border-neutral-300 cursor-pointer"
                  />

                  <label className="inline-flex items-center gap-1 text-[9.5px] font-mono text-neutral-600">
                    <span>Len</span>
                    <input
                      type="range"
                      min={2}
                      max={10}
                      step={0.5}
                      value={selectedSewing.stitchLengthMm ?? 3.5}
                      onChange={e =>
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DSewingLine(prev, selectedSewing.id, {
                              stitchLengthMm: Number(e.target.value)
                            }),
                          { immediateSync: true }
                        )
                      }
                      className="w-12 h-1 accent-[#C2593F] cursor-pointer"
                    />
                    <span className="tabular-nums">{(selectedSewing.stitchLengthMm ?? 3.5).toFixed(1)}mm</span>
                  </label>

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

        {selection.kind === 'feature' && selectedFeature && (() => {
          const spec = GARMENT_FEATURE_SPECS[selectedFeature.kind];
          const hostPiece = doc.pieces.find(p => p.id === selectedFeature.pieceId);
          return (
            <div data-testid="sim3d-2d-feature-inspector" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded-xs bg-amber-600 text-white font-mono text-[9.5px] font-semibold">
                    {spec.shortLabel} · {hostPiece?.code ?? 'PC'}
                  </span>
                  <span className="font-semibold text-neutral-900">{selectedFeature.label}</span>
                  {selectedFeature.sewingId && (
                    <span className="text-[9.5px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-xs">
                      3D Seam Linked
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Hardware finish"
                    data-testid="sim3d-2d-feature-finish"
                    value={selectedFeature.finish ?? 'brass'}
                    onChange={e => {
                      const finish = e.target.value as Pattern2DHardwareFinish;
                      const opt = HARDWARE_FINISH_OPTIONS.find(o => o.id === finish);
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                            finish,
                            colorHex: opt?.hex ?? selectedFeature.colorHex
                          }),
                        { immediateSync: true }
                      );
                    }}
                    className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px] text-neutral-900"
                  >
                    {HARDWARE_FINISH_OPTIONS.map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="color"
                    aria-label="Feature color"
                    value={selectedFeature.colorHex || '#C8A15A'}
                    onChange={e =>
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                            colorHex: e.target.value
                          }),
                        { immediateSync: true }
                      )
                    }
                    className="h-6 w-7 rounded-xs border border-neutral-300 cursor-pointer"
                  />

                  <button
                    type="button"
                    data-testid="sim3d-2d-feature-delete"
                    onClick={() => {
                      sim.updatePattern2DDocument(
                        prev => deletePattern2DGarmentFeature(prev, selectedFeature.id),
                        { immediateSync: true }
                      );
                      sim.setPattern2DSelection({ kind: 'none' });
                    }}
                    title="Delete Garment Feature"
                    className="h-6 px-1.5 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 pt-1 border-t border-neutral-200">
                {selectedFeature.kind === 'zipper' && (
                  <>
                    <div className="col-span-3 flex flex-wrap items-center gap-1">
                      <span className="text-[9.5px] font-mono text-neutral-500 mr-1">Zipper Style:</span>
                      {ZIPPER_STYLE_LIST.map(z => {
                        const active = (selectedFeature.zipperStyle ?? 'metal-exposed') === z.id;
                        return (
                          <button
                            key={z.id}
                            type="button"
                            data-testid={`sim3d-2d-zipper-style-${z.id}`}
                            aria-pressed={active}
                            onClick={() =>
                              sim.updatePattern2DDocument(
                                prev =>
                                  updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                    zipperStyle: z.id as ZipperStyleId
                                  }),
                                { immediateSync: true }
                              )
                            }
                            className={`h-5.5 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer ${
                              active
                                ? 'bg-[#C2593F] text-white border-[#C2593F]'
                                : 'bg-neutral-50 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                            }`}
                          >
                            {z.shortLabel}
                          </button>
                        );
                      })}
                      <label className="inline-flex items-center gap-1 ml-2 text-[9.5px] font-mono text-neutral-600">
                        <span>Tape</span>
                        <input
                          type="color"
                          aria-label="Zipper tape color"
                          value={selectedFeature.tapeColorHex || '#1E2025'}
                          onChange={e =>
                            sim.updatePattern2DDocument(
                              prev =>
                                updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                  tapeColorHex: e.target.value
                                }),
                              { immediateSync: true }
                            )
                          }
                          className="h-5.5 w-6 rounded-xs border border-neutral-300 cursor-pointer"
                        />
                      </label>
                    </div>
                    <label className="flex flex-col gap-0.5 col-span-2">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className="text-neutral-700 font-semibold">
                          Zipper Open / Unzip (Live 3D)
                        </span>
                        <span className="tabular-nums font-bold text-[#C2593F]">
                          {Math.round((selectedFeature.openRatio ?? 0) * 100)}% Open
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-2d-zipper-open-slider"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedFeature.openRatio ?? 0}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                openRatio: Number(e.target.value)
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
                      />
                    </label>
                  </>
                )}

                {selectedFeature.kind === 'button-row' && (
                  <div className="col-span-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[9.5px] font-mono text-neutral-500">Thread Style:</span>
                    {BUTTON_THREAD_STYLE_LIST.map(bt => {
                      const active = (selectedFeature.buttonThreadStyle ?? 'x-cross') === bt.id;
                      return (
                        <button
                          key={bt.id}
                          type="button"
                          data-testid={`sim3d-2d-btn-thread-${bt.id}`}
                          aria-pressed={active}
                          onClick={() =>
                            sim.updatePattern2DDocument(
                              prev =>
                                updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                  buttonThreadStyle: bt.id as ButtonThreadStyleId
                                }),
                              { immediateSync: true }
                            )
                          }
                          className={`h-5.5 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer ${
                            active
                              ? 'bg-[#C2593F] text-white border-[#C2593F]'
                              : 'bg-neutral-50 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                          }`}
                        >
                          {bt.shortLabel}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      data-testid="sim3d-2d-btn-holes-toggle"
                      onClick={() =>
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                              buttonHoles: selectedFeature.buttonHoles === 2 ? 4 : 2
                            }),
                          { immediateSync: true }
                        )
                      }
                      className="h-5.5 px-2 rounded-xs border border-neutral-300 bg-white text-[9.5px] font-mono cursor-pointer"
                    >
                      {selectedFeature.buttonHoles === 2 ? '2-Hole' : '4-Hole'}
                    </button>
                    <label className="inline-flex items-center gap-1 text-[9.5px] font-mono text-neutral-600">
                      <span>Shank</span>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={0.5}
                        value={selectedFeature.shankMm ?? 2.0}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                shankMm: Number(e.target.value)
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="w-12 h-1 accent-[#C2593F] cursor-pointer"
                      />
                      <span className="tabular-nums">{(selectedFeature.shankMm ?? 2.0).toFixed(1)}mm</span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[9.5px] font-mono text-neutral-700 font-semibold">
                      <span>Unbutton</span>
                      <input
                        type="range"
                        data-testid="sim3d-2d-button-open-slider"
                        min={0}
                        max={1}
                        step={(selectedFeature.count ?? 5) <= 1 ? 0.5 : 1 / Math.max(1, selectedFeature.count ?? 5)}
                        value={selectedFeature.openRatio ?? 0}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                openRatio: Number(e.target.value)
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="w-16 h-1 accent-[#C2593F] cursor-pointer"
                      />
                      <span className="tabular-nums text-[#C2593F]">
                        {Math.round((selectedFeature.openRatio ?? 0) * 100)}%
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[9.5px] font-mono text-neutral-600">
                      <span>Thread</span>
                      <input
                        type="color"
                        aria-label="Button thread color"
                        value={selectedFeature.threadColorHex || '#D8D2C5'}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                threadColorHex: e.target.value
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="h-5.5 w-6 rounded-xs border border-neutral-300 cursor-pointer"
                      />
                    </label>
                  </div>
                )}

                {selectedFeature.kind === 'drawstring' && (
                  <>
                    <div className="col-span-3 flex flex-wrap items-center gap-1">
                      <span className="text-[9.5px] font-mono text-neutral-500 mr-1">Cordon Style:</span>
                      {CORDON_STYLE_LIST.map(cs => {
                        const active = (selectedFeature.cordonStyle ?? 'round-braided') === cs.id;
                        return (
                          <button
                            key={cs.id}
                            type="button"
                            data-testid={`sim3d-2d-cordon-style-${cs.id}`}
                            aria-pressed={active}
                            onClick={() =>
                              sim.updatePattern2DDocument(
                                prev =>
                                  updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                    cordonStyle: cs.id as CordonStyleId,
                                    colorHex: cs.defaultColorHex,
                                    cordonThicknessMm: cs.radiusMm * 2
                                  }),
                                { immediateSync: true }
                              )
                            }
                            className={`h-5.5 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer ${
                              active
                                ? 'bg-[#C2593F] text-white border-[#C2593F]'
                                : 'bg-neutral-50 border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                            }`}
                          >
                            {cs.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className="text-neutral-600">Cinch Grip</span>
                        <span className="tabular-nums font-semibold">
                          {selectedFeature.cinchRatioPct ?? 100}%
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-2d-cordon-cinch"
                        min={70}
                        max={105}
                        step={1}
                        value={selectedFeature.cinchRatioPct ?? 100}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                cinchRatioPct: Number(e.target.value)
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className="text-neutral-600">Cord Ø</span>
                        <span className="tabular-nums font-semibold">
                          {(selectedFeature.cordonThicknessMm ?? 6.4).toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min={3}
                        max={12}
                        step={0.5}
                        value={selectedFeature.cordonThicknessMm ?? 6.4}
                        onChange={e =>
                          sim.updatePattern2DDocument(
                            prev =>
                              updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                                cordonThicknessMm: Number(e.target.value)
                              }),
                            { immediateSync: true }
                          )
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>
                  </>
                )}

                {selectedFeature.kind === 'topstitch' && (
                  <label className="flex flex-col gap-0.5 col-span-2">
                    <span className="text-[9.5px] font-mono text-neutral-600">Stitch Style</span>
                    <select
                      aria-label="Topstitch style"
                      value={selectedFeature.stitchStyle ?? 'double-needle'}
                      onChange={e =>
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                              stitchStyle: e.target.value as CoutureStitchStyleId
                            }),
                          { immediateSync: true }
                        )
                      }
                      className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px]"
                    >
                      {COUTURE_STITCH_STYLE_LIST.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {(selectedFeature.kind === 'button-row' ||
                  selectedFeature.kind === 'snap-rivet' ||
                  selectedFeature.kind === 'belt-loop') && (
                  <label className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-neutral-600">Count</span>
                      <span className="tabular-nums font-semibold">
                        {selectedFeature.count ?? 1}
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-2d-feature-count"
                      min={1}
                      max={12}
                      step={1}
                      value={selectedFeature.count ?? 1}
                      onChange={e =>
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                              count: Number(e.target.value)
                            }),
                          { immediateSync: true }
                        )
                      }
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono">
                    <span className="text-neutral-600">
                      {selectedFeature.kind === 'drawstring' ? 'Cord Length' : 'Size'}
                    </span>
                    <span className="tabular-nums font-semibold">
                      {selectedFeature.sizeMm ?? (selectedFeature.kind === 'drawstring' ? 160 : 14)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-2d-feature-size"
                    min={selectedFeature.kind === 'drawstring' ? 80 : 6}
                    max={selectedFeature.kind === 'drawstring' ? 280 : 32}
                    step={selectedFeature.kind === 'drawstring' ? 5 : 1}
                    value={
                      selectedFeature.sizeMm ?? (selectedFeature.kind === 'drawstring' ? 160 : 14)
                    }
                    onChange={e =>
                      sim.updatePattern2DDocument(
                        prev =>
                          updatePattern2DGarmentFeature(prev, selectedFeature.id, {
                            sizeMm: Number(e.target.value)
                          }),
                        { immediateSync: true }
                      )
                    }
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          );
        })()}

        {selection.kind === 'internal-line' && selectedInternalLine && (() => {
          const host = doc.pieces.find(p => p.id === selectedInternalLine.pieceId);
          return (
            <div data-testid="sim3d-2d-internal-line-inspector" className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded-xs bg-amber-600 text-white font-mono text-[9.5px] font-semibold uppercase">
                  {selectedInternalLine.kind} · {host?.code ?? 'PC'}
                </span>
                {selectedInternalLine.kind === 'fold' ? (
                  <>
                    <label className="inline-flex items-center gap-1 font-mono text-[10px]">
                      <span>Angle</span>
                      <input
                        type="range"
                        min={0}
                        max={180}
                        step={5}
                        value={selectedInternalLine.foldAngleDeg ?? 90}
                        onChange={e =>
                          sim.updateInternalLine(selectedInternalLine.id, {
                            foldAngleDeg: Number(e.target.value)
                          })
                        }
                        className="w-16 h-1 accent-amber-600 cursor-pointer"
                      />
                      <span>{selectedInternalLine.foldAngleDeg ?? 90}°</span>
                    </label>
                    <label className="inline-flex items-center gap-1 font-mono text-[10px]">
                      <span>Stiff</span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={selectedInternalLine.foldStrength ?? 78}
                        onChange={e =>
                          sim.updateInternalLine(selectedInternalLine.id, {
                            foldStrength: Number(e.target.value)
                          })
                        }
                        className="w-14 h-1 accent-amber-600 cursor-pointer"
                      />
                      <span>{Math.round(selectedInternalLine.foldStrength ?? 78)}%</span>
                    </label>
                  </>
                ) : (
                  <>
                    <select
                      aria-label="Internal stitch style"
                      value={selectedInternalLine.stitchStyle ?? 'single'}
                      onChange={e =>
                        sim.updateInternalLine(selectedInternalLine.id, {
                          stitchStyle: e.target.value as Pattern2DStitchStyle
                        })
                      }
                      className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-neutral-50 text-[10px]"
                    >
                      {STITCH_STYLES_2D.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="color"
                      aria-label="Internal stitch color"
                      value={selectedInternalLine.colorHex ?? '#C2593F'}
                      onChange={e =>
                        sim.updateInternalLine(selectedInternalLine.id, { colorHex: e.target.value })
                      }
                      className="h-6 w-7 rounded-xs border border-neutral-300 cursor-pointer"
                    />
                  </>
                )}
              </div>

              <button
                type="button"
                data-testid="sim3d-2d-internal-line-delete"
                onClick={() => {
                  sim.deleteInternalLine(selectedInternalLine.id);
                  sim.setPattern2DSelection({ kind: 'none' });
                }}
                className="h-6 px-2 rounded-xs border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete Line</span>
              </button>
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
                Face(A) · Edge(E) · Tape(T) · Trims(H) · Sew(N/M/B)
              </span>
            </div>
          );
        })()}
      </div>

      {/* Multi-Format 2D Pattern Importer Modal (SVG, DXF/ASTM-AAMA, OBJ, JSON) */}
      <PatternImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportDocument={(importedDoc, summary) => {
          sim.updatePattern2DDocument(() => importedDoc, { immediateSync: true });
          sim.setPattern2DSelection({ kind: 'none' });
          setViewBox(computeDocumentBounds(importedDoc));
          flashNotice(summary);
        }}
      />
    </div>
  );
});

Clo2DPatternEditor.displayName = 'Clo2DPatternEditor';
