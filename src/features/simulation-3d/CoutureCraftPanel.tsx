/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Trash2, Plus, Grid3x3, Sparkles } from 'lucide-react';
import { EXTENDED_SIMULATION_FABRICS } from '../../engine/fabric/simulation-fabric-library';
import type { TextilePrintFinishId } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import {
  BUTTON_THREAD_STYLE_LIST,
  CORDON_STYLE_LIST,
  COUTURE_STITCH_STYLE_LIST,
  GARMENT_CRAFT_PART_LIST,
  ZIPPER_STYLE_LIST,
  type ButtonThreadStyleId,
  type CordonStyleId,
  type CoutureStitchStyleId,
  type ZipperStyleId
} from './runtime/couture-craft-specs';
import {
  EDGE_FINISH_PRESETS,
  SEAM_TYPE_SPECS,
  applyPattern2DEdgeFinishPreset,
  getPieceLocalBoundsCm,
  updatePattern2DSewingLine,
  type Pattern2DEdgeFinishPreset,
  type Pattern2DSeamType
} from './runtime/pattern-2d-cad-engine';

type CraftSubTab = 'hardware' | 'stitches' | 'edges' | 'parts' | 'bands';

const PRINT_FINISH_OPTIONS: ReadonlyArray<{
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

const CRAFT_EDGE_PRESETS: ReadonlyArray<{
  readonly id: Pattern2DEdgeFinishPreset;
  readonly label: string;
}> = [
  { id: 'serged-overlock', label: 'Serged 4-Thread' },
  { id: 'serged-folded-facing', label: 'Serged Facing' },
  { id: 'hong-kong-bound', label: 'Hong Kong Bound' },
  { id: 'french-enclosed', label: 'French Enclosed' },
  { id: 'zigzag-overcast', label: 'Zigzag Overcast' },
  { id: 'blanket-edge', label: 'Blanket Hand' },
  { id: 'folded-hem', label: 'Folded Hem' },
  { id: 'rolled-hem', label: 'Rolled Hem' },
  { id: 'bias-binding', label: 'Bias Binding' },
  { id: 'piping', label: 'Corded Piping' },
  { id: 'none', label: 'Raw Edge' }
];

interface CoutureCraftPanelProps {
  readonly isDarkStage: boolean;
  readonly tileIdleCls: string;
  readonly mutedCls: string;
  readonly bandsAndTrimsSlot?: React.ReactNode;
}

/**
 * Unified 3D/2D Couture Craft & Details Manager mounted inside the Studio Dock.
 * Manages Zippers (4 styles + live unzip), Buttons (4 thread styles + shank),
 * Cordons (4 styles + cinch physics), 14 Stitching Styles, 15 Seam/Edge Finishes,
 * Multi-Fabric Parts / Patchwork Splitting, and Contact Bands / Elastic.
 */
export const CoutureCraftPanel: React.FC<CoutureCraftPanelProps> = React.memo(
  ({ isDarkStage, tileIdleCls, mutedCls, bandsAndTrimsSlot }) => {
    const sim = useSimulationRuntime();
    const [subTab, setSubTab] = useState<CraftSubTab>('hardware');

    const doc = sim.pattern2DDocument;
    const pieces = doc.pieces;
    const activeLayerId = sim.selectedGarmentLayer?.instanceId;
    const activeLayerPieces = activeLayerId
      ? pieces.filter(
          p =>
            p.garmentInstanceId === activeLayerId ||
            p.id.startsWith(`${activeLayerId}__`)
        )
      : [];
    const outerPieces = pieces.filter(p => (p.layerIndex ?? 0) > 0);
    const targetPiece =
      pieces.find(p => p.id === sim.selectedPieceId3D) ??
      activeLayerPieces.find(
        p => p.arrangementZone === 'bodice-front' || p.arrangementZone === 'skirt-front'
      ) ??
      activeLayerPieces[0] ??
      outerPieces.find(
        p => p.arrangementZone === 'bodice-front' || p.arrangementZone === 'skirt-front'
      ) ??
      outerPieces[0] ??
      pieces.find(p => p.arrangementZone === 'bodice-front') ??
      pieces[0] ??
      null;

    const features = doc.features ?? [];
    const internalLines = doc.internalLines ?? [];
    const zippers = features.filter(f => f.kind === 'zipper');
    const buttonRows = features.filter(f => f.kind === 'button-row');
    const cordons = features.filter(f => f.kind === 'drawstring');

    const boxCls = isDarkStage
      ? 'bg-[#202228] border-neutral-700 text-neutral-100'
      : 'bg-neutral-50 border-neutral-200 text-neutral-900';

    const inputCls = isDarkStage
      ? 'bg-[#18191D] border-neutral-700 text-neutral-100'
      : 'bg-white border-neutral-300 text-neutral-900';

    const quickAddZipper = () => {
      if (!targetPiece) return;
      sim.addOpeningHardware('zipper', targetPiece.id, {
        label: 'Couture Zipper',
        openRatio: 0.35,
        zipperStyle: sim.activeZipperStyle,
        tapeColorHex: '#1E2025'
      });
    };

    const quickAddButtons = () => {
      if (!targetPiece) return;
      sim.addOpeningHardware('button-row', targetPiece.id, {
        label: 'Button Placket',
        openRatio: 0.25,
        count: 5,
        buttonThreadStyle: sim.activeButtonThreadStyle,
        buttonHoles: 4,
        shankMm: 2.2,
        threadColorHex: '#EFE8DC'
      });
    };

    const quickAddCordon = () => {
      if (!targetPiece) return;
      const b = getPieceLocalBoundsCm(targetPiece);
      const cx = (b.minX + b.maxX) * 0.5;
      const y = b.minY + b.height * 0.16;
      const styleSpec =
        CORDON_STYLE_LIST.find(c => c.id === sim.activeCordonStyle) ?? CORDON_STYLE_LIST[0];
      sim.addGarmentFeature({
        kind: 'drawstring',
        label: 'Cordon Drawstring',
        pieceId: targetPiece.id,
        localX: cx - Math.min(2.5, b.width * 0.08),
        localY: y,
        localX2: cx + Math.min(2.5, b.width * 0.08),
        localY2: y,
        finish: 'silver',
        colorHex: styleSpec.defaultColorHex,
        sizeMm: 175,
        cordonStyle: styleSpec.id,
        cordonThicknessMm: styleSpec.radiusMm * 2,
        cinchRatioPct: 92
      });
    };

    const quickAddStitchLine = () => {
      if (!targetPiece) return;
      const b = getPieceLocalBoundsCm(targetPiece);
      const y = b.maxY - b.height * 0.14;
      sim.addInternalLine({
        pieceId: targetPiece.id,
        kind: 'stitch',
        x1: b.minX + b.width * 0.08,
        y1: y,
        x2: b.maxX - b.width * 0.08,
        y2: y,
        stitchStyle: sim.activeStitchStyle,
        stitchLengthMm: sim.activeStitchLengthMm,
        stitchWidthMm: sim.activeStitchWidthMm,
        colorHex: sim.activeStitchColorHex
      });
    };

    const applyEdgeFinishToBottomHem = (preset: Pattern2DEdgeFinishPreset) => {
      sim.setActiveEdgeFinishPreset(preset);
      if (!targetPiece || targetPiece.vertices.length < 3) return;
      // Find lowest edge (largest average Y) on target piece
      let bestEdge = 0;
      let bestY = -Infinity;
      for (let i = 0; i < targetPiece.vertices.length; i++) {
        const a = targetPiece.vertices[i];
        const b = targetPiece.vertices[(i + 1) % targetPiece.vertices.length];
        const avgY = (a.y + b.y) * 0.5;
        if (avgY > bestY) {
          bestY = avgY;
          bestEdge = i;
        }
      }
      sim.updatePattern2DDocument(
        prev => applyPattern2DEdgeFinishPreset(prev, targetPiece.id, bestEdge, preset),
        { immediateSync: true }
      );
      sim.flashStudioNotice(
        `Applied ${EDGE_FINISH_PRESETS[preset].label} to ${targetPiece.code} hem`
      );
    };

    return (
      <div
        data-testid="sim3d-couture-craft-panel"
        className={`rounded-xs border p-2.5 space-y-2 ${boxCls}`}
      >
        {/* Header + Sub-tabs + Target Panel Selector */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {(
              [
                ['hardware', `Hardware (${zippers.length + buttonRows.length + cordons.length})`],
                ['stitches', `Stitches (${internalLines.filter(l => l.kind === 'stitch').length})`],
                ['edges', 'Edge & Seam Finish'],
                ['parts', `Parts & Fabrics (${pieces.length})`],
                ...(bandsAndTrimsSlot
                  ? ([['bands', 'Bands & Elastic']] as ReadonlyArray<readonly [CraftSubTab, string]>)
                  : [])
              ] as ReadonlyArray<readonly [CraftSubTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`sim3d-craft-subtab-${id}`}
                aria-pressed={subTab === id}
                onClick={() => setSubTab(id)}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  subTab === id
                    ? 'bg-[#C2593F] text-white border-[#C2593F]'
                    : tileIdleCls
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {targetPiece && (
            <label className="inline-flex items-center gap-1.5 text-[10px] font-mono min-w-0 max-w-full">
              <span className={`${mutedCls} shrink-0`}>Panel</span>
              <select
                aria-label="Target Garment Panel"
                data-testid="sim3d-craft-target-piece"
                value={targetPiece.id}
                onChange={e => sim.setSelectedPieceId3D(e.target.value)}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono min-w-0 max-w-[200px] truncate ${inputCls}`}
              >
                {pieces.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* SUB-TAB 1: ZIPPERS, BUTTONS (4 THREAD STYLES), CORDONS */}
        {subTab === 'hardware' && (
          <div className="space-y-2">
            {/* Creation Action Row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="sim3d-craft-add-zipper"
                onClick={quickAddZipper}
                className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Zipper</span>
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-add-buttons"
                onClick={quickAddButtons}
                className="h-6 px-2 rounded-xs bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Buttons</span>
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-add-cordon"
                onClick={quickAddCordon}
                className="h-6 px-2 rounded-xs bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Cordon</span>
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-tool-zipper"
                onClick={() => sim.setStudioTool('zipper-3d')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
              >
                Place in 3D
              </button>
            </div>

            {/* Active Features List with Live Physics Sliders */}
            {features.length === 0 ? (
              <div className={`text-[10.5px] font-mono ${mutedCls}`}>
                No zippers, buttons, or cordons on this garment yet — click Add above or use 3D placement tools.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-[118px] overflow-y-auto pr-1">
                {features.map(feat => {
                  const host = pieces.find(p => p.id === feat.pieceId);
                  return (
                    <div
                      key={feat.id}
                      data-testid={`sim3d-craft-feature-${feat.id}`}
                      className={`rounded-xs border px-2 py-1.5 flex flex-col gap-1 ${inputCls}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-semibold truncate">
                          {feat.label} · {host?.code ?? 'PC'}
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete ${feat.label}`}
                          onClick={() => sim.deleteGarmentFeature(feat.id)}
                          className="text-rose-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {feat.kind === 'zipper' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="Zipper style"
                            value={feat.zipperStyle ?? 'metal-exposed'}
                            onChange={e =>
                              sim.updateGarmentFeature(feat.id, {
                                zipperStyle: e.target.value as ZipperStyleId
                              })
                            }
                            className={`h-5 px-1 rounded-xs border text-[9.5px] ${inputCls}`}
                          >
                            {ZIPPER_STYLE_LIST.map(z => (
                              <option key={z.id} value={z.id}>
                                {z.shortLabel}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 flex-1 min-w-[110px] text-[9.5px] font-mono">
                            <span className={mutedCls}>Open</span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={feat.openRatio ?? 0}
                              onChange={e =>
                                sim.updateGarmentFeature(feat.id, {
                                  openRatio: Number(e.target.value)
                                })
                              }
                              className="flex-1 h-1 accent-[#C2593F] cursor-pointer"
                            />
                            <span className="tabular-nums w-7">
                              {Math.round((feat.openRatio ?? 0) * 100)}%
                            </span>
                          </label>
                        </div>
                      )}

                      {feat.kind === 'button-row' && (() => {
                        const btnCount = Math.max(1, feat.count ?? 5);
                        const openRatio = Math.max(0, Math.min(1, feat.openRatio ?? 0));
                        const openCount = Math.round(openRatio * btnCount);
                        return (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
                              {BUTTON_THREAD_STYLE_LIST.map(bt => (
                                <button
                                  key={bt.id}
                                  type="button"
                                  onClick={() =>
                                    sim.updateGarmentFeature(feat.id, {
                                      buttonThreadStyle: bt.id as ButtonThreadStyleId
                                    })
                                  }
                                  className={`h-5 px-1.5 rounded-xs border text-[9px] font-mono cursor-pointer ${
                                    (feat.buttonThreadStyle ?? 'x-cross') === bt.id
                                      ? 'bg-[#C2593F] text-white border-[#C2593F]'
                                      : tileIdleCls
                                  }`}
                                >
                                  {bt.shortLabel}
                                </button>
                              ))}
                              <span className={`text-[9px] font-mono ml-auto ${mutedCls}`}>
                                ×{btnCount}
                              </span>
                            </div>
                            <label className="flex items-center gap-1.5 text-[9.5px] font-mono">
                              <span className={mutedCls}>Unbutton</span>
                              <input
                                type="range"
                                data-testid={`sim3d-craft-unbutton-${feat.id}`}
                                min={0}
                                max={1}
                                step={btnCount === 1 ? 0.5 : 1 / btnCount}
                                value={openRatio}
                                onChange={e =>
                                  sim.updateGarmentFeature(feat.id, {
                                    openRatio: Number(e.target.value)
                                  })
                                }
                                className="flex-1 h-1 accent-[#C2593F] cursor-pointer"
                              />
                              <span className="tabular-nums w-12 text-right">
                                {btnCount === 1
                                  ? openRatio >= 0.4
                                    ? 'Open'
                                    : 'Closed'
                                  : `${openCount}/${btnCount}`}
                              </span>
                            </label>
                          </div>
                        );
                      })()}

                      {feat.kind === 'drawstring' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="Cordon style"
                            value={feat.cordonStyle ?? 'round-braided'}
                            onChange={e => {
                              const nextStyle = e.target.value as CordonStyleId;
                              const spec = CORDON_STYLE_LIST.find(c => c.id === nextStyle);
                              sim.updateGarmentFeature(feat.id, {
                                cordonStyle: nextStyle,
                                colorHex: spec?.defaultColorHex ?? feat.colorHex
                              });
                            }}
                            className={`h-5 px-1 rounded-xs border text-[9.5px] ${inputCls}`}
                          >
                            {CORDON_STYLE_LIST.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.shortLabel}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 flex-1 min-w-[100px] text-[9.5px] font-mono">
                            <span className={mutedCls}>Cinch</span>
                            <input
                              type="range"
                              min={70}
                              max={105}
                              step={1}
                              value={feat.cinchRatioPct ?? 100}
                              onChange={e =>
                                sim.updateGarmentFeature(feat.id, {
                                  cinchRatioPct: Number(e.target.value)
                                })
                              }
                              className="flex-1 h-1 accent-[#C2593F] cursor-pointer"
                            />
                            <span className="tabular-nums w-7">{feat.cinchRatioPct ?? 100}%</span>
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: 14 DECORATIVE & STRUCTURAL STITCHING STYLES + LENGTH/WIDTH + SEAM CONTROL */}
        {subTab === 'stitches' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1">
              {COUTURE_STITCH_STYLE_LIST.map(st => {
                const active = sim.activeStitchStyle === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    data-testid={`sim3d-craft-stitch-${st.id}`}
                    aria-pressed={active}
                    title={`${st.label} — ${st.description}`}
                    onClick={() => {
                      sim.setActiveStitchStyle(st.id as CoutureStitchStyleId);
                      sim.setActiveStitchColorHex(st.defaultColorHex);
                    }}
                    className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-medium cursor-pointer ${
                      active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                    }`}
                  >
                    {st.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Thread Color Swatches + Stitch Length & Stitch Width Live Physics Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <input
                  type="color"
                  aria-label="Stitch thread color"
                  data-testid="sim3d-craft-stitch-color"
                  value={sim.activeStitchColorHex}
                  onChange={e => sim.setActiveStitchColorHex(e.target.value)}
                  className="h-6 w-7 rounded-xs border border-neutral-500 cursor-pointer"
                />
                {['#D4A039', '#F4F1EA', '#1F2937', '#C2593F', '#0F766E', '#9A3412'].map(hex => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Thread swatch ${hex}`}
                    onClick={() => sim.setActiveStitchColorHex(hex)}
                    style={{ backgroundColor: hex }}
                    className={`w-4 h-4 rounded-xs border cursor-pointer ${
                      sim.activeStitchColorHex.toLowerCase() === hex.toLowerCase()
                        ? 'border-white ring-1 ring-[#C2593F]'
                        : 'border-neutral-500/60'
                    }`}
                  />
                ))}
              </div>

              <label className="inline-flex items-center gap-1 text-[9.5px] font-mono">
                <span className={mutedCls}>Length</span>
                <input
                  type="range"
                  data-testid="sim3d-craft-stitch-length"
                  min={2}
                  max={10}
                  step={0.5}
                  value={sim.activeStitchLengthMm}
                  onChange={e => sim.setActiveStitchLengthMm(Number(e.target.value))}
                  className="w-16 h-1 accent-[#C2593F] cursor-pointer"
                />
                <span className="tabular-nums w-9">{sim.activeStitchLengthMm.toFixed(1)}mm</span>
              </label>

              <label className="inline-flex items-center gap-1 text-[9.5px] font-mono">
                <span className={mutedCls}>Width</span>
                <input
                  type="range"
                  data-testid="sim3d-craft-stitch-width"
                  min={1.5}
                  max={12}
                  step={0.5}
                  value={sim.activeStitchWidthMm}
                  onChange={e => sim.setActiveStitchWidthMm(Number(e.target.value))}
                  className="w-16 h-1 accent-[#C2593F] cursor-pointer"
                />
                <span className="tabular-nums w-9">{sim.activeStitchWidthMm.toFixed(1)}mm</span>
              </label>
            </div>

            {/* Action Row: Apply to All Seams, Perimeter Stitch, Hem Stitch, Draw in 3D, CAD Seam Guides */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="sim3d-craft-stitch-all-seams"
                onClick={() => sim.applyStitchToAllSeams()}
                className="h-6 px-2.5 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Apply to All Seams ({doc.sewingLines.length})</span>
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-stitch-perimeter"
                disabled={!targetPiece}
                onClick={() => targetPiece && sim.applyStitchToPiecePerimeter(targetPiece.id)}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${tileIdleCls}`}
              >
                Stitch {targetPiece?.code ?? 'Panel'} Perimeter
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-add-stitchline"
                disabled={!targetPiece}
                onClick={quickAddStitchLine}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${tileIdleCls}`}
              >
                + Hem Stitch Line
              </button>
              <button
                type="button"
                onClick={() => sim.setStudioTool('stitch-line-3d')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
              >
                Draw in 3D
              </button>
              <button
                type="button"
                data-testid="sim3d-craft-toggle-seam-guides"
                aria-pressed={sim.sceneVisibility.showSeamLines}
                onClick={() => sim.toggleSceneFlag('showSeamLines')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ml-auto ${
                  sim.sceneVisibility.showSeamLines
                    ? 'bg-neutral-700 text-white border-neutral-600'
                    : tileIdleCls
                }`}
              >
                Seam Guides {sim.sceneVisibility.showSeamLines ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Active Stitch Lines & Styled Seams Live Editor */}
            {(internalLines.some(l => l.kind === 'stitch') || doc.sewingLines.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1 max-h-[96px] overflow-y-auto pr-1 pt-1 border-t border-neutral-500/20">
                {internalLines
                  .filter(l => l.kind === 'stitch')
                  .map(line => (
                    <div
                      key={line.id}
                      className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono flex items-center gap-1.5 ${inputCls}`}
                    >
                      <span className="truncate font-semibold">Line</span>
                      <select
                        aria-label={`Style for stitch line ${line.id}`}
                        value={line.stitchStyle ?? 'double-needle'}
                        onChange={e =>
                          sim.updateInternalLine(line.id, {
                            stitchStyle: e.target.value as CoutureStitchStyleId
                          })
                        }
                        className={`h-4.5 px-1 rounded-xs border text-[9px] flex-1 min-w-0 ${inputCls}`}
                      >
                        {COUTURE_STITCH_STYLE_LIST.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.shortLabel}
                          </option>
                        ))}
                      </select>
                      <input
                        type="color"
                        aria-label={`Color for stitch line ${line.id}`}
                        value={line.colorHex ?? '#D4A039'}
                        onChange={e =>
                          sim.updateInternalLine(line.id, { colorHex: e.target.value })
                        }
                        className="h-4 w-5 rounded-xs border border-neutral-500 cursor-pointer shrink-0"
                      />
                      <button
                        type="button"
                        aria-label={`Delete stitch line ${line.id}`}
                        onClick={() => sim.deleteInternalLine(line.id)}
                        className="text-rose-500 hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                {doc.sewingLines.slice(0, 8).map(seam => (
                  <div
                    key={seam.id}
                    className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono flex items-center gap-1.5 ${inputCls}`}
                  >
                    <span className="truncate max-w-[92px]" title={seam.label}>
                      {seam.label}
                    </span>
                    <select
                      aria-label={`Stitch style for seam ${seam.label}`}
                      value={seam.stitchStyle ?? ''}
                      onChange={e => {
                        const stitchStyle = (e.target.value || undefined) as
                          | CoutureStitchStyleId
                          | undefined;
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DSewingLine(prev, seam.id, {
                              stitchStyle,
                              stitchLengthMm: sim.activeStitchLengthMm,
                              stitchWidthMm: sim.activeStitchWidthMm
                            }),
                          { immediateSync: true }
                        );
                      }}
                      className={`h-4.5 px-1 rounded-xs border text-[9px] flex-1 min-w-0 ${inputCls}`}
                    >
                      <option value="">Default</option>
                      {COUTURE_STITCH_STYLE_LIST.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.shortLabel}
                        </option>
                      ))}
                    </select>
                    <input
                      type="color"
                      aria-label={`Thread color for seam ${seam.label}`}
                      value={seam.threadColorHex ?? sim.activeStitchColorHex}
                      onChange={e =>
                        sim.updatePattern2DDocument(
                          prev =>
                            updatePattern2DSewingLine(prev, seam.id, {
                              threadColorHex: e.target.value,
                              stitchStyle: seam.stitchStyle ?? sim.activeStitchStyle
                            }),
                          { immediateSync: true }
                        )
                      }
                      className="h-4 w-5 rounded-xs border border-neutral-500 cursor-pointer shrink-0"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 3: SEAM & EDGE FINISHING (OVERLOCK, SERGED FACING, HONG KONG, FRENCH, BLANKET) */}
        {subTab === 'edges' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1">
              {CRAFT_EDGE_PRESETS.map(p => {
                const active = sim.activeEdgeFinishPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`sim3d-craft-edge-${p.id}`}
                    aria-pressed={active}
                    onClick={() => applyEdgeFinishToBottomHem(p.id)}
                    className={`h-6 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer ${
                      active ? 'bg-emerald-700 text-white border-emerald-700' : tileIdleCls
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => sim.setStudioTool('edge-finish-3d')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ml-auto ${tileIdleCls}`}
              >
                Click Edge in 3D
              </button>
            </div>

            {doc.sewingLines.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-neutral-500/20">
                <span className={`text-[9.5px] font-mono uppercase ${mutedCls}`}>
                  All Seams ({doc.sewingLines.length}):
                </span>
                {(
                  [
                    'standard',
                    'french',
                    'flat-felled',
                    'hong-kong-bound',
                    'serged-facing',
                    'overlock-stretch',
                    'piped-welted'
                  ] satisfies readonly Pattern2DSeamType[]
                ).map(seamType => {
                  const spec = SEAM_TYPE_SPECS[seamType];
                  return (
                    <button
                      key={seamType}
                      type="button"
                      data-testid={`sim3d-craft-seamtype-${seamType}`}
                      title={spec.description}
                      onClick={() => {
                        sim.updatePattern2DDocument(
                          prev =>
                            prev.sewingLines.reduce(
                              (acc, s) => updatePattern2DSewingLine(acc, s.id, { seamType }),
                              prev
                            ),
                          { immediateSync: true }
                        );
                        sim.flashStudioNotice(`Set all seams to ${spec.label}`);
                      }}
                      className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-medium cursor-pointer ${tileIdleCls}`}
                    >
                      {spec.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 4: MULTI-FABRIC PARTS, PATCHWORK SPLITTER & CRAFT PARTS */}
        {subTab === 'parts' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Part fabric material"
                data-testid="sim3d-craft-part-fabric"
                value={sim.activePartFabricId}
                onChange={e => {
                  const fabricId = e.target.value;
                  sim.setActivePartFabricId(fabricId);
                  if (targetPiece) {
                    sim.setPieceMaterialOverride(targetPiece.id, {
                      fabricId,
                      colorHex: sim.activePartColorHex,
                      printFinish: sim.activePartPrintFinish
                    });
                  }
                }}
                className={`h-6 px-1.5 rounded-xs border text-[10px] max-w-[145px] ${inputCls}`}
              >
                {EXTENDED_SIMULATION_FABRICS.map(f => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Part textile print"
                data-testid="sim3d-craft-part-print"
                value={sim.activePartPrintFinish}
                onChange={e => {
                  const printFinish = e.target.value as TextilePrintFinishId;
                  sim.setActivePartPrintFinish(printFinish);
                  if (targetPiece) {
                    sim.setPieceMaterialOverride(targetPiece.id, {
                      fabricId: sim.activePartFabricId,
                      colorHex: sim.activePartColorHex,
                      printFinish
                    });
                  }
                }}
                className={`h-6 px-1.5 rounded-xs border text-[10px] ${inputCls}`}
              >
                {PRINT_FINISH_OPTIONS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <input
                type="color"
                aria-label="Part fabric color"
                value={sim.activePartColorHex}
                onChange={e => {
                  const colorHex = e.target.value;
                  sim.setActivePartColorHex(colorHex);
                  if (targetPiece) {
                    sim.setPieceMaterialOverride(targetPiece.id, {
                      fabricId: sim.activePartFabricId,
                      colorHex,
                      printFinish: sim.activePartPrintFinish
                    });
                  }
                }}
                className="h-6 w-7 rounded-xs border border-neutral-500 cursor-pointer"
              />

              <button
                type="button"
                data-testid="sim3d-craft-patchwork-2x2"
                disabled={!targetPiece}
                onClick={() => targetPiece && sim.splitPieceToPatchwork(targetPiece.id, 2, 2)}
                className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] disabled:opacity-40 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Grid3x3 className="w-3 h-3" />
                <span>Patchwork 2×2</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-craft-patchwork-3x2"
                disabled={!targetPiece}
                onClick={() => targetPiece && sim.splitPieceToPatchwork(targetPiece.id, 3, 2)}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${tileIdleCls}`}
              >
                3×2
              </button>

              <button
                type="button"
                onClick={() => sim.setStudioTool('fabric-part-3d')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
              >
                Paint Panel in 3D
              </button>
            </div>

            {/* Quick-Add Couture Garment Parts (Pocket, Collar, Cuff, Yoke, Patch) */}
            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-neutral-500/20">
              <span className={`text-[9.5px] font-mono uppercase ${mutedCls} mr-1`}>
                Add Garment Part:
              </span>
              {GARMENT_CRAFT_PART_LIST.map(part => (
                <button
                  key={part.id}
                  type="button"
                  data-testid={`sim3d-craft-add-part-${part.id}`}
                  title={part.description}
                  onClick={() =>
                    sim.addCraftPart(part.id, {
                      hostPieceId: targetPiece?.id
                    })
                  }
                  className={`h-6 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                >
                  <Plus className="w-2.5 h-2.5" />
                  <span>{part.shortLabel}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* SUB-TAB 5: ANATOMICAL CONTACT BANDS, ELASTIC, STEAM & LEGACY TRIMS */}
        {subTab === 'bands' && bandsAndTrimsSlot && (
          <div className="space-y-2">{bandsAndTrimsSlot}</div>
        )}
      </div>
    );
  }
);

CoutureCraftPanel.displayName = 'CoutureCraftPanel';
