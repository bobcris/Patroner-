/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2,
  Hand,
  ZoomIn,
  ZoomOut,
  StickyNote,
  Image,
  PenTool,
  Scissors,
  Compass,
  Activity,
  Pin,
  Grid3x3,
  RotateCcw,
  Crop,
  LayoutGrid,
  Palette,
  Magnet,
  Crosshair,
  Ruler,
  GitCompareArrows,
  DraftingCompass,
  CircleDot,
  SlidersHorizontal,
  ShieldCheck,
  Lock
} from 'lucide-react';
import {
  ENVIRONMENT_TOOLS,
  ToolDefinition,
  ToolFlyoutGroupId,
  useViewportInteraction,
  WorkspaceToolId
} from '../../state/ViewportInteractionContext';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useOptionalCreativeStudio } from '../../features/creative-studio/CreativeStudioContext';
import { useOptionalPatternAtelierView } from '../../features/pattern-workspace/PatternAtelierViewContext';

const FLYOUT_GROUP_LABELS: Record<ToolFlyoutGroupId, string> = {
  'select-navigate': 'Select & Navigate',
  'inspect-measure': 'Inspect & Measure',
  'contour-curves': 'Contour & Curves',
  'internal-construction': 'Internal & Construction',
  shaping: 'Shaping',
  'production-rules': 'Production Rules',
  'studio-draw': 'Draw & Notes',
  'studio-assets': 'Studio Assets',
  'sim-navigate': '3D Camera',
  'sim-drape': 'Cloth Interaction',
  'sim-review': 'Fit Review',
  'prod-review': 'Production Audit'
};

function renderToolIcon(toolId: ToolDefinition['id']) {
  switch (toolId) {
    case 'select':
      return <MousePointer2 className="w-4 h-4" />;
    case 'inspect-entity':
      return <Crosshair className="w-4 h-4" />;
    case 'measure-preview':
      return <Ruler className="w-4 h-4" />;
    case 'pan':
      return <Hand className="w-4 h-4" />;
    case 'crop-image':
      return <Crop className="w-4 h-4" />;
    case 'freehand-sketch':
      return <PenTool className="w-4 h-4" />;
    case 'place-note':
      return <StickyNote className="w-4 h-4" />;
    case 'add-mood-card':
      return <LayoutGrid className="w-4 h-4" />;
    case 'add-palette':
      return <Palette className="w-4 h-4" />;
    case 'zoom-in':
      return <ZoomIn className="w-4 h-4" />;
    case 'zoom-out':
      return <ZoomOut className="w-4 h-4" />;
    case 'visual-note':
      return <StickyNote className="w-4 h-4" />;
    case 'moodboard-focus':
      return <Image className="w-4 h-4" />;
    case 'orbit-camera':
      return <Compass className="w-4 h-4" />;
    case 'inspect-fit':
      return <Activity className="w-4 h-4" />;
    case 'edit-contour':
    case 'bezier-pen-upcoming':
    case 'draft-curve-upcoming':
      return <PenTool className="w-4 h-4" />;
    case 'seam-walk':
      return <GitCompareArrows className="w-4 h-4" />;
    case 'construction-draw':
    case 'grainline-fold-upcoming':
      return <DraftingCompass className="w-4 h-4" />;
    case 'notch-drill':
      return <CircleDot className="w-4 h-4" />;
    case 'dart-author':
    case 'dart-tool-upcoming':
    case 'pleat-fullness-upcoming':
      return <Scissors className="w-4 h-4" />;
    case 'allowance-rule':
    case 'grade-rule-upcoming':
    case 'piece-trace-upcoming':
      return <SlidersHorizontal className="w-4 h-4" />;
    case 'cloth-pin':
    case 'cloth-pin-upcoming':
      return <Pin className="w-4 h-4" />;
    case 'production-audit':
      return <ShieldCheck className="w-4 h-4" />;
    default:
      return <MousePointer2 className="w-4 h-4" />;
  }
}

