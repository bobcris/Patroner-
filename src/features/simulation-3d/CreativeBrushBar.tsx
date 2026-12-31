/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import {
  FlipHorizontal2,
  Paintbrush,
  Sparkles,
  SprayCan,
  Eraser,
  Trash2,
  Scissors,
  Shrink,
  RotateCcw,
  Wind,
  Tornado,
  Droplets,
  CircleDot,
  Waves,
  Upload
} from 'lucide-react';
import { EXTENDED_SIMULATION_FABRICS } from '../../engine/fabric/simulation-fabric-library';
import type {
  CutoutShapeId,
  PaintBrushMode,
  SeamDrawStyle,
  SimulationStudioTool,
  StampMotifId,
  TextilePrintFinishId
} from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import {
  DEFAULT_TRANSFORM_3D,
  PATTERN_2D_FORM_LIST,
  type BooleanOperationKind
} from './runtime/pattern-2d-booleans';
import {
  BUTTON_THREAD_STYLE_LIST,
  CORDON_STYLE_LIST,
  COUTURE_STITCH_STYLE_LIST,
  GARMENT_CRAFT_PART_LIST,
  ZIPPER_STYLE_LIST,
  type ButtonThreadStyleId,
  type CordonStyleId,
  type ZipperStyleId
} from './runtime/couture-craft-specs';
import {
  EDGE_FINISH_PRESETS,
  applyPattern2DEdgeFinishPreset,
  getPieceLocalBoundsCm,
  type Pattern2DEdgeFinishPreset,
  type Pattern2DStitchStyle
} from './runtime/pattern-2d-cad-engine';

const PAINT_SWATCHES: readonly string[] = [
  '#C2593F',
  '#111111',
  '#F5F1E8',
  '#D4AF37',
  '#1D4ED8',
  '#059669',
  '#BE185D',
  '#7C3AED'
];

const CHALK_SWATCHES: readonly string[] = ['#38BDF8', '#FACC15', '#F43F5E', '#FFFFFF'];

const CUTOUT_SHAPES: ReadonlyArray<{ readonly id: CutoutShapeId; readonly label: string }> = [
  { id: 'oval', label: 'Oval' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'keyhole', label: 'Keyhole' },
  { id: 'slash', label: 'Slash' }
];

const SEAM_STYLES: ReadonlyArray<{ readonly id: SeamDrawStyle; readonly label: string }> = [
  { id: 'topstitch', label: 'Topstitch' },
  { id: 'gold-piping', label: 'Piping' },
  { id: 'double-seam', label: 'Double' },
  { id: 'embroidery', label: 'Embroider' }
];

const STAMP_MOTIFS: ReadonlyArray<{
  readonly id: Exclude<StampMotifId, 'custom-image'>;
  readonly label: string;
}> = [
  { id: 'atelier-crest', label: 'Crest' },
  { id: 'botanical-rose', label: 'Rose' },
  { id: 'art-deco-fan', label: 'Deco' },
  { id: 'starburst', label: 'Star' },
  { id: 'baroque-scroll', label: 'Scroll' }
];

const PAINT_MODES: ReadonlyArray<{
  readonly id: PaintBrushMode;
  readonly label: string;
  readonly Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'ink', label: 'Ink', Icon: Paintbrush },
  { id: 'gold-foil', label: 'Foil', Icon: Sparkles },
  { id: 'splatter', label: 'Spray', Icon: SprayCan },
  { id: 'eraser', label: 'Erase', Icon: Eraser }
];

const CREATIVE_BRUSH_TOOLS = new Set<SimulationStudioTool>([
  'move-3d',
  'scale-3d',
  'rotate-3d',
  'create-form-3d',
  'boolean-3d',
  'sew-3d',
  'fold-line-3d',
  'stitch-line-3d',
  'fabric-part-3d',
  'zipper-3d',
  'button-3d',
  'cordon-3d',
  'edge-finish-3d',
  'grab',
  'push-cloth',
  'smooth-unfold',
  'pinch-fold',
  'cut',
  'cutout',
  'paint',
  'seam-draw',
  'stamp',
  'chalk',
  'ruffle',
  'puff',
  'wet',
  'cinch',
  'blower',
  'dart',
  'hem',
  'smock',
  'elastic',
  'fold',
  'steam'
]);

const STITCH_LINE_STYLES: ReadonlyArray<{ readonly id: Pattern2DStitchStyle; readonly label: string }> =
  COUTURE_STITCH_STYLE_LIST.map(s => ({ id: s.id, label: s.shortLabel }));

const EDGE_FINISH_3D_PRESETS: ReadonlyArray<{
  readonly id: Pattern2DEdgeFinishPreset;
  readonly label: string;
}> = [
  { id: 'serged-overlock', label: 'Serged' },
  { id: 'serged-folded-facing', label: 'Serged Facing' },
  { id: 'hong-kong-bound', label: 'Hong Kong' },
  { id: 'french-enclosed', label: 'French' },
  { id: 'zigzag-overcast', label: 'Zigzag' },
  { id: 'blanket-edge', label: 'Blanket' },
  { id: 'folded-hem', label: 'Fold Hem' },
  { id: 'bias-binding', label: 'Binding' },
  { id: 'piping', label: 'Piping' }
];

/**
 * Floating visual-first contextual palette bar for active creative 3D authoring tools.
 * Mounted inside the bottom dock flex stack so it NEVER overlaps the expanded dock.
 * Zero backdrop-blur over WebGL.
 */
