/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Ruler, Scissors } from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import type { SimulationStudioTool } from './ports/simulation-ports';
import {
  EDGE_FINISH_PRESETS,
  applyPattern2DEdgeFinishPreset,
  getPieceLocalBoundsCm
} from './runtime/pattern-2d-cad-engine';
import { CORDON_STYLE_CATALOG } from './runtime/couture-craft-specs';
import { DEFAULT_TRANSFORM_3D } from './runtime/pattern-2d-booleans';
import { ThreeRendererAdapter } from './runtime/ThreeRendererAdapter';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import { SimulationSceneTree } from './SimulationSceneTree';
import { SimulationTransportHud } from './SimulationTransportHud';
import { CloStudioToolRail } from './CloStudioToolRail';
import { CloFitMapLegend, CloStudioBottomDock } from './CloStudioBottomDock';
import { Clo2DPatternEditor } from './Clo2DPatternEditor';
import { FitBenchmarksDrawer } from './FitBenchmarksDrawer';
import { SimulationSettingsModal } from './SimulationSettingsModal';
import { TextileLaboratoryDrawer } from './textile-lab/TextileLaboratoryDrawer';

export interface Simulation3DWorkspaceProps {
  readonly compactSplitMode?: boolean;
}

type SculptBrushTool =
  | 'push-cloth'
  | 'smooth-unfold'
  | 'pinch-fold'
  | 'steam'
  | 'elastic'
  | 'fold'
  | 'ruffle'
  | 'puff'
  | 'wet'
  | 'dart'
  | 'hem'
  | 'smock';

function isSculptBrushTool(tool: SimulationStudioTool): tool is SculptBrushTool {
  return (
    tool === 'push-cloth' ||
    tool === 'smooth-unfold' ||
    tool === 'pinch-fold' ||
    tool === 'steam' ||
    tool === 'elastic' ||
    tool === 'fold' ||
    tool === 'ruffle' ||
    tool === 'puff' ||
    tool === 'wet' ||
    tool === 'dart' ||
    tool === 'hem' ||
    tool === 'smock'
  );
}

function getBrushRingColor(tool: SimulationStudioTool): string {
  switch (tool) {
    case 'push-cloth':
      return '#10B981';
    case 'smooth-unfold':
      return '#0EA5E9';
    case 'pinch-fold':
      return '#D97706';
    case 'cut':
      return '#F43F5E';
    case 'cutout':
      return '#F43F5E';
    case 'paint':
      return '#D97706';
    case 'seam-draw':
      return '#D97706';
    case 'stamp':
      return '#9333EA';
    case 'chalk':
      return '#38BDF8';
    case 'ruffle':
      return '#D946EF';
    case 'puff':
      return '#F59E0B';
    case 'wet':
      return '#2563EB';
    case 'blower':
      return '#10B981';
    case 'cinch':
      return '#EAB308';
    case 'dart':
      return '#0D9488';
    case 'hem':
      return '#4F46E5';
    case 'smock':
      return '#7C3AED';
    case 'elastic':
      return '#0EA5E9';
    case 'fold':
      return '#F59E0B';
    default:
      return '#C2593F';
  }
}

/**
 * Patroner 3D Couture Creative Authoring & Deep Physics Studio.
 */
