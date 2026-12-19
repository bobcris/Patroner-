/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Eye,
  EyeOff,
  Box,
  User,
  Pin,
  Grid3X3,
  Shield,
  X,
  Trash2,
  Snowflake,
  Layers
} from 'lucide-react';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import { getSimulationFabricById } from '../../engine/fabric/simulation-fabric-library';

export const SimulationSceneTree: React.FC = React.memo(() => {
  const {
    layersPanelOpen,
    setLayersPanelOpen,
    responsivePolicy,
    selectedPieceId,
    selectEntity
  } = useViewportInteraction();
  const sim = useSimulationRuntime();

  if (!layersPanelOpen) return null;

  const isSlideOver = responsivePolicy.organizerMode === 'slide-over';
  const widthPx = responsivePolicy.organizerWidthPx;

  return (
    <>
      {isSlideOver && (
        <div
          className="fixed inset-0 bg-neutral-950/30 z-20"
          onClick={() => setLayersPanelOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="3D Simulation Scene Tree"
        data-testid="sim3d-scene-tree"
        style={{ width: `${widthPx}px` }}
        className={
          isSlideOver
            ? 'fixed left-11 top-11 bottom-[26px] z-30 shadow-2xl bg-white border-r border-neutral-200 flex flex-col overflow-hidden shrink-0'
            : 'h-full bg-white border-r border-neutral-200 flex flex-col overflow-hidden shrink-0'
        }
      >
        <div className="h-9 px-3 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between shrink-0">
          <span className="text-[11px] font-semibold text-neutral-900 tracking-wide">
            3D Scene Tree
          </span>
          <button
            type="button"
            onClick={() => setLayersPanelOpen(false)}
            aria-label="Close 3D scene tree"
            className="p-1 text-neutral-500 hover:text-neutral-900 rounded-xs hover:bg-neutral-200/70 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-4 text-xs">
          {/* Scene Layers */}
          <section className="space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 px-1 block">
              Scene Elements
            </span>
            {(
              [
                ['showAvatar', 'Tailoring Dress Form', User],
                ['showCollisionMesh', 'Collision Mesh (BVH)', Shield],
                ['showGarment', 'Cloth Garment Mesh', Box],
                ['showSeamLines', '3D Sewing Seam Lines', Grid3X3],
                ['showArrangementPoints', 'Arrangement Points', Grid3X3],
                ['showPins', `Cloth Pins (${sim.pins.length})`, Pin],
                ['showStudioGrid', 'Studio Floor Grid', Grid3X3]
              ] as const
            ).map(([flagKey, label, Icon]) => {
              const visible = sim.sceneVisibility[flagKey];
              return (
                <div
                  key={flagKey}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xs hover:bg-neutral-100 text-neutral-800"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                    <span className="truncate text-[11px]">{label}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => sim.toggleSceneFlag(flagKey)}
                    aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
                    data-testid={`sim3d-toggle-${flagKey}`}
                    className="p-1 text-neutral-500 hover:text-neutral-900 cursor-pointer"
                  >
                    {visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-neutral-300" />
                    )}
                  </button>
                </div>
              );
            })}
          </section>

          {/* Worn Garments (Select each garment independently to edit fabric, physics, visibility & freeze) */}
          <section className="space-y-1 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 flex items-center gap-1">
                <Layers className="w-3 h-3" />
                Worn Garments ({sim.equippedGarments.length})
              </span>
              {(sim.panels.length > 0 || sim.equippedGarments.length > 0) && (
                <button
                  type="button"
                  data-testid="sim3d-tree-unwear-all-btn"
                  onClick={sim.clearAllGarments}
                  className="text-[10px] font-medium text-rose-700 hover:underline cursor-pointer"
                  title="Remove all garments to bare avatar"
                >
                  Unwear All
                </button>
              )}
            </div>
            {sim.equippedGarments.length === 0 ? (
              <p className="px-1 text-[11px] text-neutral-400 italic">
                Bare avatar — no garments worn.
              </p>
            ) : (
              <ul className="space-y-1">
                {sim.equippedGarments.map(layer => {
                  const isSelected = sim.selectedGarmentLayer?.instanceId === layer.instanceId;
                  const fab = getSimulationFabricById(layer.fabricId ?? sim.selectedFabricId);
                  const swatchHex = layer.colorHex ?? fab?.visual.baseHex ?? '#78716C';
                  const isHidden = layer.visible === false;
                  return (
                    <li
                      key={layer.instanceId}
                      data-testid={`sim3d-tree-garment-${layer.archetypeId}`}
                      className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded-xs border transition-colors ${
                        isSelected
                          ? 'bg-[#C2593F]/10 border-[#C2593F] text-neutral-950'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-800 hover:border-neutral-400'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => sim.selectGarmentLayer(layer.instanceId)}
                        className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                        title={`Select ${layer.label} to edit its fabric & details`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-xs border border-black/20 shrink-0"
                          style={{ backgroundColor: swatchHex }}
                        />
                        <span className="min-w-0 flex flex-col leading-tight">
                          <span className={`text-[11px] font-medium truncate ${isHidden ? 'line-through opacity-50' : ''}`}>
                            L{layer.layerIndex} {layer.label}
                          </span>
                          <span className="text-[9px] font-mono text-neutral-500 truncate">
                            {fab?.shortName ?? 'Fabric'}
                            {layer.frozen ? ' · Frozen' : ''}
                          </span>
                        </span>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`${isHidden ? 'Show' : 'Hide'} ${layer.label}`}
                          title={isHidden ? 'Show garment' : 'Hide garment'}
                          onClick={() => sim.toggleGarmentLayerVisibility(layer.instanceId)}
                          className="p-0.5 text-neutral-500 hover:text-neutral-900 cursor-pointer"
                        >
                          {isHidden ? (
                            <EyeOff className="w-3 h-3 text-neutral-300" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`${layer.frozen ? 'Unfreeze' : 'Freeze'} ${layer.label}`}
                          title={layer.frozen ? 'Unfreeze cloth' : 'Freeze cloth'}
                          onClick={() => sim.toggleGarmentLayerFrozen(layer.instanceId)}
                          className={`p-0.5 cursor-pointer ${
                            layer.frozen ? 'text-sky-600' : 'text-neutral-400 hover:text-sky-600'
                          }`}
                        >
                          <Snowflake className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${layer.label}`}
                          title={`Unwear ${layer.label}`}
                          onClick={() => sim.removeGarmentLayer(layer.instanceId)}
                          className="p-0.5 text-neutral-400 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Garment Panels mapped from PatternPieces */}
          <section className="space-y-1 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Garment Panels ({sim.panels.length})
              </span>
            </div>
            {sim.panels.map(panel => {
              const isSelected = selectedPieceId === panel.pieceId;
              return (
                <button
                  key={panel.pieceId}
                  type="button"
                  data-testid={`sim3d-panel-node-${panel.pieceId}`}
                  onClick={() => {
                    sim.setSelectedPieceId3D(panel.pieceId);
                    selectEntity({
                      kind: 'simulation-panel',
                      id: `sim-panel:${panel.pieceId}`,
                      pieceId: panel.pieceId,
                      pieceCode: panel.pieceCode,
                      label: panel.name,
                      meshSource: sim.meshSource,
                      provenance: {
                        authorityClass: 'prototype-simulation'
                      }
                    });
                  }}
                  className={`w-full px-2 py-1.5 rounded-xs flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-800 hover:bg-neutral-100'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs border border-neutral-400/50 shrink-0"
                      style={{ backgroundColor: panel.colorHex }}
                    />
                    <span className="truncate text-[11px] font-medium">{panel.name}</span>
                  </span>
                  <span
                    className={`font-mono text-[10px] shrink-0 ${
                      isSelected ? 'text-neutral-300' : 'text-neutral-400'
                    }`}
                  >
                    {panel.pieceCode}
                  </span>
                </button>
              );
            })}
          </section>

          {/* Active Cloth Pins */}
          <section className="space-y-1 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Active Pins ({sim.pins.length})
              </span>
              {sim.pins.length > 0 && (
                <button
                  type="button"
                  onClick={sim.clearPins}
                  className="text-[10px] text-rose-700 hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>
            {sim.pins.length === 0 ? (
              <p className="px-1 text-[11px] text-neutral-500 leading-relaxed">
                Select the Cloth Pin tool (P) and click on the 3D garment to pin cloth vertices.
              </p>
            ) : (
              <ul className="space-y-1">
                {sim.pins.map(pin => (
                  <li
                    key={pin.id}
                    className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-xs border border-neutral-200 bg-neutral-50"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        selectEntity({
                          kind: 'simulation-pin',
                          id: pin.id,
                          pinId: pin.id,
                          pieceId: pin.pieceId,
                          vertexIndex: pin.vertexIndex,
                          label: pin.label
                        })
                      }
                      className="truncate text-[11px] text-neutral-800 hover:underline cursor-pointer text-left"
                    >
                      {pin.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => sim.removePin(pin.id)}
                      aria-label={`Remove ${pin.label}`}
                      className="p-0.5 text-neutral-400 hover:text-rose-700 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="px-3 py-2 border-t border-neutral-200 bg-neutral-50 text-[10px] font-mono text-neutral-500 shrink-0">
          {sim.metrics.vertexCount} verts · {sim.metrics.triangleCount} tris
        </div>
      </aside>
    </>
  );
});

SimulationSceneTree.displayName = 'SimulationSceneTree';