export const CreativeBrushBar: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const stampFileInputRef = useRef<HTMLInputElement | null>(null);
  const [boolPieceBId, setBoolPieceBId] = React.useState<string>('');
  const [sewEdgeA, setSewEdgeA] = React.useState<number>(1);
  const [sewEdgeB, setSewEdgeB] = React.useState<number>(3);
  const tool = sim.studioTool;

  if (!CREATIVE_BRUSH_TOOLS.has(tool)) {
    return null;
  }

  const pieces = sim.pattern2DDocument.pieces;
  const activePiece3D =
    pieces.find(p => p.id === sim.selectedPieceId3D) ?? pieces[0] ?? null;
  const secondPiece3D =
    pieces.find(p => p.id === boolPieceBId && p.id !== activePiece3D?.id) ??
    pieces.find(p => p.id !== activePiece3D?.id) ??
    null;
  const activeT3D = activePiece3D?.transform3D ?? DEFAULT_TRANSFORM_3D;

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const shellCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-900';
  const mutedCls = isDarkStage ? 'text-neutral-400' : 'text-neutral-500';
  const dividerCls = isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200';
  const tileIdleCls = isDarkStage
    ? 'bg-[#22242A] border-neutral-700 hover:border-neutral-500 text-neutral-200'
    : 'bg-neutral-50 border-neutral-200 hover:border-neutral-400 text-neutral-800';

  const supportsSymmetry =
    tool === 'push-cloth' ||
    tool === 'smooth-unfold' ||
    tool === 'pinch-fold' ||
    tool === 'cut' ||
    tool === 'cutout' ||
    tool === 'paint' ||
    tool === 'seam-draw' ||
    tool === 'stamp' ||
    tool === 'ruffle' ||
    tool === 'puff' ||
    tool === 'wet' ||
    tool === 'dart' ||
    tool === 'hem' ||
    tool === 'smock' ||
    tool === 'elastic' ||
    tool === 'fold' ||
    tool === 'steam';

  const supportsRadius =
    tool === 'grab' ||
    tool === 'push-cloth' ||
    tool === 'smooth-unfold' ||
    tool === 'pinch-fold' ||
    tool === 'cut' ||
    tool === 'cutout' ||
    tool === 'paint' ||
    tool === 'seam-draw' ||
    tool === 'stamp' ||
    tool === 'ruffle' ||
    tool === 'puff' ||
    tool === 'wet' ||
    tool === 'blower' ||
    tool === 'dart' ||
    tool === 'hem' ||
    tool === 'smock' ||
    tool === 'elastic' ||
    tool === 'fold' ||
    tool === 'steam';

  const MIN_BRUSH_M = 0.0005; // 0.5mm pinpoint pinch precision!
  const MAX_BRUSH_M = 0.22; // 22cm broad drape sweep
  const LOG_RATIO = Math.log(MAX_BRUSH_M / MIN_BRUSH_M);
  const clampedBrushM = Math.max(MIN_BRUSH_M, Math.min(MAX_BRUSH_M, sim.brushRadiusM));
  const brushSliderPos = Math.round((Math.log(clampedBrushM / MIN_BRUSH_M) / LOG_RATIO) * 100);
  const radiusMm = clampedBrushM * 1000;
  const radiusLabel =
    radiusMm < 10
      ? `${radiusMm.toFixed(1)}mm`
      : radiusMm < 100
        ? `${(radiusMm / 10).toFixed(1)}cm`
        : `${Math.round(radiusMm / 10)}cm`;
  const dotPx = Math.max(4, Math.min(18, 4 + (brushSliderPos / 100) * 14));

  return (
    <div
      data-testid="sim3d-creative-brush-bar"
      data-active-tool={tool}
      className={`pointer-events-auto flex flex-wrap items-center gap-2 rounded-sm border shadow-sm px-2.5 py-1.5 ${shellCls}`}
    >
      {/* Active Tool Badge */}
      <span className="h-5 px-1.5 rounded-xs bg-[#C2593F] text-white text-[9.5px] font-mono font-semibold uppercase tracking-wide inline-flex items-center">
        {tool}
      </span>

      {/* Universal Brush Radius Dial (0.5mm pinpoint pinch -> 22cm broad brush) */}
      {supportsRadius && (
        <div className="flex items-center gap-1.5" title="Brush Size (0.5mm pinpoint to 22cm)">
          <span
            className="rounded-full border border-current opacity-70 shrink-0"
            style={{
              width: `${dotPx}px`,
              height: `${dotPx}px`
            }}
          />
          <input
            type="range"
            data-testid="sim3d-brush-radius-slider"
            min={0}
            max={100}
            step={1}
            value={brushSliderPos}
            onChange={e => {
              const t = Number(e.target.value) / 100;
              const rawM = t <= 0 ? MIN_BRUSH_M : MIN_BRUSH_M * Math.exp(LOG_RATIO * t);
              const roundedM =
                rawM < 0.01
                  ? Math.round(rawM * 2000) / 2000 // 0.5mm steps below 1cm
                  : Math.round(rawM * 1000) / 1000; // 1mm steps above 1cm
              sim.setBrushRadiusM(Math.max(MIN_BRUSH_M, Math.min(MAX_BRUSH_M, roundedM)));
            }}
            className="w-20 h-1 accent-[#C2593F] cursor-pointer"
          />
          <span
            data-testid="sim3d-brush-radius-value"
            className={`text-[9.5px] font-mono tabular-nums min-w-[36px] ${mutedCls}`}
          >
            {radiusLabel}
          </span>
          {(tool === 'grab' || tool === 'pinch-fold') && (
            <button
              type="button"
              data-testid="sim3d-pinpoint-05mm-btn"
              title="Set pinpoint 0.5mm micro-pinch size"
              onClick={() => sim.setBrushRadiusM(0.0005)}
              className={`h-5 px-1.5 rounded-xs border text-[9px] font-mono cursor-pointer transition-colors ${
                radiusMm <= 0.6 ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
              }`}
            >
              0.5mm
            </button>
          )}
        </div>
      )}

      {/* Universal L<->R Symmetry Mirror Toggle */}
      {supportsSymmetry && (
        <button
          type="button"
          data-testid="sim3d-symmetry-toggle"
          aria-pressed={sim.symmetryMirror}
          title="Left-Right Bilateral Symmetry Mirror"
          onClick={sim.toggleSymmetryMirror}
          className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer transition-colors ${
            sim.symmetryMirror ? 'bg-sky-600 text-white border-sky-600' : tileIdleCls
          }`}
        >
          <FlipHorizontal2 className="w-3 h-3" />
          <span>L↔R</span>
        </button>
      )}

      <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

      {/* 3D MOVE PANEL CONTROLS */}
      {tool === 'move-3d' && activePiece3D && (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            data-testid="sim3d-transform-piece-select"
            aria-label="Target 3D Panel"
            value={activePiece3D.id}
            onChange={e => sim.setSelectedPieceId3D(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces.map(p => (
              <option key={p.id} value={p.id}>
                {p.code}: {p.name}
              </option>
            ))}
          </select>
          {(
            [
              ['X', 'offsetX', activeT3D.offsetX],
              ['Y', 'offsetY', activeT3D.offsetY],
              ['Z', 'offsetZ', activeT3D.offsetZ]
            ] as const
          ).map(([axis, key, val]) => (
            <label key={axis} className="flex items-center gap-1 text-[10px] font-mono">
              <span className={mutedCls}>{axis}</span>
              <input
                type="range"
                data-testid={`sim3d-move-${axis.toLowerCase()}-slider`}
                min={-0.35}
                max={0.35}
                step={0.01}
                value={val}
                onChange={e => sim.transformPiece3D(activePiece3D.id, { [key]: Number(e.target.value) })}
                className="w-14 h-1 accent-[#C2593F] cursor-pointer"
              />
              <span className="tabular-nums w-8">{Math.round(val * 100)}cm</span>
            </label>
          ))}
          <button
            type="button"
            data-testid="sim3d-transform-reset-btn"
            onClick={() => sim.transformPiece3D(activePiece3D.id, { offsetX: 0, offsetY: 0, offsetZ: 0 })}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
          >
            Reset
          </button>
        </div>
      )}

      {/* 3D SCALE PANEL CONTROLS */}
      {tool === 'scale-3d' && activePiece3D && (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            data-testid="sim3d-transform-piece-select"
            aria-label="Target 3D Panel"
            value={activePiece3D.id}
            onChange={e => sim.setSelectedPieceId3D(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces.map(p => (
              <option key={p.id} value={p.id}>
                {p.code}: {p.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-[10px] font-mono">
            <span className={mutedCls}>W</span>
            <input
              type="range"
              data-testid="sim3d-scale-x-slider"
              min={0.5}
              max={1.8}
              step={0.05}
              value={activeT3D.scaleX}
              onChange={e => sim.transformPiece3D(activePiece3D.id, { scaleX: Number(e.target.value) })}
              className="w-16 h-1 accent-[#C2593F] cursor-pointer"
            />
            <span className="tabular-nums w-8">{Math.round(activeT3D.scaleX * 100)}%</span>
          </label>
          <label className="flex items-center gap-1 text-[10px] font-mono">
            <span className={mutedCls}>H</span>
            <input
              type="range"
              data-testid="sim3d-scale-y-slider"
              min={0.5}
              max={1.8}
              step={0.05}
              value={activeT3D.scaleY}
              onChange={e => sim.transformPiece3D(activePiece3D.id, { scaleY: Number(e.target.value) })}
              className="w-16 h-1 accent-[#C2593F] cursor-pointer"
            />
            <span className="tabular-nums w-8">{Math.round(activeT3D.scaleY * 100)}%</span>
          </label>
          <button
            type="button"
            data-testid="sim3d-transform-reset-btn"
            onClick={() => sim.transformPiece3D(activePiece3D.id, { scaleX: 1, scaleY: 1 })}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
          >
            100%
          </button>
        </div>
      )}

      {/* 3D ROTATE PANEL CONTROLS */}
      {tool === 'rotate-3d' && activePiece3D && (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            data-testid="sim3d-transform-piece-select"
            aria-label="Target 3D Panel"
            value={activePiece3D.id}
            onChange={e => sim.setSelectedPieceId3D(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces.map(p => (
              <option key={p.id} value={p.id}>
                {p.code}: {p.name}
              </option>
            ))}
          </select>
          {(
            [
              ['RX', 'rotXDeg', activeT3D.rotXDeg],
              ['RY', 'rotYDeg', activeT3D.rotYDeg],
              ['RZ', 'rotZDeg', activeT3D.rotZDeg]
            ] as const
          ).map(([axis, key, val]) => (
            <label key={axis} className="flex items-center gap-1 text-[10px] font-mono">
              <span className={mutedCls}>{axis}</span>
              <input
                type="range"
                data-testid={`sim3d-rotate-${axis.toLowerCase()}-slider`}
                min={-180}
                max={180}
                step={5}
                value={val}
                onChange={e => sim.transformPiece3D(activePiece3D.id, { [key]: Number(e.target.value) })}
                className="w-14 h-1 accent-[#C2593F] cursor-pointer"
              />
              <span className="tabular-nums w-8">{Math.round(val)}°</span>
            </label>
          ))}
          <button
            type="button"
            data-testid="sim3d-transform-reset-btn"
            onClick={() => sim.transformPiece3D(activePiece3D.id, { rotXDeg: 0, rotYDeg: 0, rotZDeg: 0 })}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
          >
            0°
          </button>
        </div>
      )}

      {/* 3D PARAMETRIC FORMS CREATOR */}
      {tool === 'create-form-3d' && (
        <div className="flex items-center gap-1 flex-wrap">
          {PATTERN_2D_FORM_LIST.map(form => {
            const active = sim.activeFormPreset === form.id;
            return (
              <button
                key={form.id}
                type="button"
                data-testid={`sim3d-form-preset-${form.id}`}
                aria-pressed={active}
                onClick={() => sim.setActiveFormPreset(form.id)}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer whitespace-nowrap ${
                  active ? 'bg-neutral-900 text-white border-neutral-900' : tileIdleCls
                }`}
              >
                {form.label}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="sim3d-form-spawn-btn"
            onClick={() => {
              const id = sim.createFormPiece(sim.activeFormPreset);
              sim.setSelectedPieceId3D(id);
            }}
            className="h-6 px-2.5 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Add Form
          </button>
        </div>
      )}

      {/* 3D BOOLEAN OPERATIONS (UNION / SUBTRACT / INTERSECT) */}
      {tool === 'boolean-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            data-testid="sim3d-bool-piece-a"
            aria-label="Boolean Base Panel A"
            value={activePiece3D?.id ?? ''}
            onChange={e => sim.setSelectedPieceId3D(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces.map(p => (
              <option key={p.id} value={p.id}>
                A: {p.code} ({p.name})
              </option>
            ))}
          </select>
          <select
            data-testid="sim3d-bool-piece-b"
            aria-label="Boolean Cutter Panel B"
            value={secondPiece3D?.id ?? ''}
            onChange={e => setBoolPieceBId(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces
              .filter(p => p.id !== activePiece3D?.id)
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
              data-testid={`sim3d-bool-run-${opId}`}
              disabled={!activePiece3D || !secondPiece3D}
              onClick={() => {
                sim.setActiveBooleanOp(opId);
                if (activePiece3D && secondPiece3D) {
                  sim.runBooleanOperation(activePiece3D.id, secondPiece3D.id, opId);
                }
              }}
              className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                sim.activeBooleanOp === opId
                  ? 'bg-[#C2593F] text-white border-[#C2593F]'
                  : tileIdleCls
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* 3D SEW PANELS CONTROLS */}
      {tool === 'sew-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            data-testid="sim3d-sew-piece-a"
            aria-label="Sew Panel A"
            value={activePiece3D?.id ?? ''}
            onChange={e => sim.setSelectedPieceId3D(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces.map(p => (
              <option key={p.id} value={p.id}>
                A: {p.code}
              </option>
            ))}
          </select>
          <select
            aria-label="Panel A Edge"
            value={sewEdgeA}
            onChange={e => setSewEdgeA(Number(e.target.value))}
            className={`h-6 px-1 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {(activePiece3D?.vertices ?? []).map((_, idx) => (
              <option key={idx} value={idx}>
                E{idx + 1}
              </option>
            ))}
          </select>
          <span className={`text-[10px] font-mono ${mutedCls}`}>↔</span>
          <select
            data-testid="sim3d-sew-piece-b"
            aria-label="Sew Panel B"
            value={secondPiece3D?.id ?? ''}
            onChange={e => setBoolPieceBId(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {pieces
              .filter(p => p.id !== activePiece3D?.id)
              .map(p => (
                <option key={p.id} value={p.id}>
                  B: {p.code}
                </option>
              ))}
          </select>
          <select
            aria-label="Panel B Edge"
            value={sewEdgeB}
            onChange={e => setSewEdgeB(Number(e.target.value))}
            className={`h-6 px-1 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {(secondPiece3D?.vertices ?? []).map((_, idx) => (
              <option key={idx} value={idx}>
                E{idx + 1}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="sim3d-sew-add-btn"
            disabled={!activePiece3D || !secondPiece3D}
            onClick={() => {
              if (activePiece3D && secondPiece3D) {
                sim.addSewingBetweenPieces(
                  activePiece3D.id,
                  Math.min(sewEdgeA, activePiece3D.vertices.length - 1),
                  secondPiece3D.id,
                  Math.min(sewEdgeB, secondPiece3D.vertices.length - 1)
                );
              }
            }}
            className="h-6 px-2 rounded-xs bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Sew Seam
          </button>
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            {sim.pending3DSewPieceId ? 'Click 2nd panel in 3D' : 'Or click 2 panels in 3D'}
          </span>
        </div>
      )}

      {/* 3D INTERNAL FOLD / CREASE LINE CONTROLS */}
      {tool === 'fold-line-3d' && (
        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1 text-[10px] font-mono">
            <span className={mutedCls}>Angle</span>
            <input
              type="range"
              data-testid="sim3d-foldline-angle-slider"
              min={0}
              max={180}
              step={5}
              value={sim.activeInternalFoldAngle}
              onChange={e => sim.setActiveInternalFoldAngle(Number(e.target.value))}
              className="w-16 h-1 accent-amber-500 cursor-pointer"
            />
            <span className="tabular-nums w-8">{sim.activeInternalFoldAngle}°</span>
          </label>
          <label className="flex items-center gap-1 text-[10px] font-mono">
            <span className={mutedCls}>Stiff</span>
            <input
              type="range"
              data-testid="sim3d-foldline-strength-slider"
              min={10}
              max={100}
              step={5}
              value={sim.activeInternalFoldStrength}
              onChange={e => sim.setActiveInternalFoldStrength(Number(e.target.value))}
              className="w-14 h-1 accent-amber-500 cursor-pointer"
            />
            <span className="tabular-nums w-8">{Math.round(sim.activeInternalFoldStrength)}%</span>
          </label>
          <button
            type="button"
            data-testid="sim3d-foldline-quick-add"
            disabled={!activePiece3D}
            onClick={() => {
              if (!activePiece3D) return;
              const b = getPieceLocalBoundsCm(activePiece3D);
              const cx = (b.minX + b.maxX) * 0.5;
              sim.addInternalLine({
                pieceId: activePiece3D.id,
                kind: 'fold',
                x1: cx,
                y1: b.minY + b.height * 0.12,
                x2: cx,
                y2: b.maxY - b.height * 0.12,
                foldAngleDeg: sim.activeInternalFoldAngle,
                foldStrength: sim.activeInternalFoldStrength,
                colorHex: '#F59E0B'
              });
            }}
            className="h-6 px-2 rounded-xs bg-amber-500 hover:bg-amber-600 text-neutral-950 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Center Fold
          </button>
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            {sim.pending3DLineStart ? 'Click 2nd point on panel' : 'Click 2 pts on cloth'}
          </span>
        </div>
      )}

      {/* 3D INTERNAL STITCH / TOPSTITCH LINE CONTROLS (ALL 14 COUTURE STITCHES) */}
      {tool === 'stitch-line-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            aria-label="3D Stitch Style"
            data-testid="sim3d-stitch-style-select"
            value={sim.activeStitchStyle}
            onChange={e => sim.setActiveStitchStyle(e.target.value as Pattern2DStitchStyle)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono ${tileIdleCls}`}
          >
            {COUTURE_STITCH_STYLE_LIST.map(st => (
              <option key={st.id} value={st.id}>
                {st.label}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-0.5">
            {STITCH_LINE_STYLES.slice(0, 6).map(st => {
              const active = sim.activeStitchStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  data-testid={`sim3d-stitch-style-${st.id}`}
                  aria-pressed={active}
                  onClick={() => sim.setActiveStitchStyle(st.id)}
                  className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer whitespace-nowrap ${
                    active ? 'bg-amber-600 text-white border-amber-600' : tileIdleCls
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1">
            {PAINT_SWATCHES.slice(0, 5).map(hex => (
              <button
                key={hex}
                type="button"
                title={hex}
                onClick={() => sim.setActiveStitchColorHex(hex)}
                className={`w-4 h-4 rounded-full border cursor-pointer ${
                  sim.activeStitchColorHex.toLowerCase() === hex.toLowerCase()
                    ? 'ring-2 ring-[#C2593F] ring-offset-1'
                    : 'border-black/30'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <button
            type="button"
            data-testid="sim3d-stitchline-quick-add"
            disabled={!activePiece3D}
            onClick={() => {
              if (!activePiece3D) return;
              const b = getPieceLocalBoundsCm(activePiece3D);
              const cy = (b.minY + b.maxY) * 0.5;
              sim.addInternalLine({
                pieceId: activePiece3D.id,
                kind: 'stitch',
                x1: b.minX + b.width * 0.12,
                y1: cy,
                x2: b.maxX - b.width * 0.12,
                y2: cy,
                stitchStyle: sim.activeStitchStyle,
                colorHex: sim.activeStitchColorHex
              });
            }}
            className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Stitch Line
          </button>
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            {sim.pending3DLineStart ? 'Click 2nd point on panel' : 'Click 2 pts on cloth'}
          </span>
        </div>
      )}

      {/* 3D MULTI-FABRIC PART & PATCHWORK TOOL */}
      {tool === 'fabric-part-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            aria-label="3D Panel Fabric"
            data-testid="sim3d-part-fabric-select"
            value={sim.activePartFabricId}
            onChange={e => sim.setActivePartFabricId(e.target.value)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] max-w-[140px] ${tileIdleCls}`}
          >
            {EXTENDED_SIMULATION_FABRICS.map(f => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            aria-label="3D Panel Print"
            data-testid="sim3d-part-print-select"
            value={sim.activePartPrintFinish}
            onChange={e => sim.setActivePartPrintFinish(e.target.value as TextilePrintFinishId)}
            className={`h-6 px-1.5 rounded-xs border text-[10px] ${tileIdleCls}`}
          >
            <option value="solid">Solid</option>
            <option value="houndstooth">Houndstooth</option>
            <option value="pinstripe">Pinstripe</option>
            <option value="tartan">Tartan</option>
            <option value="velvet">Velvet</option>
            <option value="metallic-lame">Metallic Lamé</option>
            <option value="quilted-puffer">Quilted</option>
            <option value="algerian-fetla">Fetla Gold</option>
            <option value="royal-brocade">Brocade</option>
          </select>
          <input
            type="color"
            aria-label="3D Panel Swatch Color"
            value={sim.activePartColorHex}
            onChange={e => sim.setActivePartColorHex(e.target.value)}
            className="h-6 w-6 rounded-xs border border-neutral-500 cursor-pointer"
          />
          <button
            type="button"
            data-testid="sim3d-brush-patchwork-2x2"
            disabled={!activePiece3D}
            onClick={() => activePiece3D && sim.splitPieceToPatchwork(activePiece3D.id, 2, 2)}
            className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            Patchwork 2×2
          </button>
          {GARMENT_CRAFT_PART_LIST.slice(0, 3).map(part => (
            <button
              key={part.id}
              type="button"
              onClick={() => sim.addCraftPart(part.id)}
              className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
            >
              +{part.shortLabel}
            </button>
          ))}
          <span className={`text-[10px] font-mono ${mutedCls}`}>Click any 3D panel to assign</span>
        </div>
      )}

      {/* 3D ZIPPER INSTALLER TOOL */}
      {tool === 'zipper-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {ZIPPER_STYLE_LIST.map(z => (
            <button
              key={z.id}
              type="button"
              data-testid={`sim3d-brush-zipper-${z.id}`}
              aria-pressed={sim.activeZipperStyle === z.id}
              onClick={() => sim.setActiveZipperStyle(z.id as ZipperStyleId)}
              className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                sim.activeZipperStyle === z.id
                  ? 'bg-amber-600 text-white border-amber-600'
                  : tileIdleCls
              }`}
            >
              {z.shortLabel}
            </button>
          ))}
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            Click panel in 3D to install zipper
          </span>
        </div>
      )}

      {/* 3D COUTURE BUTTONS TOOL (4 BUTTON THREAD STYLES) */}
      {tool === 'button-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {BUTTON_THREAD_STYLE_LIST.map(bt => (
            <button
              key={bt.id}
              type="button"
              data-testid={`sim3d-brush-button-${bt.id}`}
              aria-pressed={sim.activeButtonThreadStyle === bt.id}
              onClick={() => sim.setActiveButtonThreadStyle(bt.id as ButtonThreadStyleId)}
              className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                sim.activeButtonThreadStyle === bt.id
                  ? 'bg-amber-700 text-white border-amber-700'
                  : tileIdleCls
              }`}
            >
              {bt.shortLabel}
            </button>
          ))}
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            Click panel in 3D to place button row
          </span>
        </div>
      )}

      {/* 3D CORDON / DRAWSTRING TOOL */}
      {tool === 'cordon-3d' && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {CORDON_STYLE_LIST.map(cs => (
            <button
              key={cs.id}
              type="button"
              data-testid={`sim3d-brush-cordon-${cs.id}`}
              aria-pressed={sim.activeCordonStyle === cs.id}
              onClick={() => sim.setActiveCordonStyle(cs.id as CordonStyleId)}
              className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                sim.activeCordonStyle === cs.id
                  ? 'bg-teal-700 text-white border-teal-700'
                  : tileIdleCls
              }`}
            >
              {cs.shortLabel}
            </button>
          ))}
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            Click neckline/waist in 3D to attach cordon
          </span>
        </div>
      )}

      {/* 3D SEAM & EDGE FINISHING TOOL */}
      {tool === 'edge-finish-3d' && (
        <div className="flex items-center gap-1 flex-wrap">
          {EDGE_FINISH_3D_PRESETS.map(p => (
            <button
              key={p.id}
              type="button"
              data-testid={`sim3d-brush-edge-${p.id}`}
              aria-pressed={sim.activeEdgeFinishPreset === p.id}
              onClick={() => sim.setActiveEdgeFinishPreset(p.id)}
              className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                sim.activeEdgeFinishPreset === p.id
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : tileIdleCls
              }`}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            disabled={!activePiece3D}
            onClick={() => {
              if (!activePiece3D || activePiece3D.vertices.length < 3) return;
              let bestEdge = 0;
              let bestY = -Infinity;
              for (let i = 0; i < activePiece3D.vertices.length; i++) {
                const a = activePiece3D.vertices[i];
                const b = activePiece3D.vertices[(i + 1) % activePiece3D.vertices.length];
                const avgY = (a.y + b.y) * 0.5;
                if (avgY > bestY) {
                  bestY = avgY;
                  bestEdge = i;
                }
              }
              sim.updatePattern2DDocument(
                prev =>
                  applyPattern2DEdgeFinishPreset(
                    prev,
                    activePiece3D.id,
                    bestEdge,
                    sim.activeEdgeFinishPreset
                  ),
                { immediateSync: true }
              );
              sim.flashStudioNotice(
                `Applied ${EDGE_FINISH_PRESETS[sim.activeEdgeFinishPreset].label} to ${activePiece3D.code}`
              );
            }}
            className="h-6 px-2 rounded-xs bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap"
          >
            Apply to Hem
          </button>
        </div>
      )}

      {/* 3D PULL CLOTH CONTROLS */}
      {tool === 'grab' && (
        <div className="flex items-center gap-2.5 flex-wrap">
          <label className="flex items-center gap-1.5" title="Adjust 3D pull strength (respects real fabric tensile stretch limits)">
            <span className={`text-[10px] font-mono uppercase tracking-wide ${mutedCls}`}>
              Intensity
            </span>
            <input
              type="range"
              aria-label="Pull intensity"
              data-testid="sim3d-grab-intensity-slider"
              min={0.15}
              max={1.5}
              step={0.05}
              value={sim.grabIntensity}
              onChange={e => sim.setGrabIntensity(Number(e.target.value))}
              className="w-20 h-1 accent-[#C2593F] cursor-pointer"
            />
            <span
              data-testid="sim3d-grab-intensity-value"
              className="text-[10px] font-mono tabular-nums font-semibold w-9"
            >
              {Math.round(sim.grabIntensity * 100)}%
            </span>
          </label>
          <button
            type="button"
            data-testid="sim3d-grab-autotear-toggle"
            aria-pressed={Boolean(sim.physicsEnv.autoTearEnabled)}
            title="Enable live Griffith over-tension pull-to-tear fabric ripping with cross-yarns & knit ladders"
            onClick={() =>
              sim.updatePhysicsEnv({ autoTearEnabled: !sim.physicsEnv.autoTearEnabled })
            }
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer transition-colors ${
              sim.physicsEnv.autoTearEnabled
                ? 'bg-rose-600 text-white border-rose-600'
                : tileIdleCls
            }`}
          >
            Pull-to-Tear
          </button>
          {sim.physicsEnv.autoTearEnabled && (
            <label
              className="flex items-center gap-1.5"
              title="Critical rupture strain threshold for Griffith crack propagation (lower rips easier)"
            >
              <span className={`text-[10px] font-mono uppercase tracking-wide ${mutedCls}`}>
                Rip Strain
              </span>
              <input
                type="range"
                aria-label="Tear strain threshold"
                data-testid="sim3d-grab-tear-threshold-slider"
                min={0.22}
                max={0.75}
                step={0.02}
                value={sim.physicsEnv.tearStrainThreshold ?? 0.42}
                onChange={e =>
                  sim.updatePhysicsEnv({ tearStrainThreshold: Number(e.target.value) })
                }
                className="w-16 h-1 accent-rose-600 cursor-pointer"
              />
              <span className="text-[10px] font-mono tabular-nums font-semibold w-8">
                {Math.round((sim.physicsEnv.tearStrainThreshold ?? 0.42) * 100)}%
              </span>
            </label>
          )}
          {sim.metrics.cutTriangleCount > 0 && (
            <button
              type="button"
              data-testid="sim3d-grab-heal-cuts"
              onClick={sim.healCuts}
              className="h-6 px-2 rounded-xs border border-emerald-600/40 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white text-[10px] font-mono cursor-pointer transition-colors"
            >
              Heal Tear
            </button>
          )}
          <span className={`text-[10px] font-mono ${mutedCls}`}>
            {sim.physicsEnv.autoTearEnabled
              ? 'Pull hard to rip cloth & run ladders · Press bare skin for soft-body & flush'
              : 'Drag cloth to stretch · Press bare skin for soft-body & reactive flush'}
          </span>
        </div>
      )}

      {/* 3D PUSH / LIFT OUT CLOTH CONTROLS */}
      {tool === 'push-cloth' && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="sim3d-push-dir-out"
            aria-pressed={sim.pushDirection === 'out'}
            onClick={() => sim.setPushDirection('out')}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.pushDirection === 'out' ? 'bg-emerald-600 text-white border-emerald-600' : tileIdleCls
            }`}
          >
            ↑ Lift Out
          </button>
          <button
            type="button"
            data-testid="sim3d-push-dir-in"
            aria-pressed={sim.pushDirection === 'in'}
            onClick={() => sim.setPushDirection('in')}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.pushDirection === 'in' ? 'bg-amber-600 text-white border-amber-600' : tileIdleCls
            }`}
          >
            ↓ Push In
          </button>
          <input
            type="range"
            data-testid="sim3d-sculpt-strength-slider"
            min={0.15}
            max={1.0}
            step={0.05}
            value={sim.sculptStrength}
            onChange={e => sim.setSculptStrength(Number(e.target.value))}
            className="w-16 h-1 accent-emerald-600 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.sculptStrength * 100)}%
          </span>
        </div>
      )}

      {/* 3D SMOOTH / UNFOLD CREASES CONTROLS */}
      {tool === 'smooth-unfold' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Unfold</span>
          <input
            type="range"
            data-testid="sim3d-sculpt-strength-slider"
            min={0.15}
            max={1.0}
            step={0.05}
            value={sim.sculptStrength}
            onChange={e => sim.setSculptStrength(Number(e.target.value))}
            className="w-20 h-1 accent-sky-600 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.sculptStrength * 100)}%
          </span>
        </label>
      )}

      {/* 3D PINCH / TUCK FOLD CONTROLS */}
      {tool === 'pinch-fold' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Pinch (Shift: Spread)</span>
          <input
            type="range"
            data-testid="sim3d-sculpt-strength-slider"
            min={0.15}
            max={1.0}
            step={0.05}
            value={sim.sculptStrength}
            onChange={e => sim.setSculptStrength(Number(e.target.value))}
            className="w-20 h-1 accent-amber-600 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.sculptStrength * 100)}%
          </span>
        </label>
      )}

      {/* PAINT TOOL CONTROLS */}
      {tool === 'paint' && (
        <>
          <div className="flex items-center gap-0.5">
            {PAINT_MODES.map(({ id, label, Icon }) => {
              const active = sim.paintMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`sim3d-paint-mode-${id}`}
                  aria-pressed={active}
                  onClick={() => sim.setPaintMode(id)}
                  className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    active ? 'bg-neutral-900 text-white border-neutral-900' : tileIdleCls
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            {PAINT_SWATCHES.map(hex => {
              const active = sim.paintColorHex.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  data-testid={`sim3d-paint-color-${hex.slice(1)}`}
                  title={hex}
                  onClick={() => {
                    sim.setPaintColorHex(hex);
                    if (sim.paintMode === 'eraser') sim.setPaintMode('ink');
                  }}
                  className={`w-4.5 h-4.5 rounded-full border cursor-pointer transition-transform ${
                    active ? 'ring-2 ring-[#C2593F] ring-offset-1 scale-110' : 'border-black/30'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>

          <button
            type="button"
            data-testid="sim3d-clear-paint-btn"
            title="Clear Painted Artwork"
            onClick={sim.clearPaintLayer}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        </>
      )}

      {/* 3D SCISSOR / TEAR / SNAG TOOL CONTROLS */}
      {tool === 'cut' && (
        <>
          <div className="flex items-center gap-0.5">
            {(
              [
                ['tear', 'Tear'],
                ['snag', 'Knit Snag'],
                ['slash', 'Clean Slash']
              ] as const
            ).map(([modeId, label]) => {
              const active = sim.cutMode === modeId;
              return (
                <button
                  key={modeId}
                  type="button"
                  data-testid={`sim3d-cut-mode-${modeId}`}
                  aria-pressed={active}
                  onClick={() => sim.setCutMode(modeId)}
                  className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                    active ? 'bg-rose-600 text-white border-rose-600' : tileIdleCls
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            data-testid="sim3d-cut-autotear-toggle"
            aria-pressed={Boolean(sim.physicsEnv.autoTearEnabled)}
            title="Propagate tears automatically when cloth is pulled past tensile rupture strain"
            onClick={() =>
              sim.updatePhysicsEnv({ autoTearEnabled: !sim.physicsEnv.autoTearEnabled })
            }
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.physicsEnv.autoTearEnabled
                ? 'bg-amber-600 text-white border-amber-600'
                : tileIdleCls
            }`}
          >
            Auto-Rip
          </button>
          <span className={`text-[10px] font-mono tabular-nums ${mutedCls}`}>
            {sim.metrics.cutTriangleCount} torn
          </span>
          <button
            type="button"
            data-testid="sim3d-heal-cuts-btn"
            disabled={sim.metrics.cutTriangleCount === 0}
            onClick={sim.healCuts}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Heal Cuts</span>
          </button>
        </>
      )}

      {/* 3D COUTURE CUTOUT / APERTURE PUNCH CONTROLS */}
      {tool === 'cutout' && (
        <>
          <div className="flex items-center gap-1">
            {CUTOUT_SHAPES.map(shape => {
              const active = sim.cutoutShape === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  data-testid={`sim3d-cutout-${shape.id}`}
                  aria-pressed={active}
                  onClick={() => sim.setCutoutShape(shape.id)}
                  className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                    active ? 'bg-rose-600 text-white border-rose-600' : tileIdleCls
                  }`}
                >
                  {shape.label}
                </button>
              );
            })}
          </div>
          <span className={`text-[10px] font-mono tabular-nums ${mutedCls}`}>
            {sim.metrics.cutTriangleCount} cut
          </span>
          <button
            type="button"
            data-testid="sim3d-cutout-heal-btn"
            disabled={sim.metrics.cutTriangleCount === 0}
            onClick={sim.healCuts}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Heal</span>
          </button>
        </>
      )}

      {/* 3D SEAM / PIPING / EMBROIDERY LINE CONTROLS */}
      {tool === 'seam-draw' && (
        <>
          <div className="flex items-center gap-1">
            {SEAM_STYLES.map(st => {
              const active = sim.seamDrawStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  data-testid={`sim3d-seam-style-${st.id}`}
                  aria-pressed={active}
                  onClick={() => sim.setSeamDrawStyle(st.id)}
                  className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                    active ? 'bg-amber-600 text-white border-amber-600' : tileIdleCls
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1">
            {PAINT_SWATCHES.slice(0, 6).map(hex => {
              const active = sim.seamDrawColorHex.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() => sim.setSeamDrawColorHex(hex)}
                  className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                    active ? 'ring-2 ring-[#C2593F] ring-offset-1 scale-110' : 'border-black/30'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          <button
            type="button"
            data-testid="sim3d-seam-clear-btn"
            title="Clear Drawn Seams & Artwork"
            onClick={sim.clearPaintLayer}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        </>
      )}

      {/* 3D MOTIF & CUSTOM ARTWORK STAMP CONTROLS */}
      {tool === 'stamp' && (
        <>
          <div className="flex items-center gap-1">
            {STAMP_MOTIFS.map(m => {
              const active = sim.stampMotif === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`sim3d-stamp-motif-${m.id}`}
                  aria-pressed={active}
                  onClick={() => sim.setStampMotif(m.id)}
                  className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                    active ? 'bg-purple-600 text-white border-purple-600' : tileIdleCls
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
            <input
              ref={stampFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) {
                  sim.uploadCustomStampFile(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              data-testid="sim3d-stamp-upload-btn"
              aria-pressed={sim.stampMotif === 'custom-image'}
              title="Upload Custom PNG/JPG Graphic Logo"
              onClick={() => stampFileInputRef.current?.click()}
              className={`h-6 px-2 rounded-xs border border-dashed text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                sim.stampMotif === 'custom-image'
                  ? 'bg-purple-600 text-white border-purple-600'
                  : tileIdleCls
              }`}
            >
              <Upload className="w-3 h-3" />
              <span>Logo</span>
            </button>
          </div>
          <div className="flex items-center gap-1">
            {PAINT_SWATCHES.slice(0, 5).map(hex => {
              const active = sim.stampColorHex.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() => sim.setStampColorHex(hex)}
                  className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                    active ? 'ring-2 ring-[#C2593F] ring-offset-1 scale-110' : 'border-black/30'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          <label className="flex items-center gap-1" title="Stamp Rotation">
            <input
              type="range"
              data-testid="sim3d-stamp-rot-slider"
              min={-180}
              max={180}
              step={15}
              value={sim.stampRotationDeg}
              onChange={e => sim.setStampRotationDeg(Number(e.target.value))}
              className="w-14 h-1 accent-purple-600 cursor-pointer"
            />
            <span className={`text-[9.5px] font-mono tabular-nums w-8 ${mutedCls}`}>
              {sim.stampRotationDeg}°
            </span>
          </label>
          <button
            type="button"
            data-testid="sim3d-stamp-clear-btn"
            title="Clear Stamped Graphics"
            onClick={sim.clearPaintLayer}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </>
      )}

      {/* 3D TAILOR CHALK CONTROLS */}
      {tool === 'chalk' && (
        <>
          <div className="flex items-center gap-1">
            {CHALK_SWATCHES.map(hex => {
              const active = sim.chalkColorHex.toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => sim.setChalkColorHex(hex)}
                  className={`w-4.5 h-4.5 rounded-full border cursor-pointer ${
                    active ? 'ring-2 ring-[#C2593F] ring-offset-1' : 'border-black/30'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          <button
            type="button"
            data-testid="sim3d-chalk-cut-btn"
            disabled={sim.chalkStrokes.length === 0}
            onClick={sim.cutAlongChalk}
            className="h-6 px-2 rounded-xs bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3 h-3" />
            <span>Cut Line</span>
          </button>
          <button
            type="button"
            data-testid="sim3d-chalk-gather-btn"
            disabled={sim.chalkStrokes.length === 0}
            onClick={sim.gatherAlongChalk}
            className="h-6 px-2 rounded-xs bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Shrink className="w-3 h-3" />
            <span>Gather</span>
          </button>
          <button
            type="button"
            data-testid="sim3d-chalk-clear-btn"
            disabled={sim.chalkStrokes.length === 0}
            onClick={sim.clearChalkStrokes}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
          >
            <Trash2 className="w-3 h-3" />
            <span>{sim.chalkStrokes.length}</span>
          </button>
        </>
      )}

      {/* 3D RUFFLE / FLOUNCE GROWTH CONTROLS */}
      {tool === 'ruffle' && (
        <label className="flex items-center gap-2">
          <Waves className="w-3.5 h-3.5 text-fuchsia-500" />
          <input
            type="range"
            data-testid="sim3d-ruffle-growth-slider"
            min={1.15}
            max={1.9}
            step={0.05}
            value={sim.ruffleGrowth}
            onChange={e => sim.setRuffleGrowth(Number(e.target.value))}
            className="w-20 h-1 accent-fuchsia-500 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            +{Math.round((sim.ruffleGrowth - 1) * 100)}%
          </span>
        </label>
      )}

      {/* 3D PNEUMATIC PUFF SCULPT CONTROLS */}
      {tool === 'puff' && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => sim.setPuffDelta(Math.abs(sim.puffDelta))}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.puffDelta >= 0 ? 'bg-amber-500 text-neutral-950 border-amber-500' : tileIdleCls
            }`}
          >
            +Inflate
          </button>
          <button
            type="button"
            onClick={() => sim.setPuffDelta(-Math.abs(sim.puffDelta))}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.puffDelta < 0 ? 'bg-indigo-600 text-white border-indigo-600' : tileIdleCls
            }`}
          >
            -Deflate
          </button>
          <input
            type="range"
            min={0.4}
            max={2.4}
            step={0.2}
            value={Math.abs(sim.puffDelta)}
            onChange={e =>
              sim.setPuffDelta((sim.puffDelta < 0 ? -1 : 1) * Number(e.target.value))
            }
            className="w-16 h-1 accent-[#C2593F] cursor-pointer"
          />
        </div>
      )}

      {/* 3D WET / RAIN SOAK BRUSH CONTROLS */}
      {tool === 'wet' && (
        <div className="flex items-center gap-2">
          <Droplets className="w-3.5 h-3.5 text-sky-500" />
          <span className={`text-[10px] font-mono ${mutedCls}`}>Paint soak · Shift = Dry</span>
          <button
            type="button"
            data-testid="sim3d-wet-soak-all-btn"
            onClick={() => sim.updatePhysicsEnv({ rainWetness: 0.85 })}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.physicsEnv.rainWetness > 0.25
                ? 'bg-sky-600 text-white border-sky-600'
                : tileIdleCls
            }`}
          >
            Soak All
          </button>
          <button
            type="button"
            data-testid="sim3d-wet-dry-all-btn"
            onClick={() => sim.updatePhysicsEnv({ rainWetness: 0 })}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
          >
            Dry All
          </button>
        </div>
      )}

      {/* 3D CINCH / CORSET BELT CONTROLS */}
      {tool === 'cinch' && (
        <div className="flex items-center gap-2">
          <CircleDot className="w-3.5 h-3.5 text-amber-500" />
          <input
            type="range"
            data-testid="sim3d-cinch-tightness-slider"
            min={0.78}
            max={1.06}
            step={0.02}
            value={sim.cinchTightness}
            onChange={e => sim.setCinchTightness(Number(e.target.value))}
            className="w-20 h-1 accent-amber-500 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.cinchTightness * 100)}%
          </span>
          <button
            type="button"
            data-testid="sim3d-clear-cinch-btn"
            disabled={sim.cinchBelts.length === 0}
            onClick={sim.clearCinchBelts}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
          >
            <Trash2 className="w-3 h-3" />
            <span>Belts ({sim.cinchBelts.length})</span>
          </button>
        </div>
      )}

      {/* 3D WIND BLOWER / VORTEX WAND CONTROLS */}
      {tool === 'blower' && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="sim3d-blower-vortex-toggle"
            aria-pressed={sim.blowerVortex}
            onClick={sim.toggleBlowerVortex}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
              sim.blowerVortex ? 'bg-emerald-600 text-white border-emerald-600' : tileIdleCls
            }`}
          >
            {sim.blowerVortex ? <Tornado className="w-3 h-3" /> : <Wind className="w-3 h-3" />}
            <span>{sim.blowerVortex ? 'Vortex' : 'Air Jet'}</span>
          </button>
          <span className={`text-[10px] font-mono ${mutedCls}`}>Drag to blast cloth</span>
        </div>
      )}

      {/* ELASTIC / FOLD / STEAM QUICK DIALS */}
      {tool === 'elastic' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Gather</span>
          <input
            type="range"
            min={0.48}
            max={0.92}
            step={0.04}
            value={sim.elasticRatio}
            onChange={e => sim.setElasticRatio(Number(e.target.value))}
            className="w-20 h-1 accent-sky-500 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.elasticRatio * 100)}%
          </span>
        </label>
      )}

      {tool === 'fold' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Crease</span>
          <input
            type="range"
            min={0.2}
            max={1.2}
            step={0.1}
            value={sim.foldStrength}
            onChange={e => sim.setFoldStrength(Number(e.target.value))}
            className="w-20 h-1 accent-amber-500 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.foldStrength * 100)}%
          </span>
        </label>
      )}

      {/* 3D COUTURE DART / PINCH-TAILOR CONTROLS */}
      {tool === 'dart' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Dart Pinch</span>
          <input
            type="range"
            data-testid="sim3d-dart-depth-slider"
            min={0.14}
            max={0.5}
            step={0.02}
            value={sim.dartDepth}
            onChange={e => sim.setDartDepth(Number(e.target.value))}
            className="w-20 h-1 accent-teal-600 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {Math.round(sim.dartDepth * 100)}%
          </span>
        </label>
      )}

      {/* 3D INTERACTIVE HEMLINE SCULPT CONTROLS */}
      {tool === 'hem' && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="sim3d-hem-lift-btn"
            onClick={() => sim.setHemSculptDelta(Math.abs(sim.hemSculptDelta) || 0.08)}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.hemSculptDelta >= 0 ? 'bg-indigo-600 text-white border-indigo-600' : tileIdleCls
            }`}
          >
            ↑ Lift
          </button>
          <button
            type="button"
            data-testid="sim3d-hem-drop-btn"
            onClick={() => sim.setHemSculptDelta(-(Math.abs(sim.hemSculptDelta) || 0.08))}
            className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
              sim.hemSculptDelta < 0 ? 'bg-indigo-600 text-white border-indigo-600' : tileIdleCls
            }`}
          >
            ↓ Train
          </button>
          <input
            type="range"
            data-testid="sim3d-hem-delta-slider"
            min={0.03}
            max={0.16}
            step={0.01}
            value={Math.abs(sim.hemSculptDelta)}
            onChange={e =>
              sim.setHemSculptDelta((sim.hemSculptDelta < 0 ? -1 : 1) * Number(e.target.value))
            }
            className="w-16 h-1 accent-indigo-600 cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {sim.hemSculptDelta >= 0 ? '+' : '-'}
            {Math.round(Math.abs(sim.hemSculptDelta) * 100)}cm
          </span>
        </div>
      )}

      {/* 3D SMOCKING / ORIGAMI PLEAT RELIEF CONTROLS */}
      {tool === 'smock' && (
        <div className="flex items-center gap-1">
          {(
            [
              ['honeycomb', 'Honeycomb'],
              ['accordion', 'Accordion'],
              ['box-pleat', 'Box Pleat']
            ] as const
          ).map(([patternId, label]) => {
            const active = sim.smockPattern === patternId;
            return (
              <button
                key={patternId}
                type="button"
                data-testid={`sim3d-smock-${patternId}`}
                aria-pressed={active}
                onClick={() => sim.setSmockPattern(patternId)}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                  active ? 'bg-violet-600 text-white border-violet-600' : tileIdleCls
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {tool === 'steam' && (
        <label className="flex items-center gap-2">
          <span className={`text-[10px] font-mono ${mutedCls}`}>Steam</span>
          <input
            type="range"
            min={-5}
            max={5}
            step={0.5}
            value={sim.steamShrinkPct}
            onChange={e => sim.setSteamShrinkPct(Number(e.target.value))}
            className="w-20 h-1 accent-[#C2593F] cursor-pointer"
          />
          <span className="text-[10px] font-mono tabular-nums">
            {sim.steamShrinkPct > 0 ? `+${sim.steamShrinkPct}%` : `${sim.steamShrinkPct}%`}
          </span>
        </label>
      )}
    </div>
  );
});

CreativeBrushBar.displayName = 'CreativeBrushBar';