export const Simulation3DWorkspace: React.FC<Simulation3DWorkspaceProps> = React.memo(
  ({ compactSplitMode = false }) => {
    const { currentSpec, workspaceBundle } = useProjectWorkspace();
    const {
      activeTool,
      selectedPieceId,
      selectEntity,
      setEnvironment
    } = useViewportInteraction();
    const sim = useSimulationRuntime();

    const canvasHostRef = useRef<HTMLDivElement | null>(null);
    const adapterRef = useRef<ThreeRendererAdapter | null>(null);
    const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

    const grabAnchorRef = useRef<{
      vertexIndex: number;
      worldPoint: readonly [number, number, number];
    } | null>(null);
    const skinPokeActiveRef = useRef(false);
    const skinPokeLastWorldRef = useRef<readonly [number, number, number] | null>(null);

    const brushingToolRef = useRef<SculptBrushTool | null>(null);
    const paintingActiveRef = useRef(false);
    const prevPaintUvRef = useRef<readonly [number, number] | null>(null);
    const prevPaintMirrorUvRef = useRef<readonly [number, number] | null>(null);

    const seamDrawingActiveRef = useRef(false);
    const prevSeamUvRef = useRef<readonly [number, number] | null>(null);
    const prevSeamMirrorUvRef = useRef<readonly [number, number] | null>(null);

    const cutStartWorldRef = useRef<readonly [number, number, number] | null>(null);
    const cutLastWorldRef = useRef<readonly [number, number, number] | null>(null);

    const chalkVertsRef = useRef<number[] | null>(null);

    const blowerActiveRef = useRef(false);
    const blowerLastWorldRef = useRef<readonly [number, number, number] | null>(null);
    const blowerPlaneAnchorRef = useRef<readonly [number, number, number]>([0, 0.92, 0.14]);

    const cinchDraggingRef = useRef(false);

    const transformDragRef = useRef<{
      readonly mode: 'move-3d' | 'scale-3d' | 'rotate-3d';
      readonly pieceId: string;
      readonly startClientX: number;
      readonly startClientY: number;
      readonly baseOffsetX: number;
      readonly baseOffsetY: number;
      readonly baseOffsetZ: number;
      readonly baseScaleX: number;
      readonly baseScaleY: number;
      readonly baseRotXDeg: number;
      readonly baseRotYDeg: number;
      readonly baseRotZDeg: number;
      moved: boolean;
    } | null>(null);
    const pending3DBooleanPieceARef = useRef<string | null>(null);

    const lastHoverPreviewMsRef = useRef(0);
    const [mountError, setMountError] = useState<string | null>(null);

    const isCadSupported = workspaceBundle.isCadSupported && workspaceBundle.pieces.length > 0;
    const effectiveTool = activeTool === 'cloth-pin' ? 'pin' : sim.studioTool;

    useEffect(() => {
      const host = canvasHostRef.current;
      if (!host || !isCadSupported) return;

      let active = true;
      const adapter = new ThreeRendererAdapter();
      adapterRef.current = adapter;

      void adapter.mount(host).then(report => {
        if (!active) {
          adapter.dispose();
          return;
        }
        sim.setRendererCapabilities(report);
        if (report.backend === 'fallback-unavailable') {
          setMountError(report.fallbackReason ?? 'WebGL2 renderer unavailable');
          return;
        }
        setMountError(null);
        sim.attachRenderer(adapter);
      });

      const ro = new ResizeObserver(entries => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            adapter.resize(width, height);
          }
        }
      });
      ro.observe(host);

      return () => {
        active = false;
        ro.disconnect();
        sim.attachRenderer(null);
        adapter.dispose();
        adapterRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCadSupported]);

    useEffect(() => {
      adapterRef.current?.setSelectedPieceId(selectedPieceId);
    }, [selectedPieceId]);

    useEffect(() => {
      adapterRef.current?.setCutPreviewLine(null);
      adapterRef.current?.setBrushPreview(null);
      pending3DBooleanPieceARef.current = null;
      sim.setPending3DSewPieceId(null);
      sim.setPending3DLineStart(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [effectiveTool]);

    // Full Creative Studio Keyboard Shortcuts
    useEffect(() => {
      if (compactSplitMode) return;
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            Boolean(target.closest('[data-testid="clo-2d-pattern-editor"]')))
        ) {
          return;
        }
        if (sim.settingsMenuOpen) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === ' ') {
          e.preventDefault();
          sim.togglePlayPause();
        } else if (k === 'r') {
          sim.resetSimulation();
        } else if (k === 'v') {
          sim.setStudioTool('select');
        } else if (k === 'g') {
          sim.setStudioTool('grab');
        } else if (k === 'x') {
          sim.setStudioTool('cut');
        } else if (k === 'z') {
          sim.setStudioTool('cutout');
        } else if (k === 'd') {
          sim.setStudioTool('paint');
        } else if (k === '1') {
          sim.setStudioTool('seam-draw');
        } else if (k === '2') {
          sim.setStudioTool('stamp');
        } else if (k === '3') {
          sim.setStudioTool('push-cloth');
        } else if (k === '4') {
          sim.setStudioTool('smooth-unfold');
        } else if (k === '5') {
          sim.setStudioTool('pinch-fold');
        } else if (k === 'l') {
          sim.setStudioTool('chalk');
        } else if (k === 'j') {
          sim.setStudioTool('ruffle');
        } else if (k === 'u') {
          sim.setStudioTool('puff');
        } else if (k === 'i') {
          sim.setStudioTool('wet');
        } else if (k === 'n') {
          sim.setStudioTool('cinch');
        } else if (k === 'o') {
          sim.setStudioTool('blower');
        } else if (k === 'h') {
          sim.setStudioTool('dart');
        } else if (k === 'y') {
          sim.setStudioTool('hem');
        } else if (k === 'q') {
          sim.setStudioTool('smock');
        } else if (k === 'p') {
          sim.setStudioTool('pin');
        } else if (k === 't') {
          sim.setStudioTool('tack');
        } else if (k === 's') {
          sim.setStudioTool('steam');
        } else if (k === 'e') {
          sim.setStudioTool('elastic');
        } else if (k === 'c') {
          sim.setStudioTool('fold');
        } else if (k === 'b') {
          sim.setStudioTool('trim');
        } else if (k === 'm') {
          sim.setStudioTool('measure');
        } else if (k === 'a') {
          sim.explodePanelsToArrangement();
        } else if (k === 'k') {
          sim.toggleStrengthen();
        } else if (k === 'f') {
          sim.toggleFrozen();
        } else if (k === 'w') {
          sim.toggleWalkCycle();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [compactSplitMode, sim]);

    const applySculptBrushAtWorldPoint = (
      tool: SculptBrushTool,
      worldPoint: readonly [number, number, number],
      shiftKey: boolean,
      surfaceNormal?: readonly [number, number, number]
    ) => {
      const r = sim.brushRadiusM;
      const mirror = sim.symmetryMirror;
      if (tool === 'push-cloth') {
        const dirSign = (sim.pushDirection === 'out' ? 1 : -1) * (shiftKey ? -1 : 1);
        sim.applyPushBrushStroke({
          center: worldPoint,
          normal: surfaceNormal ?? [0, 0, 1],
          radiusM: r,
          strengthM: dirSign * (0.012 + sim.sculptStrength * 0.026),
          mirrorX: mirror
        });
      } else if (tool === 'smooth-unfold') {
        sim.applySmoothUnfoldStroke({
          center: worldPoint,
          radiusM: r,
          strength: 0.25 + sim.sculptStrength * 0.6,
          liftOutM: 0.004 + sim.sculptStrength * 0.006,
          mirrorX: mirror
        });
      } else if (tool === 'pinch-fold') {
        sim.applyPinchFoldStroke({
          center: worldPoint,
          radiusM: r,
          strength: (shiftKey ? -1 : 1) * (0.18 + sim.sculptStrength * 0.34),
          mirrorX: mirror
        });
      } else if (tool === 'steam') {
        sim.applySteamStroke({
          center: worldPoint,
          radiusM: r,
          shrinkageDelta: (shiftKey ? -1 : 1) * sim.steamShrinkPct * 0.0035,
          smoothStrength: 0.28
        });
      } else if (tool === 'elastic') {
        sim.applyElasticStroke({
          center: worldPoint,
          radiusM: r,
          ratio: sim.elasticRatio
        });
      } else if (tool === 'fold') {
        sim.applyFoldStroke({
          center: worldPoint,
          radiusM: r,
          strength: shiftKey ? -sim.foldStrength : sim.foldStrength
        });
      } else if (tool === 'ruffle') {
        sim.applyRuffleStroke({
          center: worldPoint,
          radiusM: r,
          growthRatio: sim.ruffleGrowth,
          mirrorX: mirror
        });
      } else if (tool === 'puff') {
        sim.applyPuffStroke({
          center: worldPoint,
          radiusM: r,
          pressureDelta: (shiftKey ? -1 : 1) * sim.puffDelta,
          mirrorX: mirror
        });
      } else if (tool === 'wet') {
        sim.applyWetStroke({
          center: worldPoint,
          radiusM: r,
          wetnessDelta: shiftKey ? -0.45 : 0.45,
          mirrorX: mirror
        });
      } else if (tool === 'dart') {
        sim.applyDartStroke({
          center: worldPoint,
          radiusM: r,
          depth: sim.dartDepth,
          mirrorX: mirror
        });
      } else if (tool === 'hem') {
        sim.applyHemSculptStroke({
          center: worldPoint,
          radiusM: r,
          deltaY: shiftKey ? -sim.hemSculptDelta : sim.hemSculptDelta,
          mirrorX: mirror
        });
      } else if (tool === 'smock') {
        sim.applySmockStroke({
          center: worldPoint,
          radiusM: r,
          intensity: 0.72,
          pattern: sim.smockPattern,
          mirrorX: mirror
        });
      }
    };

    const paintAtUv = (uv: readonly [number, number]) => {
      const radiusPx = Math.max(8, Math.round(sim.brushRadiusM * 260));
      sim.applyPaintUvStroke({
        uv,
        prevUv: prevPaintUvRef.current ?? undefined,
        radiusPx,
        colorHex: sim.paintColorHex,
        mode: sim.paintMode,
        opacity: sim.paintMode === 'splatter' ? 0.85 : 0.92
      });
      prevPaintUvRef.current = uv;

      if (sim.symmetryMirror) {
        const mirrorUv: readonly [number, number] = [1 - uv[0], uv[1]];
        sim.applyPaintUvStroke({
          uv: mirrorUv,
          prevUv: prevPaintMirrorUvRef.current ?? undefined,
          radiusPx,
          colorHex: sim.paintColorHex,
          mode: sim.paintMode,
          opacity: sim.paintMode === 'splatter' ? 0.85 : 0.92
        });
        prevPaintMirrorUvRef.current = mirrorUv;
      }
    };

    const drawSeamAtUv = (uv: readonly [number, number]) => {
      const widthPx = Math.max(3, Math.round(sim.brushRadiusM * 75));
      sim.applySeamUvStroke({
        uv,
        prevUv: prevSeamUvRef.current ?? undefined,
        style: sim.seamDrawStyle,
        colorHex: sim.seamDrawColorHex,
        widthPx
      });
      prevSeamUvRef.current = uv;

      if (sim.symmetryMirror) {
        const mirrorUv: readonly [number, number] = [1 - uv[0], uv[1]];
        sim.applySeamUvStroke({
          uv: mirrorUv,
          prevUv: prevSeamMirrorUvRef.current ?? undefined,
          style: sim.seamDrawStyle,
          colorHex: sim.seamDrawColorHex,
          widthPx
        });
        prevSeamMirrorUvRef.current = mirrorUv;
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
      if (e.button !== 0) return;

      // 0. 3D TRANSFORM TOOLS (Move / Scale / Rotate Panel in 3D with live gizmo)
      if (
        effectiveTool === 'move-3d' ||
        effectiveTool === 'scale-3d' ||
        effectiveTool === 'rotate-3d'
      ) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        const targetPieceId =
          (hit && hit.hitType === 'garment-panel' && hit.pieceId) ||
          sim.selectedPieceId3D ||
          sim.pattern2DDocument.pieces[0]?.id;
        if (targetPieceId && hit && hit.hitType === 'garment-panel') {
          const piece = sim.pattern2DDocument.pieces.find(p => p.id === targetPieceId);
          if (piece) {
            sim.setSelectedPieceId3D(piece.id);
            const t = piece.transform3D ?? DEFAULT_TRANSFORM_3D;
            sim.beginPatternHistoryBatch(
              effectiveTool === 'move-3d'
                ? 'Move Panel 3D'
                : effectiveTool === 'scale-3d'
                  ? 'Scale Panel 3D'
                  : 'Rotate Panel 3D'
            );
            e.currentTarget.setPointerCapture(e.pointerId);
            adapterRef.current?.setOrbitEnabled(false);
            transformDragRef.current = {
              mode: effectiveTool,
              pieceId: piece.id,
              startClientX: e.clientX,
              startClientY: e.clientY,
              baseOffsetX: t.offsetX,
              baseOffsetY: t.offsetY,
              baseOffsetZ: t.offsetZ,
              baseScaleX: t.scaleX,
              baseScaleY: t.scaleY,
              baseRotXDeg: t.rotXDeg,
              baseRotYDeg: t.rotYDeg,
              baseRotZDeg: t.rotZDeg,
              moved: false
            };
            return;
          }
        }
        return;
      }

      // 1. GRAB CLOTH (or interactive soft-body poke & reactive skin flush on bare avatar skin!)
      if (effectiveTool === 'grab') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          grabAnchorRef.current = {
            vertexIndex: hit.vertexIndex,
            worldPoint: hit.worldPoint
          };
          sim.setGrabHandle({
            vertexIndex: hit.vertexIndex,
            targetPos: hit.worldPoint,
            radiusM: Math.max(0.0005, sim.brushRadiusM),
            intensity: sim.grabIntensity
          });
        } else if (hit && hit.hitType === 'avatar-zone') {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          skinPokeActiveRef.current = true;
          skinPokeLastWorldRef.current = hit.worldPoint;
          const pokeR = Math.max(0.002, Math.min(0.078, sim.brushRadiusM * 0.45));
          adapterRef.current?.applySkinPoke(hit.worldPoint, {
            pressureNorm: Math.min(1.5, Math.max(0.65, sim.grabIntensity * 1.15)),
            radiusM: pokeR,
            isDragTrail: false
          });
          adapterRef.current?.setBrushPreview(hit.worldPoint, Math.max(0.004, pokeR), '#E11D48');
        }
        return;
      }

      // 2. 3D SCISSOR / SLASH CUT
      if (effectiveTool === 'cut') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && (hit.hitType === 'garment-panel' || hit.hitType === 'avatar-zone')) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          cutStartWorldRef.current = hit.worldPoint;
          cutLastWorldRef.current = hit.worldPoint;
          adapterRef.current?.setCutPreviewLine(hit.worldPoint, hit.worldPoint);
        }
        return;
      }

      // 2B. 3D COUTURE CUTOUT / APERTURE PUNCH
      if (effectiveTool === 'cutout') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel') {
          sim.applyCutoutStroke({
            center: hit.worldPoint,
            radiusM: Math.max(0.008, sim.brushRadiusM * 0.65),
            shape: sim.cutoutShape,
            mirrorX: sim.symmetryMirror
          });
        }
        return;
      }

      // 3. 3D UV TEXTILE PAINTING
      if (effectiveTool === 'paint') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.uv) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          paintingActiveRef.current = true;
          prevPaintUvRef.current = null;
          prevPaintMirrorUvRef.current = null;
          paintAtUv(hit.uv);
        }
        return;
      }

      // 3B. 3D SEAM / PIPING / EMBROIDERY LINE CREATOR
      if (effectiveTool === 'seam-draw') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.uv) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          seamDrawingActiveRef.current = true;
          prevSeamUvRef.current = null;
          prevSeamMirrorUvRef.current = null;
          drawSeamAtUv(hit.uv);
        }
        return;
      }

      // 3C. 3D MOTIF & CUSTOM ARTWORK STAMP
      if (effectiveTool === 'stamp') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.uv) {
          const sizePx = Math.max(36, Math.round(sim.brushRadiusM * 780));
          sim.applyMotifUvStamp({
            uv: hit.uv,
            motif: sim.stampMotif,
            colorHex: sim.stampColorHex,
            sizePx,
            rotationDeg: sim.stampRotationDeg
          });
          if (sim.symmetryMirror) {
            sim.applyMotifUvStamp({
              uv: [1 - hit.uv[0], hit.uv[1]],
              motif: sim.stampMotif,
              colorHex: sim.stampColorHex,
              sizePx,
              rotationDeg: -sim.stampRotationDeg
            });
          }
        }
        return;
      }

      // 4. 3D TAILOR'S CHALK STYLE LINE
      if (effectiveTool === 'chalk') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          chalkVertsRef.current = [hit.vertexIndex];
        }
        return;
      }

      // 5. 3D WIND BLOWER / VORTEX WAND
      if (effectiveTool === 'blower') {
        e.currentTarget.setPointerCapture(e.pointerId);
        adapterRef.current?.setOrbitEnabled(false);
        blowerActiveRef.current = true;
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        const anchor = hit ? hit.worldPoint : blowerPlaneAnchorRef.current;
        blowerPlaneAnchorRef.current = anchor;
        const projected =
          adapterRef.current?.projectClientToDragPlane(e.clientX, e.clientY, anchor) ?? anchor;
        blowerLastWorldRef.current = projected;
        sim.applyBlowerPulse({
          center: projected,
          direction: [0.3, 0.25, -0.9],
          radiusM: Math.max(0.24, sim.brushRadiusM * 2.3),
          strength: 16,
          vortex: sim.blowerVortex
        });
        return;
      }

      // 6. 3D CINCH / CORSET BELT LASSO
      if (effectiveTool === 'cinch') {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && (hit.hitType === 'garment-panel' || hit.hitType === 'avatar-zone')) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          cinchDraggingRef.current = true;
          sim.addCinchBeltAtY(hit.worldPoint[1]);
        }
        return;
      }

      // 7. 3D SCULPT / PHYSICS BRUSHES (Push/Lift, Smooth/Unfold, Pinch, Ruffle, Puff, Wet, Elastic, Fold, Steam)
      if (isSculptBrushTool(effectiveTool)) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel') {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          brushingToolRef.current = effectiveTool;
          applySculptBrushAtWorldPoint(effectiveTool, hit.worldPoint, e.shiftKey, hit.normal);
        } else if (effectiveTool === 'push-cloth' && hit && hit.hitType === 'avatar-zone') {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          skinPokeActiveRef.current = true;
          skinPokeLastWorldRef.current = hit.worldPoint;
          adapterRef.current?.applySkinPoke(hit.worldPoint, {
            pressureNorm: Math.min(1.5, 0.7 + sim.sculptStrength * 0.75),
            radiusM: Math.max(0.036, Math.min(0.078, sim.brushRadiusM * 0.44)),
            isDragTrail: false
          });
          adapterRef.current?.setBrushPreview(hit.worldPoint, 0.042, '#E11D48');
        }
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      // 0. 3D TRANSFORM DRAG (Move / Scale / Rotate)
      if (transformDragRef.current) {
        const d = transformDragRef.current;
        const dxPx = e.clientX - d.startClientX;
        const dyPx = e.clientY - d.startClientY;
        if (Math.hypot(dxPx, dyPx) > 3) {
          d.moved = true;
        }
        if (d.mode === 'move-3d') {
          const stepM = 0.0022;
          sim.transformPiece3D(
            d.pieceId,
            e.shiftKey
              ? {
                  offsetX: d.baseOffsetX + dxPx * stepM,
                  offsetZ: d.baseOffsetZ + dyPx * stepM
                }
              : {
                  offsetX: d.baseOffsetX + dxPx * stepM,
                  offsetY: d.baseOffsetY - dyPx * stepM
                },
            { skipHistory: true, immediateSync: false }
          );
        } else if (d.mode === 'scale-3d') {
          const factorX = Math.max(0.45, Math.min(2.2, d.baseScaleX + dxPx * 0.004));
          const factorY = e.shiftKey
            ? factorX
            : Math.max(0.45, Math.min(2.2, d.baseScaleY - dyPx * 0.004));
          sim.transformPiece3D(
            d.pieceId,
            { scaleX: Number(factorX.toFixed(3)), scaleY: Number(factorY.toFixed(3)) },
            { skipHistory: true, immediateSync: false }
          );
        } else if (d.mode === 'rotate-3d') {
          sim.transformPiece3D(
            d.pieceId,
            e.shiftKey
              ? { rotZDeg: Math.round(d.baseRotZDeg + dxPx * 0.6) }
              : {
                  rotYDeg: Math.round(d.baseRotYDeg + dxPx * 0.6),
                  rotXDeg: Math.round(d.baseRotXDeg + dyPx * 0.45)
                },
            { skipHistory: true, immediateSync: false }
          );
        }
        return;
      }

      // 1. GRAB
      if (grabAnchorRef.current) {
        const projected = adapterRef.current?.projectClientToDragPlane(
          e.clientX,
          e.clientY,
          grabAnchorRef.current.worldPoint
        );
        if (projected) {
          sim.setGrabHandle({
            vertexIndex: grabAnchorRef.current.vertexIndex,
            targetPos: projected,
            radiusM: Math.max(0.0005, sim.brushRadiusM),
            intensity: sim.grabIntensity
          });
        }
        return;
      }

      // 1B. DIRECT SOFT-BODY SKIN POKE & HEMODYNAMIC FLUSH DRAG TRAIL
      if (skinPokeActiveRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'avatar-zone') {
          const prev = skinPokeLastWorldRef.current;
          const distM = prev
            ? Math.hypot(
                hit.worldPoint[0] - prev[0],
                hit.worldPoint[1] - prev[1],
                hit.worldPoint[2] - prev[2]
              )
            : 1;
          const pokeR = Math.max(0.002, Math.min(0.075, sim.brushRadiusM * 0.45));
          if (distM >= Math.min(0.008, Math.max(0.0015, pokeR * 0.4))) {
            skinPokeLastWorldRef.current = hit.worldPoint;
            adapterRef.current?.applySkinPoke(hit.worldPoint, {
              pressureNorm: Math.min(1.45, Math.max(0.65, sim.grabIntensity * 1.1)),
              radiusM: pokeR,
              isDragTrail: true
            });
          }
          adapterRef.current?.setBrushPreview(hit.worldPoint, Math.max(0.004, pokeR), '#E11D48');
        }
        return;
      }

      // 2. SCISSOR CUT LASER LINE + INCREMENTAL SLICE
      if (cutStartWorldRef.current && cutLastWorldRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        const endPt =
          hit && hit.hitType === 'garment-panel'
            ? hit.worldPoint
            : adapterRef.current?.projectClientToDragPlane(
                e.clientX,
                e.clientY,
                cutLastWorldRef.current
              );
        if (endPt) {
          adapterRef.current?.setCutPreviewLine(cutStartWorldRef.current, endPt);
          const segDist = Math.hypot(
            endPt[0] - cutLastWorldRef.current[0],
            endPt[1] - cutLastWorldRef.current[1],
            endPt[2] - cutLastWorldRef.current[2]
          );
          if (segDist >= 0.03) {
            sim.applyCutStroke({
              start: cutLastWorldRef.current,
              end: endPt,
              radiusM: Math.max(0.016, sim.brushRadiusM * 0.16),
              mirrorX: sim.symmetryMirror,
              mode: sim.cutMode
            });
            cutLastWorldRef.current = endPt;
          }
        }
        return;
      }

      // 3. PAINT
      if (paintingActiveRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.uv) {
          paintAtUv(hit.uv);
          adapterRef.current?.setBrushPreview(
            hit.worldPoint,
            Math.max(0.03, sim.brushRadiusM * 0.5),
            sim.paintColorHex
          );
        }
        return;
      }

      // 3B. SEAM / PIPING / EMBROIDERY LINE
      if (seamDrawingActiveRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.uv) {
          drawSeamAtUv(hit.uv);
          adapterRef.current?.setBrushPreview(hit.worldPoint, 0.025, sim.seamDrawColorHex);
        }
        return;
      }

      // 4. CHALK
      if (chalkVertsRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
          const arr = chalkVertsRef.current;
          if (arr[arr.length - 1] !== hit.vertexIndex) {
            arr.push(hit.vertexIndex);
            if (sim.latestFrame) {
              adapterRef.current?.setChalkStrokes(
                [
                  ...sim.chalkStrokes,
                  { id: 'draft', colorHex: sim.chalkColorHex, vertexIndices: arr }
                ],
                sim.latestFrame.positions
              );
            }
          }
        }
        return;
      }

      // 5. BLOWER WAND
      if (blowerActiveRef.current && blowerLastWorldRef.current) {
        const projected = adapterRef.current?.projectClientToDragPlane(
          e.clientX,
          e.clientY,
          blowerPlaneAnchorRef.current
        );
        if (projected) {
          const dx = projected[0] - blowerLastWorldRef.current[0];
          const dy = projected[1] - blowerLastWorldRef.current[1];
          const dz = projected[2] - blowerLastWorldRef.current[2];
          const len = Math.hypot(dx, dy, dz);
          const dir: readonly [number, number, number] =
            len > 0.004 ? [dx / len, dy / len + 0.25, dz / len - 0.3] : [0, 0.25, -0.9];
          sim.applyBlowerPulse({
            center: projected,
            direction: dir,
            radiusM: Math.max(0.24, sim.brushRadiusM * 2.3),
            strength: Math.min(24, 12 + len * 140),
            vortex: sim.blowerVortex
          });
          adapterRef.current?.setBrushPreview(
            projected,
            Math.max(0.14, sim.brushRadiusM * 1.4),
            '#10B981'
          );
          blowerLastWorldRef.current = projected;
        }
        return;
      }

      // 6. CINCH DRAG
      if (cinchDraggingRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && (hit.hitType === 'garment-panel' || hit.hitType === 'avatar-zone')) {
          sim.addCinchBeltAtY(hit.worldPoint[1]);
        }
        return;
      }

      // 7. SCULPT BRUSHES
      if (brushingToolRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel') {
          applySculptBrushAtWorldPoint(brushingToolRef.current, hit.worldPoint, e.shiftKey, hit.normal);
          adapterRef.current?.setBrushPreview(
            hit.worldPoint,
            sim.brushRadiusM,
            getBrushRingColor(brushingToolRef.current)
          );
        }
        return;
      }

      // Throttled 3D cursor halo preview ring when hovering with any brush/creative tool
      if (
        effectiveTool === 'grab' ||
        isSculptBrushTool(effectiveTool) ||
        effectiveTool === 'paint' ||
        effectiveTool === 'seam-draw' ||
        effectiveTool === 'stamp' ||
        effectiveTool === 'cut' ||
        effectiveTool === 'cutout' ||
        effectiveTool === 'chalk' ||
        effectiveTool === 'blower'
      ) {
        const now = performance.now();
        if (now - lastHoverPreviewMsRef.current > 40) {
          lastHoverPreviewMsRef.current = now;
          const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
          if (hit && hit.hitType === 'garment-panel') {
            adapterRef.current?.setBrushPreview(
              hit.worldPoint,
              effectiveTool === 'cut' || effectiveTool === 'chalk' || effectiveTool === 'seam-draw'
                ? 0.035
                : effectiveTool === 'cutout'
                  ? Math.max(0.008, sim.brushRadiusM * 0.65)
                  : effectiveTool === 'paint' || effectiveTool === 'stamp'
                    ? Math.max(0.008, sim.brushRadiusM * 0.5)
                    : Math.max(0.0025, sim.brushRadiusM),
              effectiveTool === 'paint'
                ? sim.paintColorHex
                : effectiveTool === 'seam-draw'
                  ? sim.seamDrawColorHex
                  : effectiveTool === 'stamp'
                    ? sim.stampColorHex
                    : getBrushRingColor(effectiveTool)
            );
          } else {
            adapterRef.current?.setBrushPreview(null);
          }
        }
      }
    };

    const handlePointerLeave = () => {
      adapterRef.current?.setBrushPreview(null);
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const releaseCaptureAndOrbit = () => {
        adapterRef.current?.setOrbitEnabled(true);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        pointerDownPosRef.current = null;
      };

      if (transformDragRef.current) {
        const drag = transformDragRef.current;
        transformDragRef.current = null;
        releaseCaptureAndOrbit();
        if (drag.moved) {
          void sim.syncPattern2DTo3D();
        }
        return;
      }

      if (grabAnchorRef.current) {
        grabAnchorRef.current = null;
        sim.setGrabHandle(null);
        releaseCaptureAndOrbit();
        return;
      }

      if (skinPokeActiveRef.current) {
        skinPokeActiveRef.current = false;
        skinPokeLastWorldRef.current = null;
        adapterRef.current?.setBrushPreview(null);
        releaseCaptureAndOrbit();
        return;
      }

      if (cutStartWorldRef.current && cutLastWorldRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        const endPt =
          hit && hit.hitType === 'garment-panel'
            ? hit.worldPoint
            : adapterRef.current?.projectClientToDragPlane(
                e.clientX,
                e.clientY,
                cutLastWorldRef.current
              ) ?? cutLastWorldRef.current;
        sim.applyCutStroke({
          start: cutLastWorldRef.current,
          end: endPt,
          radiusM: Math.max(0.018, sim.brushRadiusM * 0.18),
          mirrorX: sim.symmetryMirror,
          mode: sim.cutMode
        });
        cutStartWorldRef.current = null;
        cutLastWorldRef.current = null;
        adapterRef.current?.setCutPreviewLine(null);
        releaseCaptureAndOrbit();
        return;
      }

      if (paintingActiveRef.current) {
        paintingActiveRef.current = false;
        prevPaintUvRef.current = null;
        prevPaintMirrorUvRef.current = null;
        releaseCaptureAndOrbit();
        return;
      }

      if (seamDrawingActiveRef.current) {
        seamDrawingActiveRef.current = false;
        prevSeamUvRef.current = null;
        prevSeamMirrorUvRef.current = null;
        releaseCaptureAndOrbit();
        return;
      }

      if (chalkVertsRef.current) {
        const verts = chalkVertsRef.current;
        chalkVertsRef.current = null;
        if (verts.length >= 2) {
          sim.addChalkStroke(verts);
        }
        releaseCaptureAndOrbit();
        return;
      }

      if (blowerActiveRef.current) {
        blowerActiveRef.current = false;
        blowerLastWorldRef.current = null;
        adapterRef.current?.setBrushPreview(null);
        releaseCaptureAndOrbit();
        return;
      }

      if (cinchDraggingRef.current) {
        cinchDraggingRef.current = false;
        releaseCaptureAndOrbit();
        return;
      }

      if (brushingToolRef.current) {
        brushingToolRef.current = null;
        releaseCaptureAndOrbit();
        return;
      }

      const down = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (!down) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (dist > 5) return;

      const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
      if (!hit) return;

      if (effectiveTool === 'pin' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        const label = `Pin #${sim.pins.length + 1} (${hit.pieceCode ?? 'P1'})`;
        sim.addPin({
          vertexIndex: hit.vertexIndex,
          pieceId: hit.pieceId ?? 'panel-1',
          position: hit.worldPoint,
          label
        });
        selectEntity({
          kind: 'simulation-pin',
          id: `pin-v-${hit.vertexIndex}`,
          pinId: `pin-v-${hit.vertexIndex}`,
          pieceId: hit.pieceId,
          vertexIndex: hit.vertexIndex,
          label
        });
        return;
      }

      if (effectiveTool === 'tack' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        sim.handleTackVertexClick(hit.vertexIndex, hit.pieceCode);
        return;
      }

      if (effectiveTool === 'trim' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        sim.addTrimAtVertex(hit.vertexIndex, hit.pieceId);
        return;
      }

      if (effectiveTool === 'measure' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        sim.handleMeasureVertexClick(hit.vertexIndex);
        return;
      }

      // 3D CAD: Create Parametric Form directly on avatar/garment surface
      if (effectiveTool === 'create-form-3d') {
        const [wx, wy, wz] = hit.worldPoint;
        const azDeg = Math.round((Math.atan2(wx, wz) * 180) / Math.PI);
        const heightM = Math.max(0.45, Math.min(1.55, wy));
        const newId = sim.createFormPiece(sim.activeFormPreset, {
          customAzimuthDeg: azDeg,
          customHeightM: heightM
        });
        sim.setSelectedPieceId3D(newId);
        return;
      }

      // 3D CAD: 2-Panel Boolean Operation (Union / Subtract / Intersect)
      if (effectiveTool === 'boolean-3d' && hit.hitType === 'garment-panel' && hit.pieceId) {
        sim.setSelectedPieceId3D(hit.pieceId);
        if (!pending3DBooleanPieceARef.current) {
          pending3DBooleanPieceARef.current = hit.pieceId;
          sim.flashStudioNotice(
            `Boolean Base "${hit.panelName ?? hit.pieceId}" selected — click 2nd panel to ${sim.activeBooleanOp}`
          );
        } else if (pending3DBooleanPieceARef.current === hit.pieceId) {
          pending3DBooleanPieceARef.current = null;
          sim.flashStudioNotice('Boolean selection cleared');
        } else {
          const baseId = pending3DBooleanPieceARef.current;
          pending3DBooleanPieceARef.current = null;
          sim.runBooleanOperation(baseId, hit.pieceId, sim.activeBooleanOp);
        }
        return;
      }

      // 3D CAD: 2-Panel Click-to-Sew Seam Line
      if (effectiveTool === 'sew-3d' && hit.hitType === 'garment-panel' && hit.pieceId) {
        sim.setSelectedPieceId3D(hit.pieceId);
        if (!sim.pending3DSewPieceId) {
          sim.setPending3DSewPieceId(hit.pieceId);
          sim.flashStudioNotice(
            `3D Sew: Panel A "${hit.panelName ?? hit.pieceId}" locked — click Panel B to stitch`
          );
        } else if (sim.pending3DSewPieceId === hit.pieceId) {
          sim.setPending3DSewPieceId(null);
          sim.flashStudioNotice('3D Sew selection cleared');
        } else {
          const pieceA = sim.pattern2DDocument.pieces.find(p => p.id === sim.pending3DSewPieceId);
          const pieceB = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
          if (pieceA && pieceB) {
            const edgeA = Math.min(1, Math.max(0, pieceA.vertices.length - 1));
            const edgeB = Math.min(3, Math.max(0, pieceB.vertices.length - 1));
            sim.addSewingBetweenPieces(pieceA.id, edgeA, pieceB.id, edgeB);
          }
          sim.setPending3DSewPieceId(null);
        }
        return;
      }

      // 3D CAD: 2-Click Internal Fold / Crease Line OR Internal Stitch Line (mapped via UV -> exact 2D cm)
      if (
        (effectiveTool === 'fold-line-3d' || effectiveTool === 'stitch-line-3d') &&
        hit.hitType === 'garment-panel' &&
        hit.pieceId &&
        hit.uv
      ) {
        const piece = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
        if (piece) {
          const bounds = getPieceLocalBoundsCm(piece);
          const localX = bounds.minX + hit.uv[0] * bounds.width;
          const localY = bounds.minY + (1 - hit.uv[1]) * bounds.height;
          if (!sim.pending3DLineStart || sim.pending3DLineStart.pieceId !== piece.id) {
            sim.setPending3DLineStart({
              pieceId: piece.id,
              localX,
              localY,
              worldPoint: hit.worldPoint
            });
            sim.flashStudioNotice(
              `${effectiveTool === 'fold-line-3d' ? 'Fold' : 'Stitch'} start set on ${piece.code} — click 2nd point on same panel`
            );
          } else {
            sim.addInternalLine({
              pieceId: piece.id,
              kind: effectiveTool === 'fold-line-3d' ? 'fold' : 'stitch',
              x1: sim.pending3DLineStart.localX,
              y1: sim.pending3DLineStart.localY,
              x2: localX,
              y2: localY,
              foldAngleDeg: sim.activeInternalFoldAngle,
              foldStrength: sim.activeInternalFoldStrength,
              stitchStyle: sim.activeStitchStyle,
              stitchLengthMm: sim.activeStitchLengthMm,
              stitchWidthMm: sim.activeStitchWidthMm,
              colorHex:
                effectiveTool === 'fold-line-3d' ? '#F59E0B' : sim.activeStitchColorHex
            });
            sim.setPending3DLineStart(null);
          }
        }
        return;
      }

      // 3D Craft: Multi-Fabric Panel Painter (assigns independent KES-F physics + PBR swatch/print)
      if (effectiveTool === 'fabric-part-3d' && hit.hitType === 'garment-panel' && hit.pieceId) {
        sim.setSelectedPieceId3D(hit.pieceId);
        sim.setPieceMaterialOverride(hit.pieceId, {
          fabricId: sim.activePartFabricId,
          colorHex: sim.activePartColorHex,
          printFinish: sim.activePartPrintFinish
        });
        return;
      }

      // 3D Craft: Zipper Installer (splits unbroken panels vertically so the zipper genuinely opens in 3D)
      if (
        effectiveTool === 'zipper-3d' &&
        hit.hitType === 'garment-panel' &&
        hit.pieceId &&
        hit.uv
      ) {
        const piece = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
        if (piece) {
          sim.addOpeningHardware('zipper', piece.id, {
            splitFractionX: hit.uv[0],
            label: '3D Zipper',
            openRatio: 0.35,
            zipperStyle: sim.activeZipperStyle,
            tapeColorHex: '#1E2025'
          });
        }
        return;
      }

      // 3D Craft: Couture Button Row Installer (splits unbroken panels into real unbuttonable plackets)
      if (
        effectiveTool === 'button-3d' &&
        hit.hitType === 'garment-panel' &&
        hit.pieceId &&
        hit.uv
      ) {
        const piece = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
        if (piece) {
          sim.addOpeningHardware('button-row', piece.id, {
            splitFractionX: hit.uv[0],
            label: 'Button Placket',
            openRatio: 0.25,
            count: 5,
            buttonThreadStyle: sim.activeButtonThreadStyle,
            buttonHoles: 4,
            shankMm: 2.2,
            threadColorHex: '#EFE8DC'
          });
        }
        return;
      }

      // 3D Craft: Cordon / Drawstring Installer (with twin eyelets & hanging dynamic cords)
      if (
        effectiveTool === 'cordon-3d' &&
        hit.hitType === 'garment-panel' &&
        hit.pieceId &&
        hit.uv
      ) {
        const piece = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
        if (piece) {
          const b = getPieceLocalBoundsCm(piece);
          const localX = b.minX + hit.uv[0] * b.width;
          const localY = b.minY + (1 - hit.uv[1]) * b.height;
          const cSpec = CORDON_STYLE_CATALOG[sim.activeCordonStyle];
          const sep = Math.min(2.6, b.width * 0.09);
          sim.addGarmentFeature({
            kind: 'drawstring',
            label: 'Cordon Drawstring',
            pieceId: piece.id,
            localX: Math.max(b.minX + 1, localX - sep),
            localY: localY,
            localX2: Math.min(b.maxX - 1, localX + sep),
            localY2: localY,
            finish: 'silver',
            colorHex: cSpec.defaultColorHex,
            sizeMm: 175,
            cordonStyle: cSpec.id,
            cordonThicknessMm: cSpec.radiusMm * 2,
            cinchRatioPct: 92
          });
        }
        return;
      }

      // 3D Craft: Seam & Edge Finishing Painter (applies finish to nearest boundary edge of clicked panel)
      if (
        effectiveTool === 'edge-finish-3d' &&
        hit.hitType === 'garment-panel' &&
        hit.pieceId &&
        hit.uv
      ) {
        const piece = sim.pattern2DDocument.pieces.find(p => p.id === hit.pieceId);
        if (piece && piece.vertices.length >= 3) {
          const b = getPieceLocalBoundsCm(piece);
          const px = b.minX + hit.uv[0] * b.width;
          const py = b.minY + (1 - hit.uv[1]) * b.height;
          let bestEdge = 0;
          let bestDist = Infinity;
          for (let i = 0; i < piece.vertices.length; i++) {
            const va = piece.vertices[i];
            const vb = piece.vertices[(i + 1) % piece.vertices.length];
            const mx = (va.x + vb.x) * 0.5;
            const my = (va.y + vb.y) * 0.5;
            const d = Math.hypot(px - mx, py - my);
            if (d < bestDist) {
              bestDist = d;
              bestEdge = i;
            }
          }
          sim.updatePattern2DDocument(
            prev =>
              applyPattern2DEdgeFinishPreset(prev, piece.id, bestEdge, sim.activeEdgeFinishPreset),
            { immediateSync: true }
          );
          sim.flashStudioNotice(
            `Applied ${EDGE_FINISH_PRESETS[sim.activeEdgeFinishPreset].label} to ${piece.code} edge #${bestEdge + 1}`
          );
        }
        return;
      }

      if (hit.hitType === 'garment-panel' && hit.pieceId) {
        sim.setSelectedPieceId3D(hit.pieceId);
        selectEntity({
          kind: 'simulation-panel',
          id: `sim-panel:${hit.pieceId}`,
          pieceId: hit.pieceId,
          pieceCode: hit.pieceCode,
          label: hit.panelName ?? 'Garment Panel',
          meshSource: sim.meshSource,
          provenance: { authorityClass: 'prototype-simulation' }
        });
      } else if (hit.hitType === 'avatar-zone' && hit.zoneId) {
        adapterRef.current?.applySkinPoke(hit.worldPoint, {
          pressureNorm: 0.95,
          radiusM: 0.042,
          isDragTrail: false
        });
        selectEntity({
          kind: 'avatar-zone',
          id: `avatar-zone:${hit.zoneId}`,
          zoneId: hit.zoneId,
          label: hit.zoneLabel ?? hit.zoneId,
          provenance: { authorityClass: 'prototype-simulation' }
        });
      }
    };

    if (!isCadSupported) {
      return (
        <div
          data-testid="sim3d-unsupported-category"
          className="flex-1 min-h-0 flex items-center justify-center p-6 bg-[#EAE6DE]"
        >
          <div className="max-w-md bg-white border border-neutral-300 rounded-sm p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-amber-800 font-mono text-xs font-semibold uppercase">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>3D Drape Unavailable ({currentSpec.garmentCategory})</span>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              This garment category is currently in Specs-Only mode without an active 2D CAD pattern block.
            </p>
            <button
              type="button"
              onClick={() => setEnvironment('pattern-atelier')}
              className="h-8 px-3 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              Open Pattern Atelier
            </button>
          </div>
        </div>
      );
    }

    const cursorClass =
      effectiveTool === 'select' || effectiveTool === 'grab'
        ? 'cursor-grab active:cursor-grabbing'
        : 'cursor-crosshair';

    return (
      <div
        data-testid="simulation-3d-workspace"
        className="flex-1 min-w-0 min-h-0 flex relative overflow-hidden bg-[#EAE6DE]"
      >
        {!compactSplitMode && <SimulationSceneTree />}

        <div className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          <div
            ref={canvasHostRef}
            data-testid="sim3d-canvas-host"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerLeave}
            className={`w-full h-full ${cursorClass}`}
          />

          <SimulationTransportHud />

          {!compactSplitMode && <CloStudioToolRail />}

          {/* Floating Live 3D Tape Measure Readout Chips (positioned clear of single-col rail) */}
          {sim.tapeMeasures.length > 0 && (
            <div
              data-testid="sim3d-tape-readouts"
              className="pointer-events-none absolute top-[60px] left-[56px] z-10 flex flex-col gap-1"
            >
              {sim.tapeMeasures.map((m, idx) => (
                <div
                  key={m.id}
                  className="px-2 py-0.5 rounded-xs bg-yellow-400 text-neutral-950 border border-yellow-600 text-[10px] font-mono font-semibold inline-flex items-center gap-1 shadow-xs"
                >
                  <Ruler className="w-3 h-3" />
                  <span>
                    T{idx + 1}: {m.lengthCm.toFixed(1)} cm
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Non-blocking Studio Notice Toast (Undo/Redo, Forms, Booleans, 3D Sew/Fold/Stitch feedback) */}
          {sim.studioNotice && (
            <div
              data-testid="sim3d-studio-notice"
              role="status"
              className="pointer-events-none absolute top-[52px] left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-xs bg-neutral-900 text-white border border-neutral-700 text-[11px] font-mono shadow-sm whitespace-nowrap"
            >
              {sim.studioNotice}
            </div>
          )}

          <CloFitMapLegend />

          {!compactSplitMode && <CloStudioBottomDock />}

          {sim.simulationSettings.showFpsHud && (
            <div
              data-testid="sim3d-viewport-provenance"
              className="pointer-events-none absolute top-[46px] right-3 z-10 flex items-center gap-1.5"
            >
              <button
                type="button"
                data-testid="sim3d-fps-badge"
                aria-label="Live Viewport Frame Rate — Open Performance Settings"
                title="Click to open 3D Performance & Simulation Settings"
                onClick={() => sim.openSettingsMenu('performance')}
                className={`pointer-events-auto px-2 py-1 rounded-xs border text-[10px] font-mono tabular-nums inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors ${
                  sim.lightingPreset !== 'atelier-daylight'
                    ? 'bg-[#18191D] border-neutral-700 text-neutral-100 hover:border-neutral-500'
                    : 'bg-white border-neutral-300 text-neutral-900 hover:border-neutral-500'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sim.fps >= 30
                      ? 'bg-emerald-500'
                      : sim.fps >= 15
                        ? 'bg-amber-500'
                        : sim.fps > 0
                          ? 'bg-rose-500'
                          : 'bg-neutral-400'
                  }`}
                />
                <span className="font-semibold">{sim.fps} FPS</span>
                <span className="opacity-35" aria-hidden="true">|</span>
                <span className="opacity-75">
                  {sim.bakeSummary.status === 'baking'
                    ? `Baking ${sim.bakeSummary.frameCount}/${sim.bakeSummary.targetFrameCount}`
                    : sim.bakeSummary.status === 'ready'
                      ? 'Baked · 60Hz'
                      : sim.isRunning
                        ? `${sim.metrics.stepTimeMs.toFixed(1)}ms`
                        : 'Paused'}
                </span>
                <span className="hidden sm:inline opacity-35" aria-hidden="true">·</span>
                <span className="hidden sm:inline opacity-75">
                  {sim.bakeSummary.status === 'ready'
                    ? `${sim.bakeSummary.frameCount}f · ${sim.bakeSummary.fps}fps`
                    : `${sim.particleDistanceMm}mm · ${sim.solverParams.substeps}×${sim.solverParams.constraintIterations}`}
                </span>
                {sim.adaptiveBoostActive && sim.bakeSummary.status === 'idle' && (
                  <span className="text-[#C2593F] font-semibold">· Auto</span>
                )}
              </button>
            </div>
          )}

          {mountError && (
            <div
              data-testid="sim3d-mount-error"
              className="absolute inset-0 flex items-center justify-center bg-[#EAE6DE]/95 p-6 z-20"
            >
              <div className="max-w-md bg-white border border-amber-300 rounded-sm p-4 space-y-2 text-xs">
                <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>3D Hardware Context Unavailable</span>
                </div>
                <p className="text-neutral-600">{mountError}</p>
              </div>
            </div>
          )}
        </div>

        {/* CLO3D Side-by-Side 2D Pattern Creation, Selection & Sewing Editor */}
        {!compactSplitMode && sim.showPatternMiniMap && <Clo2DPatternEditor />}

        <FitBenchmarksDrawer />
        <SimulationSettingsModal />
        <TextileLaboratoryDrawer />
      </div>
    );
  }
);

Simulation3DWorkspace.displayName = 'Simulation3DWorkspace';