export const ContextualToolRail: React.FC = () => {
  const { referenceImage, currentSpec } = useProjectWorkspace();
  const studio = useOptionalCreativeStudio();
  const patternAtelier = useOptionalPatternAtelierView();
  const {
    canonicalEnvironment,
    activeTool,
    setActiveTool,
    camera,
    updateCamera,
    resetCamera,
    addEphemeralOverlay,
    selectEntity,
    setSelectedLayerIds,
    snapEnabled,
    toggleSnap,
    gridMode,
    setGridMode
  } = useViewportInteraction();

  const [openFlyoutGroup, setOpenFlyoutGroup] = useState<ToolFlyoutGroupId | null>(null);
  const [lastSelectedByGroup, setLastSelectedByGroup] = useState<
    Partial<Record<ToolFlyoutGroupId, ToolDefinition['id']>>
  >({});
  const railRef = useRef<HTMLElement | null>(null);

  const tools = ENVIRONMENT_TOOLS[canonicalEnvironment] ?? ENVIRONMENT_TOOLS['pattern-atelier'];
  const useFlyoutGroups = canonicalEnvironment === 'pattern-atelier';

  // Close flyout on environment change, Escape, or outside click
  useEffect(() => {
    setOpenFlyoutGroup(null);
  }, [canonicalEnvironment]);

  useEffect(() => {
    if (!openFlyoutGroup) return;
    const onPointerDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenFlyoutGroup(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenFlyoutGroup(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openFlyoutGroup]);

  const groupedTools = useMemo(() => {
    if (!useFlyoutGroups) return [];
    const groups: Array<{ groupId: ToolFlyoutGroupId; items: ToolDefinition[] }> = [];
    const byId = new Map<ToolFlyoutGroupId, ToolDefinition[]>();
    for (const tool of tools) {
      const gid = tool.flyoutGroup ?? 'select-navigate';
      let bucket = byId.get(gid);
      if (!bucket) {
        bucket = [];
        byId.set(gid, bucket);
        groups.push({ groupId: gid, items: bucket });
      }
      bucket.push(tool);
    }
    return groups;
  }, [tools, useFlyoutGroups]);

  const handleToolClick = (tool: ToolDefinition) => {
    if (!tool.available) return;

    const id = tool.id as WorkspaceToolId;
    if (tool.flyoutGroup && tool.actionType === 'mode') {
      setLastSelectedByGroup(prev => ({ ...prev, [tool.flyoutGroup!]: tool.id }));
    }

    if (canonicalEnvironment === 'creative-studio' && studio) {
      if (id === 'zoom-in') {
        studio.setStudioCamera({ zoom: studio.document.camera.zoom + 0.15 });
        return;
      }
      if (id === 'zoom-out') {
        studio.setStudioCamera({ zoom: studio.document.camera.zoom - 0.15 });
        return;
      }
      if (id === 'add-mood-card') {
        const newId = studio.addMoodboardCard();
        setSelectedLayerIds([newId]);
        return;
      }
      if (id === 'add-palette') {
        const newId = studio.addColorPaletteLayer();
        setSelectedLayerIds([newId]);
        return;
      }
      setActiveTool(id);
      return;
    }

    if (canonicalEnvironment === 'pattern-atelier' && patternAtelier) {
      if (id === 'zoom-in') {
        patternAtelier.zoomByFactor(1.2);
        return;
      }
      if (id === 'zoom-out') {
        patternAtelier.zoomByFactor(1 / 1.2);
        return;
      }
    }

    if (id === 'zoom-in') {
      updateCamera({ zoom: camera.zoom + 0.15 }, 'Zoom in viewport');
      return;
    }
    if (id === 'zoom-out') {
      updateCamera({ zoom: camera.zoom - 0.15 }, 'Zoom out viewport');
      return;
    }
    if (id === 'visual-note') {
      addEphemeralOverlay();
      return;
    }
    if (id === 'moodboard-focus') {
      setActiveTool('moodboard-focus');
      if (referenceImage) {
        selectEntity({
          kind: 'reference-image',
          id: `ref:${referenceImage.name}`,
          label: referenceImage.name,
          name: referenceImage.name,
          sizeBytes: referenceImage.sizeBytes
        });
      } else {
        selectEntity({
          kind: 'garment-element',
          id: `garment:${currentSpec.id}`,
          label: currentSpec.name,
          category: currentSpec.garmentCategory,
          silhouette: currentSpec.silhouette
        });
      }
      return;
    }
    setActiveTool(id);
  };

  const handleCycleGrid = () => {
    if (canonicalEnvironment === 'creative-studio') {
      const next = gridMode === 'dots' ? 'grid' : gridMode === 'grid' ? 'off' : 'dots';
      setGridMode(next);
      return;
    }
    updateCamera(
      { showGrid: !camera.showGrid },
      camera.showGrid ? 'Hide viewport grid' : 'Show viewport grid'
    );
  };

  const handleResetView = () => {
    if (canonicalEnvironment === 'creative-studio' && studio) {
      studio.setStudioCamera({ zoom: 1, panX: 48, panY: 48 });
      return;
    }
    if (canonicalEnvironment === 'pattern-atelier' && patternAtelier) {
      patternAtelier.requestFitAll();
      return;
    }
    resetCamera();
  };

  return (
    <aside
      ref={railRef}
      aria-label="Contextual Workspace Tool Rail"
      data-testid="contextual-tool-rail"
      className="tr01-tool-rail w-11 shrink-0 bg-[var(--patroner-chrome-elevated)] border-e border-[var(--patroner-chrome-border)] flex flex-col items-center justify-between py-2 z-30 relative"
    >
      <div className="flex flex-col items-center gap-1 w-full px-1">
        {useFlyoutGroups
          ? groupedTools.map(({ groupId, items }) => {
              const activeItem = items.find(
                t => t.available && t.actionType === 'mode' && t.id === activeTool
              );
              const rememberedId = lastSelectedByGroup[groupId];
              const primaryTool =
                activeItem ??
                items.find(t => t.id === rememberedId && t.available) ??
                items.find(t => t.available) ??
                items[0];
              const isGroupActive = Boolean(activeItem);
              const hasMultiple = items.length > 1;
              const isFlyoutOpen = openFlyoutGroup === groupId;

              return (
                <div key={groupId} className="relative w-full flex justify-center">
                  <button
                    type="button"
                    data-testid={`tool-group-${groupId}`}
                    aria-pressed={isGroupActive}
                    aria-expanded={hasMultiple ? isFlyoutOpen : undefined}
                    onClick={() => {
                      if (isGroupActive && hasMultiple) {
                        setOpenFlyoutGroup(prev => (prev === groupId ? null : groupId));
                      } else {
                        handleToolClick(primaryTool);
                        if (hasMultiple) {
                          setOpenFlyoutGroup(prev => (prev === groupId ? null : groupId));
                        }
                      }
                    }}
                    onContextMenu={e => {
                      if (!hasMultiple) return;
                      e.preventDefault();
                      setOpenFlyoutGroup(prev => (prev === groupId ? null : groupId));
                    }}
                    title={`${FLYOUT_GROUP_LABELS[groupId]}: ${primaryTool.label}${primaryTool.shortKey ? ` (${primaryTool.shortKey})` : ''} — click to toggle tool / submenu`}
                    aria-label={`${FLYOUT_GROUP_LABELS[groupId]} — ${primaryTool.label}`}
                    className={`tr01-tool-btn w-8 h-8 rounded-sm flex items-center justify-center relative transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                      isGroupActive
                        ? 'bg-neutral-100 text-neutral-950'
                        : isFlyoutOpen
                          ? 'bg-neutral-800 text-white'
                          : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                    }`}
                  >
                    {renderToolIcon(primaryTool.id)}
                    {hasMultiple && (
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0.5 right-0.5 w-1.5 h-1.5 border-r border-b rotate-0 ${
                          isGroupActive ? 'border-neutral-900' : 'border-neutral-400'
                        }`}
                      />
                    )}
                  </button>

                  {/* Task-Oriented Flyout Popover */}
                  {isFlyoutOpen && hasMultiple && (
                    <div
                      role="menu"
                      aria-label={FLYOUT_GROUP_LABELS[groupId]}
                      data-testid={`tool-flyout-${groupId}`}
                      className="absolute start-full top-0 ms-1.5 w-60 bg-[var(--patroner-chrome-elevated)] border border-neutral-700 rounded-md shadow-xl p-1.5 z-50 space-y-0.5"
                    >
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 mb-1">
                        {FLYOUT_GROUP_LABELS[groupId]}
                      </div>
                      {items.map(tool => {
                        const isSelected =
                          tool.available && tool.actionType === 'mode' && activeTool === tool.id;
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            role="menuitem"
                            disabled={!tool.available}
                            aria-disabled={!tool.available}
                            data-testid={`tool-btn-${tool.id}`}
                            onClick={() => {
                              handleToolClick(tool);
                              setOpenFlyoutGroup(null);
                            }}
                            className={`w-full px-2 py-1.5 rounded-xs text-start flex items-start justify-between gap-2 transition-colors ${
                              !tool.available
                                ? 'opacity-50 cursor-not-allowed text-neutral-500'
                                : isSelected
                                  ? 'bg-neutral-100 text-neutral-950 cursor-pointer'
                                  : 'text-neutral-200 hover:bg-neutral-800 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="mt-0.5 shrink-0">
                                {!tool.available ? (
                                  <Lock className="w-3.5 h-3.5 text-neutral-500" />
                                ) : (
                                  renderToolIcon(tool.id)
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] font-medium leading-tight">
                                  {tool.label}
                                </div>
                                <div
                                  className={`text-[10px] leading-snug mt-0.5 ${
                                    isSelected ? 'text-neutral-700' : 'text-neutral-400'
                                  }`}
                                >
                                  {!tool.available
                                    ? tool.unavailableReason ?? 'Planned milestone'
                                    : tool.description}
                                </div>
                              </div>
                            </div>
                            {tool.shortKey && (
                              <kbd
                                className={`text-[9px] font-mono px-1 py-0.5 rounded-xs shrink-0 ${
                                  isSelected
                                    ? 'bg-neutral-200 text-neutral-800'
                                    : 'bg-neutral-900 text-neutral-400 border border-neutral-700'
                                }`}
                              >
                                {tool.shortKey}
                              </kbd>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          : tools.map(tool => {
              const isSelected = tool.available && tool.actionType === 'mode' && activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  disabled={!tool.available}
                  aria-disabled={!tool.available}
                  aria-pressed={tool.actionType === 'mode' ? isSelected : undefined}
                  data-testid={`tool-btn-${tool.id}`}
                  onClick={() => handleToolClick(tool)}
                  title={
                    tool.available
                      ? `${tool.label}${tool.shortKey ? ` (${tool.shortKey})` : ''} — ${tool.description}`
                      : `${tool.label} — Unavailable (${tool.unavailableReason ?? 'Planned milestone'})`
                  }
                  aria-label={
                    tool.available
                      ? tool.label
                      : `${tool.label} (Unavailable: ${tool.unavailableReason ?? 'Planned milestone'})`
                  }
                  className={`tr01-tool-btn w-8 h-8 rounded-sm flex items-center justify-center relative transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                    !tool.available
                      ? 'text-neutral-600 opacity-45 cursor-not-allowed border border-dashed border-neutral-800'
                      : isSelected
                        ? 'bg-neutral-100 text-neutral-950 cursor-pointer'
                        : 'text-neutral-300 hover:bg-neutral-800 hover:text-white cursor-pointer'
                  }`}
                >
                  {renderToolIcon(tool.id)}
                </button>
              );
            })}
      </div>

      {/* Bottom Viewport Utility Actions (Snap, Grid & Camera Reset) */}
      <div className="flex flex-col items-center gap-1 w-full px-1 pt-2 border-t border-neutral-800">
        {canonicalEnvironment === 'creative-studio' && (
          <button
            type="button"
            onClick={toggleSnap}
            aria-pressed={snapEnabled}
            data-testid="tool-toggle-snap"
            title={snapEnabled ? 'Disable smart snapping (hold Alt while dragging)' : 'Enable smart snapping'}
            aria-label="Toggle smart snapping"
            className={`tr01-tool-btn w-8 h-8 rounded-sm flex items-center justify-center transition-colors cursor-pointer ${
              snapEnabled
                ? 'bg-neutral-800 text-neutral-100'
                : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
            }`}
          >
            <Magnet className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={handleCycleGrid}
          aria-pressed={canonicalEnvironment === 'creative-studio' ? gridMode !== 'off' : camera.showGrid}
          data-testid="tool-toggle-grid"
          title={
            canonicalEnvironment === 'creative-studio'
              ? `Grid overlay: ${gridMode} (click to cycle)`
              : camera.showGrid
                ? 'Hide drafting grid'
                : 'Show drafting grid'
          }
          aria-label="Toggle drafting grid"
          className={`tr01-tool-btn w-8 h-8 rounded-sm flex items-center justify-center transition-colors cursor-pointer ${
            (canonicalEnvironment === 'creative-studio' ? gridMode !== 'off' : camera.showGrid)
              ? 'bg-neutral-800 text-neutral-100'
              : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
          }`}
        >
          <Grid3x3 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleResetView}
          data-testid="tool-reset-camera"
          title="Reset ephemeral zoom, pan & camera view"
          aria-label="Reset viewport camera"
          className="tr01-tool-btn w-8 h-8 rounded-sm flex items-center justify-center text-neutral-400 hover:bg-neutral-800 hover:text-white transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
