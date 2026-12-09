/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Viewport
} from '@xyflow/react';
import {
  Camera,
  ClipboardCheck,
  Download,
  FileCode2,
  FolderPlus,
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  AlertCircle,
  CheckCircle2,
  Layers,
  Scale,
  ArrowRight
} from 'lucide-react';
import type {
  DatasetAtelierStoreData,
  DatasetGraphNodeKind,
  GraphLayoutPreset
} from '../domain/types';
import {
  computeGraphLayoutPositions,
  getCategoryTarget,
  summarizeGarmentEvidence,
  validateBenchmarkPartitions,
  validateGraphConnection
} from '../domain/rules';
import {
  computeGraphVisibilityFilter,
  DEFAULT_GRAPH_LAYER_FILTERS,
  type GraphLayerFilterKey,
  type GraphLayerFilterState
} from '../domain/workflow-ops';
import {
  createGraphEdge,
  deleteGraphEdge,
  saveGraphLayout
} from '../../../services/dataset-atelier/client';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import {
  DATASET_GRAPH_NODE_TYPES,
  type DatasetFlowNode
} from './DatasetGraphNodes';
import type { DatasetAtelierSubModuleId } from '../../admin/types';

export interface DatasetGraphWorkspaceProps {
  readonly onOpenSubModule: (subModuleId: DatasetAtelierSubModuleId) => void;
}

type PositionMap = Record<string, { readonly x: number; readonly y: number }>;

function buildNodesAndEdges(
  store: DatasetAtelierStoreData,
  savedPositions: PositionMap,
  preset: Exclude<GraphLayoutPreset, 'manual'>,
  focusedGarmentId: string | null
): { readonly nodes: DatasetFlowNode[]; readonly edges: Edge[] } {
  const autoPos = computeGraphLayoutPositions({
    preset,
    store,
    focusedGarmentId
  });
  const resolvePos = (id: string) => savedPositions[id] ?? autoPos[id] ?? { x: 80, y: 80 };

  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');
  const partCheck = validateBenchmarkPartitions(store, store.benchmarkPartitions);
  const eligibleCount = activeGarments.filter(
    g => summarizeGarmentEvidence(g, store).benchmarkEligible
  ).length;
  const rightsClearedCount = activeGarments.filter(
    g => g.rightsClearanceState === 'cleared-owned'
  ).length;

  const nodes: DatasetFlowNode[] = [];
  const edges: Edge[] = [];

  const datasetNodeId = `dataset:${store.dataset.id}`;
  const rightsNodeId = `rights:${store.dataset.id}`;
  const benchmarkNodeId = `benchmark:${store.dataset.id}`;

  // Root Dataset Node
  nodes.push({
    id: datasetNodeId,
    type: 'dataset',
    position: resolvePos(datasetNodeId),
    data: {
      nodeKind: 'dataset',
      datasetId: store.dataset.id,
      datasetName: store.dataset.name,
      datasetVersion: store.dataset.version,
      activeGarments: activeGarments.length,
      targetGarments: 70,
      totalEvidenceImages: store.evidenceImages.length,
      eligibleGarments: eligibleCount
    }
  });

  // Rights & Provenance Node
  nodes.push({
    id: rightsNodeId,
    type: 'rights-provenance',
    position: resolvePos(rightsNodeId),
    data: {
      nodeKind: 'rights-provenance',
      rightsClearedCount,
      totalActiveCount: activeGarments.length
    }
  });

  // Benchmark Node
  nodes.push({
    id: benchmarkNodeId,
    type: 'benchmark',
    position: resolvePos(benchmarkNodeId),
    data: {
      nodeKind: 'benchmark',
      eligibleGarments: eligibleCount,
      partitionCounts: partCheck.counts
    }
  });

  // Collections
  for (const col of store.collections) {
    const colNodeId = `collection:${col.id}`;
    const memberCount = activeGarments.filter(g => g.collectionId === col.id).length;
    nodes.push({
      id: colNodeId,
      type: 'collection',
      position: resolvePos(colNodeId),
      data: {
        nodeKind: 'collection',
        collection: col,
        collectionMemberCount: memberCount
      }
    });
  }

  // Garments and connected E1 / E2 / E3 / Adjudication nodes
  for (const garment of activeGarments) {
    const gNodeId = `garment:${garment.id}`;
    const summary = summarizeGarmentEvidence(garment, store);
    const garmentImgs = store.evidenceImages.filter(i => i.garmentId === garment.id);
    const frontPhoto = garmentImgs.find(i => i.viewType === 'front') ?? garmentImgs[0] ?? null;

    nodes.push({
      id: gNodeId,
      type: 'garment',
      position: resolvePos(gNodeId),
      data: {
        nodeKind: 'garment',
        garment,
        garmentSummary: summary,
        primaryPhotoUrl: frontPhoto?.previewUrl ?? null,
        partition: store.benchmarkPartitions[garment.id] ?? 'unassigned'
      }
    });

    edges.push({
      id: `sys:${datasetNodeId}->${gNodeId}`,
      source: datasetNodeId,
      target: gNodeId,
      type: 'smoothstep',
      style: { stroke: 'var(--patroner-border)', strokeWidth: 1.6 },
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 }
    });

    if (garment.collectionId) {
      edges.push({
        id: `sys:col:${garment.collectionId}->${gNodeId}`,
        source: `collection:${garment.collectionId}`,
        target: gNodeId,
        type: 'smoothstep',
        style: { stroke: 'var(--patroner-ink-muted)', strokeDasharray: '4 3', strokeWidth: 1.4 }
      });
    }

    // E1 Images
    for (const img of garmentImgs) {
      const eNodeId = `evidence:${img.id}`;
      nodes.push({
        id: eNodeId,
        type: 'evidence-image',
        position: resolvePos(eNodeId),
        data: { nodeKind: 'evidence-image', evidence: img }
      });
      edges.push({
        id: `sys:${gNodeId}->${eNodeId}`,
        source: gNodeId,
        target: eNodeId,
        type: 'smoothstep',
        label: `E1 ${img.viewType}`,
        labelStyle: { fontSize: 9, fill: 'var(--patroner-ink-muted)', fontFamily: 'var(--font-mono)' },
        labelBgStyle: { fill: 'var(--patroner-surface)', fillOpacity: 0.9 },
        style: { stroke: 'var(--patroner-ink-muted)', strokeWidth: 1.5 }
      });
    }

    // E3 / Derived Patterns
    const garmentPatterns = store.technicalPatterns.filter(p => p.garmentId === garment.id);
    for (const pat of garmentPatterns) {
      const pNodeId = `pattern:${pat.id}`;
      const isAi = pat.classification === 'ai-generated-reconstruction';
      nodes.push({
        id: pNodeId,
        type: 'technical-pattern',
        position: resolvePos(pNodeId),
        data: { nodeKind: 'technical-pattern', pattern: pat }
      });
      edges.push({
        id: `sys:${gNodeId}->${pNodeId}`,
        source: gNodeId,
        target: pNodeId,
        type: 'smoothstep',
        label: isAi ? 'AI Recon (Non-E3)' : pat.isE3GroundTruth ? 'E3 Original' : 'Pattern Ref',
        labelStyle: {
          fontSize: 9,
          fill: isAi ? 'var(--patroner-status-warn-ink)' : 'var(--patroner-status-ok-ink)',
          fontFamily: 'var(--font-mono)'
        },
        labelBgStyle: { fill: 'var(--patroner-surface)', fillOpacity: 0.9 },
        style: {
          stroke: isAi
            ? 'var(--patroner-status-warn-ink)'
            : pat.isE3GroundTruth
              ? 'var(--patroner-status-ok-ink)'
              : 'var(--patroner-ink-muted)',
          strokeDasharray: isAi ? '5 4' : undefined,
          strokeWidth: 1.7
        }
      });
    }

    // E2 Annotations (latest per slot)
    const garmentAnns = store.annotations.filter(a => a.garmentId === garment.id);
    for (const ann of garmentAnns) {
      const aNodeId = `annotation:${ann.id}`;
      nodes.push({
        id: aNodeId,
        type: 'annotation',
        position: resolvePos(aNodeId),
        data: { nodeKind: 'annotation', annotation: ann }
      });
      edges.push({
        id: `sys:${gNodeId}->${aNodeId}`,
        source: gNodeId,
        target: aNodeId,
        type: 'smoothstep',
        style: { stroke: 'var(--patroner-ink-muted)', strokeWidth: 1.4 }
      });
    }

    // Reviewer assignment nodes (if assigned)
    const assignment = store.reviewAssignments.find(r => r.garmentId === garment.id);
    if (assignment) {
      for (const slot of [assignment.reviewerA, assignment.reviewerB]) {
        if (slot.status !== 'unassigned') {
          const rNodeId = `reviewer:${garment.id}:${slot.slot}`;
          nodes.push({
            id: rNodeId,
            type: 'reviewer',
            position: resolvePos(rNodeId),
            data: {
              nodeKind: 'reviewer',
              reviewerSlot: slot,
              reviewerGarmentId: garment.id
            }
          });
          if (slot.latestAnnotationId) {
            const annExists = garmentAnns.some(a => a.id === slot.latestAnnotationId);
            if (annExists) {
              edges.push({
                id: `sys:ann:${slot.latestAnnotationId}->${rNodeId}`,
                source: `annotation:${slot.latestAnnotationId}`,
                target: rNodeId,
                type: 'smoothstep',
                style: { stroke: 'var(--patroner-border)', strokeDasharray: '3 3', strokeWidth: 1.2 }
              });
            }
          }
        }
      }
    }

    // Adjudication node
    const adj = store.adjudications.find(a => a.garmentId === garment.id);
    if (adj) {
      const adjNodeId = `adjudication:${adj.id}`;
      nodes.push({
        id: adjNodeId,
        type: 'adjudication',
        position: resolvePos(adjNodeId),
        data: { nodeKind: 'adjudication', adjudication: adj }
      });
      if (garmentAnns.some(a => a.id === adj.reviewerASubmissionId)) {
        edges.push({
          id: `sys:${adj.reviewerASubmissionId}->${adjNodeId}`,
          source: `annotation:${adj.reviewerASubmissionId}`,
          target: adjNodeId,
          type: 'smoothstep',
          style: { stroke: 'var(--patroner-ink-muted)', strokeWidth: 1.4 }
        });
      }
      if (garmentAnns.some(a => a.id === adj.reviewerBSubmissionId)) {
        edges.push({
          id: `sys:${adj.reviewerBSubmissionId}->${adjNodeId}`,
          source: `annotation:${adj.reviewerBSubmissionId}`,
          target: adjNodeId,
          type: 'smoothstep',
          style: { stroke: 'var(--patroner-ink-muted)', strokeWidth: 1.4 }
        });
      }
    }

    // Eligible link to Benchmark Lab
    if (summary.benchmarkEligible) {
      edges.push({
        id: `sys:${gNodeId}->${benchmarkNodeId}`,
        source: gNodeId,
        target: benchmarkNodeId,
        type: 'smoothstep',
        animated: false,
        style: { stroke: 'var(--patroner-status-ok-ink)', strokeWidth: 1.8 }
      });
    }
  }

  // Custom user-created validated semantic edges
  const nodeIds = new Set(nodes.map(n => n.id));
  for (const ce of store.customEdges) {
    if (!nodeIds.has(ce.sourceNodeId) || !nodeIds.has(ce.targetNodeId)) continue;
    edges.push({
      id: `custom:${ce.id}`,
      source: ce.sourceNodeId,
      target: ce.targetNodeId,
      type: 'smoothstep',
      label: ce.label,
      labelStyle: { fontSize: 10, fill: 'var(--patroner-ink)', fontFamily: 'var(--font-mono)' },
      labelBgStyle: { fill: 'var(--patroner-surface)', fillOpacity: 0.95 },
      style: { stroke: 'var(--patroner-ink)', strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      data: { customEdgeId: ce.id }
    });
  }

  return { nodes, edges };
}

const DatasetGraphWorkspaceInner: React.FC<DatasetGraphWorkspaceProps> = ({
  onOpenSubModule
}) => {
  const {
    workspace,
    applyWorkspace,
    selectedGarmentId,
    setSelectedGarmentId,
    selectedNodeId,
    setSelectedNodeId,
    setCreateGarmentModalOpen,
    setCreateCollectionModalOpen,
    openGarmentDossier,
    showNotice
  } = useDatasetAtelier();

  const rf = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<DatasetFlowNode>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [showMiniMap, setShowMiniMap] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 768)
  );
  const [inspectorOpen, setInspectorOpen] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 1024)
  );
  const [layerFilters, setLayerFilters] = useState<GraphLayerFilterState>(
    DEFAULT_GRAPH_LAYER_FILTERS
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [activePreset, setActivePreset] = useState<GraphLayoutPreset>('hierarchical');
  const [pendingLayoutPreset, setPendingLayoutPreset] = useState<Exclude<
    GraphLayoutPreset,
    'manual'
  > | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly nodeId?: string;
    readonly customEdgeId?: string;
  } | null>(null);

  // Local Graph-Layout Undo / Redo Stack (strictly isolated from garment authoring!)
  const [undoStack, setUndoStack] = useState<PositionMap[]>([]);
  const [redoStack, setRedoStack] = useState<PositionMap[]>([]);
  const positionCacheRef = useRef<PositionMap>({});
  const viewportRef = useRef<Viewport>({ x: 0, y: 0, zoom: 0.92 });
  const dragSnapshotRef = useRef<PositionMap | null>(null);

  // Sync nodes & edges whenever workspace store updates
  useEffect(() => {
    if (!workspace) return;
    const savedPos = workspace.graphLayout.nodePositions;
    const preset: Exclude<GraphLayoutPreset, 'manual'> =
      workspace.graphLayout.activePreset === 'manual'
        ? 'hierarchical'
        : workspace.graphLayout.activePreset;
    setActivePreset(workspace.graphLayout.activePreset);
    viewportRef.current = workspace.graphLayout.viewport;

    const mergedPositions: PositionMap = { ...positionCacheRef.current, ...savedPos };
    const built = buildNodesAndEdges(
      workspace.store,
      mergedPositions,
      preset,
      selectedGarmentId
    );
    const nextCache: PositionMap = {};
    for (const n of built.nodes) {
      nextCache[n.id] = { x: n.position.x, y: n.position.y };
    }
    positionCacheRef.current = nextCache;
    setNodes(built.nodes);
    setEdges(built.edges);
  }, [workspace, selectedGarmentId]);

  const persistCurrentLayout = useCallback(
    async (positions: PositionMap, preset: GraphLayoutPreset, viewport?: Viewport) => {
      try {
        await saveGraphLayout({
          activePreset: preset,
          nodePositions: positions,
          viewport: viewport ?? viewportRef.current
        });
      } catch {
        // Non-blocking background layout persistence
      }
    },
    []
  );

  // Keep positionCacheRef synchronized with live React Flow node positions
  useEffect(() => {
    const posMap: PositionMap = {};
    for (const n of nodes) {
      posMap[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    }
    positionCacheRef.current = posMap;
  }, [nodes]);

  const onNodeDragStart = useCallback(() => {
    dragSnapshotRef.current = { ...positionCacheRef.current };
  }, []);

  const onNodeDragStop = useCallback(() => {
    const liveNodes = rf.getNodes();
    const livePosMap: PositionMap = {};
    for (const n of liveNodes) {
      livePosMap[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    }
    positionCacheRef.current = livePosMap;
    if (dragSnapshotRef.current) {
      setUndoStack(prev => [...prev.slice(-24), dragSnapshotRef.current!]);
      setRedoStack([]);
      dragSnapshotRef.current = null;
    }
    setActivePreset('manual');
    void persistCurrentLayout(livePosMap, 'manual');
  }, [persistCurrentLayout, rf]);

  const applyPositionsFromHistory = useCallback(
    (positions: PositionMap, preset: GraphLayoutPreset = 'manual') => {
      positionCacheRef.current = positions;
      setNodes(prev =>
        prev.map(n =>
          positions[n.id] ? { ...n, position: { ...positions[n.id] } } : n
        )
      );
      setActivePreset(preset);
      void persistCurrentLayout(positions, preset);
    },
    [persistCurrentLayout]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prevPos = undoStack[undoStack.length - 1];
    setRedoStack(r => [...r.slice(-24), { ...positionCacheRef.current }]);
    setUndoStack(u => u.slice(0, -1));
    applyPositionsFromHistory(prevPos, 'manual');
  }, [undoStack, applyPositionsFromHistory]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextPos = redoStack[redoStack.length - 1];
    setUndoStack(u => [...u.slice(-24), { ...positionCacheRef.current }]);
    setRedoStack(r => r.slice(0, -1));
    applyPositionsFromHistory(nextPos, 'manual');
  }, [redoStack, applyPositionsFromHistory]);

  const executeAutoLayout = useCallback(
    (preset: Exclude<GraphLayoutPreset, 'manual'>) => {
      if (!workspace) return;
      setUndoStack(prev => [...prev.slice(-24), { ...positionCacheRef.current }]);
      setRedoStack([]);
      const computed = computeGraphLayoutPositions({
        preset,
        store: workspace.store,
        focusedGarmentId: selectedGarmentId
      });
      applyPositionsFromHistory(computed, preset);
      setPendingLayoutPreset(null);
      setTimeout(() => {
        void rf.fitView({ padding: 0.16, duration: 240 });
      }, 40);
      showNotice('info', `Applied "${preset}" graph layout (saved separately from dataset records).`);
    },
    [workspace, selectedGarmentId, applyPositionsFromHistory, rf, showNotice]
  );

  const requestAutoLayout = useCallback(
    (preset: Exclude<GraphLayoutPreset, 'manual'>) => {
      if (activePreset === 'manual' && Object.keys(positionCacheRef.current).length > 0) {
        setPendingLayoutPreset(preset);
        return;
      }
      executeAutoLayout(preset);
    },
    [activePreset, executeAutoLayout]
  );

  // Interactive connection creation with semantic validation
  const onConnect = useCallback(
    async (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      const srcNode = nodes.find(n => n.id === connection.source);
      const tgtNode = nodes.find(n => n.id === connection.target);
      if (!srcNode || !tgtNode) return;

      const sourceKind = srcNode.data.nodeKind as DatasetGraphNodeKind;
      const targetKind = tgtNode.data.nodeKind as DatasetGraphNodeKind;
      const targetIsAi =
        tgtNode.data.pattern?.classification === 'ai-generated-reconstruction';

      const check = validateGraphConnection({
        sourceId: srcNode.id,
        sourceKind,
        targetId: tgtNode.id,
        targetKind,
        targetMeta: { isAiReconstruction: targetIsAi }
      });

      if (!check.valid) {
        showNotice('warning', check.rejectionReason ?? 'Invalid semantic relationship.');
        return;
      }

      try {
        const res = await createGraphEdge({
          sourceNodeId: srcNode.id,
          sourceKind,
          targetNodeId: tgtNode.id,
          targetKind,
          targetIsAiReconstruction: targetIsAi
        });
        applyWorkspace(res.workspace);
        showNotice('success', `Connected relationship: ${check.label ?? check.edgeKind}.`);
      } catch (err) {
        showNotice(
          'error',
          err instanceof Error ? err.message : 'Unable to create semantic edge.'
        );
      }
    },
    [nodes, applyWorkspace, showNotice]
  );

  const handleDeleteCustomEdge = useCallback(
    async (edgeId: string) => {
      try {
        const res = await deleteGraphEdge(edgeId);
        applyWorkspace(res.workspace);
        setContextMenu(null);
        showNotice('info', 'Removed custom semantic relationship.');
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Failed to remove edge.');
      }
    },
    [applyWorkspace, showNotice]
  );

  // Keyboard shortcuts for graph-layout undo/redo, fit view (F), inspector toggle (I) & Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string') return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const lower = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && lower === 'f') {
        e.preventDefault();
        void rf.fitView({ padding: 0.16, duration: 240 });
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && lower === 'i') {
        e.preventDefault();
        setInspectorOpen(v => !v);
      } else if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, rf]);

  const { visibleNodes, visibleEdges } = useMemo(
    () => computeGraphVisibilityFilter(nodes, edges, layerFilters),
    [nodes, edges, layerFilters]
  );

  const hasHiddenLayer = Object.values(layerFilters).some(v => !v);
  const toggleLayerFilter = useCallback((key: GraphLayerFilterKey) => {
    setLayerFilters(prev => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const matchingSearchNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes.filter(n => {
      const haystack = [
        n.id,
        n.data.garment?.displayName,
        n.data.garment?.id,
        n.data.garment?.subtype,
        n.data.collection?.name,
        n.data.evidence?.viewType,
        n.data.pattern?.originalFileName,
        n.data.annotation?.reviewerName
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [nodes, searchQuery]);

  const focusNodeById = useCallback(
    (nodeId: string) => {
      const node = nodes.find(n => n.id === nodeId);
      if (!node) return;
      setSelectedNodeId(nodeId);
      if (node.data.garment) {
        setSelectedGarmentId(node.data.garment.id);
      } else if (node.data.evidence) {
        setSelectedGarmentId(node.data.evidence.garmentId);
      } else if (node.data.pattern) {
        setSelectedGarmentId(node.data.pattern.garmentId);
      } else if (node.data.annotation) {
        setSelectedGarmentId(node.data.annotation.garmentId);
      } else if (node.data.adjudication) {
        setSelectedGarmentId(node.data.adjudication.garmentId);
      }
      void rf.setCenter(node.position.x + 120, node.position.y + 70, {
        zoom: 1.05,
        duration: 280
      });
    },
    [nodes, rf, setSelectedGarmentId, setSelectedNodeId]
  );

  const exportGraphSnapshotJson = useCallback(() => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      datasetId: workspace?.store.dataset.id ?? 'PGQ-001',
      activePreset,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes: nodes.map(n => ({ id: n.id, type: n.type, position: n.position })),
      edges: edges.map(e => ({ id: e.id, source: e.source, target: e.target, label: e.label }))
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pgq-001-graph-snapshot.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('success', 'Exported Dataset Graph structure snapshot (JSON).');
  }, [workspace, activePreset, nodes, edges, showNotice]);

  const selectedNode = useMemo(
    () => nodes.find(n => n.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId]
  );

  if (!workspace) return null;

  return (
    <div
      data-testid="dataset-graph-workspace"
      className="flex-1 min-h-0 flex flex-col bg-[var(--patroner-canvas)] text-[var(--patroner-ink)]"
    >
      {/* Contextual Top Graph Action Bar */}
      <div className="px-3 py-2 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="graph-add-garment-btn"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="h-8 px-2.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Garment</span>
          </button>

          <button
            type="button"
            data-testid="graph-add-collection-btn"
            onClick={() => setCreateCollectionModalOpen(true)}
            className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Collection</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSubModule('visual-capture-studio')}
            className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Capture E1</span>
          </button>

          <div className="h-5 w-px bg-[var(--patroner-border)] mx-0.5 hidden sm:block" />

          {/* Layout Preset Selector */}
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--patroner-ink-muted)]">
            <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">Graph layout preset</span>
            <select
              aria-label="Graph layout preset"
              data-testid="graph-layout-select"
              value={activePreset === 'manual' ? 'hierarchical' : activePreset}
              onChange={e =>
                requestAutoLayout(e.target.value as Exclude<GraphLayoutPreset, 'manual'>)
              }
              className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs text-[var(--patroner-ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              <option value="hierarchical">Layout: Hierarchical</option>
              <option value="garment-centered">Layout: Garment Centered</option>
              <option value="evidence-focused">Layout: Evidence Focused</option>
              <option value="collection-grouped">Layout: By Collection</option>
            </select>
          </label>

          {/* Graph-layout Undo/Redo */}
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo graph position change"
            aria-label="Undo graph position change"
            className="h-8 w-8 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-center text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo graph position change"
            aria-label="Redo graph position change"
            className="h-8 w-8 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-center text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] disabled:opacity-40 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Controls: Node Search, Fit, Minimap, Export, Inspector Toggle */}
        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute start-2 top-1/2 -translate-y-1/2 text-[var(--patroner-ink-muted)] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Find node…"
              aria-label="Search graph nodes"
              className="h-8 w-36 sm:w-44 ps-7 pe-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)] placeholder:text-[var(--patroner-ink-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            />
            {matchingSearchNodes.length > 0 && (
              <div className="absolute end-0 top-9 z-30 w-64 max-h-56 overflow-y-auto rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] shadow-lg divide-y divide-[var(--patroner-border)]">
                {matchingSearchNodes.slice(0, 8).map(n => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      focusNodeById(n.id);
                      setSearchQuery('');
                    }}
                    className="w-full px-2.5 py-2 text-start text-xs hover:bg-[var(--patroner-surface-muted)] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="truncate font-medium">
                      {n.data.garment?.displayName ??
                        n.data.collection?.name ??
                        n.data.pattern?.originalFileName ??
                        n.id}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--patroner-ink-muted)] shrink-0">
                      {n.type}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void rf.fitView({ padding: 0.16, duration: 240 })}
            title="Fit graph to view"
            aria-label="Fit graph to view"
            className="h-8 w-8 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-center text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowMiniMap(v => !v)}
            title={showMiniMap ? 'Hide minimap' : 'Show minimap'}
            aria-label={showMiniMap ? 'Hide minimap' : 'Show minimap'}
            aria-pressed={showMiniMap}
            className={`h-8 w-8 rounded-xs border flex items-center justify-center cursor-pointer ${
              showMiniMap
                ? 'border-[var(--patroner-ink)] bg-[var(--patroner-ink)] text-[var(--patroner-surface)]'
                : 'border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={exportGraphSnapshotJson}
            title="Export graph snapshot JSON"
            aria-label="Export graph snapshot JSON"
            className="h-8 w-8 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-center text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen(v => !v)}
            data-testid="graph-inspector-toggle-btn"
            aria-label={inspectorOpen ? 'Close contextual inspector' : 'Open contextual inspector'}
            className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center gap-1 text-xs text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">Inspector</span>
          </button>
        </div>
      </div>

      {/* Semantic Graph Layer Visibility Strip */}
      <div
        data-testid="graph-layer-filter-bar"
        className="px-3 py-1.5 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)] inline-flex items-center gap-1 me-1">
            <Layers className="w-3 h-3" aria-hidden="true" />
            Layers
          </span>
          {(
            [
              ['collections', 'Collections'],
              ['e1-evidence', 'E1 Photos'],
              ['e2-reviews', 'E2 Reviews'],
              ['e3-patterns', 'E3 Patterns'],
              ['adjudication', 'Adjudication'],
              ['governance', 'Governance']
            ] as const
          ).map(([key, label]) => {
            const active = layerFilters[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                data-testid={`graph-layer-toggle-${key}`}
                onClick={() => toggleLayerFilter(key)}
                className={`px-2 py-0.5 rounded-xs border font-mono text-[10px] cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--patroner-surface)] text-[var(--patroner-ink)] border-[var(--patroner-ink)] font-medium'
                    : 'bg-transparent text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] line-through opacity-70 hover:opacity-100'
                }`}
              >
                {label}
              </button>
            );
          })}
          {hasHiddenLayer && (
            <button
              type="button"
              onClick={() => setLayerFilters(DEFAULT_GRAPH_LAYER_FILTERS)}
              className="ms-1 text-[10px] font-mono underline underline-offset-2 text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] cursor-pointer"
            >
              Show All
            </button>
          )}
        </div>
        <div className="font-mono text-[10px] tabular-nums text-[var(--patroner-ink-muted)] flex items-center gap-3">
          <span>
            {visibleNodes.length}/{nodes.length} nodes · {visibleEdges.length} edges
          </span>
          <span className="hidden md:inline">F: Fit · I: Inspector · Double-click garment: Dossier</span>
        </div>
      </div>

      {/* Confirmation Banner before overwriting manual graph layout */}
      {pendingLayoutPreset && (
        <div
          role="alertdialog"
          aria-label="Confirm graph auto-layout"
          className="px-4 py-2 bg-[var(--patroner-status-warn-bg)] border-b border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)] text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Replace your manual node arrangement with the <strong>{pendingLayoutPreset}</strong>{' '}
            layout? (You can Undo with Ctrl+Z.)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => executeAutoLayout(pendingLayoutPreset)}
              className="px-2.5 py-1 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
            >
              Apply Layout
            </button>
            <button
              type="button"
              onClick={() => setPendingLayoutPreset(null)}
              className="px-2.5 py-1 rounded-xs border border-[var(--patroner-status-warn-border)] font-medium cursor-pointer"
            >
              Keep Manual
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Interactive Node Canvas + Contextual Inspector Drawer */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          className="flex-1 min-w-0 min-h-0 relative dataset-atelier-flow"
          onClick={() => setContextMenu(null)}
        >
          <ReactFlow
            nodes={[...visibleNodes]}
            edges={[...visibleEdges]}
            nodeTypes={DATASET_GRAPH_NODE_TYPES}
            onNodesChange={onNodesChange}
            onNodeDragStart={onNodeDragStart}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setContextMenu(null);
              if (node.data.garment) setSelectedGarmentId(node.data.garment.id);
              else if (node.data.evidence) setSelectedGarmentId(node.data.evidence.garmentId);
              else if (node.data.pattern) setSelectedGarmentId(node.data.pattern.garmentId);
              else if (node.data.annotation) setSelectedGarmentId(node.data.annotation.garmentId);
              else if (node.data.adjudication) setSelectedGarmentId(node.data.adjudication.garmentId);
            }}
            onNodeDoubleClick={(_e, node) => {
              if (node.data.garment) {
                openGarmentDossier(node.data.garment.id);
              }
            }}
            onNodeContextMenu={(e, node) => {
              e.preventDefault();
              setSelectedNodeId(node.id);
              setContextMenu({ x: e.clientX, y: e.clientY, nodeId: node.id });
            }}
            onEdgeContextMenu={(e, edge) => {
              const customEdgeId = (edge.data as { customEdgeId?: string } | undefined)?.customEdgeId;
              if (!customEdgeId) return;
              e.preventDefault();
              setContextMenu({ x: e.clientX, y: e.clientY, customEdgeId });
            }}
            onMoveEnd={(_e, vp) => {
              viewportRef.current = vp;
            }}
            fitView
            fitViewOptions={{ padding: 0.24, maxZoom: 0.94 }}
            minZoom={0.22}
            maxZoom={2.2}
            selectionOnDrag
            panOnDrag={[1, 2]}
            panOnScroll
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.2}
              color="var(--patroner-border)"
            />
            <Controls showInteractive={false} />
            {showMiniMap && (
              <MiniMap
                pannable
                zoomable
                nodeColor={node => {
                  if (node.type === 'dataset') return '#18181b';
                  if (node.type === 'garment') return '#52525b';
                  if (node.type === 'technical-pattern') return '#065f46';
                  if (node.type === 'adjudication') return '#92400e';
                  return '#a1a1aa';
                }}
              />
            )}
          </ReactFlow>

          {/* Compact Empty-Dataset Guided Overlay (when 0 garments exist yet) */}
          {workspace.store.garments.length === 0 && (
            <div
              data-testid="graph-empty-cta-card"
              className="pointer-events-auto absolute bottom-5 inset-x-0 mx-auto z-10 w-[min(440px,calc(100%-3rem))] rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)]/95 backdrop-blur-xs shadow-md p-4 space-y-2 text-start"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                    PGQ-001 · Honest Empty State (0 / 70 Garments)
                  </p>
                  <h2 className="font-serif text-lg font-semibold text-[var(--patroner-ink)]">
                    Start Building the Owned Garment Graph
                  </h2>
                </div>
              </div>
              <p className="text-xs text-[var(--patroner-ink-muted)] leading-relaxed">
                Register your first physical workshop garment to spawn linked E1 photographs, E2
                dual independent reviews, E3 original patterns, and benchmark partitions directly on
                this canvas.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateGarmentModalOpen(true)}
                  className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Register First Garment
                </button>
                <button
                  type="button"
                  onClick={() => onOpenSubModule('dataset-dashboard')}
                  className="px-3 py-1.5 rounded-xs border border-[var(--patroner-border)] text-xs font-medium text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                >
                  View PGQ-001 Targets
                </button>
              </div>
            </div>
          )}

          {/* Node / Edge Context Menu */}
          {contextMenu && (
            <div
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="fixed z-50 min-w-[180px] rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] shadow-xl py-1 text-xs"
            >
              {contextMenu.nodeId && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      focusNodeById(contextMenu.nodeId!);
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-start hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                  >
                    Center on Node
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorOpen(true);
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-start hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                  >
                    Inspect Details
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenSubModule('visual-capture-studio');
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-start hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                  >
                    Open Evidence Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenSubModule('annotation-workspace');
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-start hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                  >
                    Open Review Pipeline
                  </button>
                </>
              )}
              {contextMenu.customEdgeId && (
                <button
                  type="button"
                  onClick={() => void handleDeleteCustomEdge(contextMenu.customEdgeId!)}
                  className="w-full px-3 py-1.5 text-start text-[var(--patroner-status-err-ink)] hover:bg-[var(--patroner-status-err-bg)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete Relationship
                </button>
              )}
            </div>
          )}
        </div>

        {/* Contextual Inspector Panel (Deep metadata lives here, keeping nodes clean) */}
        {inspectorOpen && selectedNode && (
          <aside
            aria-label="Node Contextual Inspector"
            data-testid="graph-contextual-inspector"
            className="absolute inset-y-0 end-0 z-20 w-[min(320px,calc(100%-2rem))] shadow-xl lg:static lg:z-auto lg:w-[300px] xl:w-[328px] lg:shadow-none shrink-0 border-s border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex flex-col min-h-0 overflow-hidden text-start"
          >
            <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                  Contextual Inspector · {selectedNode.type}
                </p>
                <p className="text-xs font-semibold truncate">
                  {selectedNode.data.garment?.displayName ??
                    selectedNode.data.collection?.name ??
                    selectedNode.data.pattern?.originalFileName ??
                    selectedNode.data.evidence?.originalFileName ??
                    selectedNode.data.datasetId ??
                    selectedNode.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close inspector"
                className="h-7 w-7 rounded-xs flex items-center justify-center text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {selectedNode.data.garment && selectedNode.data.garmentSummary ? (
                <>
                  {selectedNode.data.primaryPhotoUrl && (
                    <img
                      src={selectedNode.data.primaryPhotoUrl}
                      alt={selectedNode.data.garment.displayName}
                      className="w-full h-40 object-cover rounded-xs border border-[var(--patroner-border)]"
                    />
                  )}
                  <dl className="divide-y divide-[var(--patroner-border)]">
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Garment ID</dt>
                      <dd className="font-mono font-medium">{selectedNode.data.garment.id}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Category</dt>
                      <dd>{getCategoryTarget(selectedNode.data.garment.category).label}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Subtype</dt>
                      <dd>{selectedNode.data.garment.subtype}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Rights</dt>
                      <dd className="font-mono">{selectedNode.data.garment.rightsClearanceState}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Partition</dt>
                      <dd className="font-mono">{selectedNode.data.partition ?? 'unassigned'}</dd>
                    </div>
                  </dl>

                  {selectedNode.data.garmentSummary.blockers.length > 0 ? (
                    <div className="p-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] space-y-1">
                      <p className="font-mono text-[10px] uppercase font-semibold flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Readiness Blockers
                      </p>
                      <ul className="list-disc ps-4 space-y-0.5 text-[11px]">
                        {selectedNode.data.garmentSummary.blockers.map(b => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-xs border border-[var(--patroner-status-ok-border)] bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Eligible for garment-level benchmark split</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-1.5 pt-1">
                    <button
                      type="button"
                      data-testid="graph-inspector-open-dossier-btn"
                      onClick={() => openGarmentDossier(selectedNode.data.garment!.id)}
                      className="w-full px-3 py-2 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium flex items-center justify-between cursor-pointer"
                    >
                      <span>Open Full Garment Dossier</span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubModule('visual-capture-studio')}
                      className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5" />
                        Capture / Inspect E1 Photos
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubModule('technical-pattern-vault')}
                      className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <FileCode2 className="w-3.5 h-3.5" />
                        Technical Pattern Vault (E3)
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubModule('annotation-workspace')}
                      className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        Human Annotation (E2)
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubModule('review-adjudication')}
                      className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Scale className="w-3.5 h-3.5" />
                        Comparison &amp; Adjudication
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </button>
                  </div>
                </>
              ) : selectedNode.data.evidence ? (
                <>
                  <img
                    src={selectedNode.data.evidence.previewUrl}
                    alt={selectedNode.data.evidence.originalFileName}
                    className="w-full h-44 object-contain bg-[var(--patroner-surface-muted)] rounded-xs border border-[var(--patroner-border)]"
                  />
                  <dl className="divide-y divide-[var(--patroner-border)]">
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Level</dt>
                      <dd className="font-mono font-semibold">E1 Visual Evidence</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">View</dt>
                      <dd className="font-mono">{selectedNode.data.evidence.viewType}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Resolution</dt>
                      <dd className="font-mono">
                        {selectedNode.data.evidence.width}×{selectedNode.data.evidence.height}px
                      </dd>
                    </div>
                    <div className="py-1.5 space-y-0.5">
                      <dt className="text-[var(--patroner-ink-muted)]">Original SHA-256</dt>
                      <dd className="font-mono text-[10px] break-all">
                        {selectedNode.data.evidence.originalSha256}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Preview EXIF Stripped</dt>
                      <dd className="font-mono">
                        {selectedNode.data.evidence.previewMetadataStripped ? 'Yes' : 'Clean'}
                      </dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    onClick={() => onOpenSubModule('visual-capture-studio')}
                    className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
                  >
                    Open Zoomable Image Inspector
                  </button>
                </>
              ) : selectedNode.data.pattern ? (
                <>
                  <dl className="divide-y divide-[var(--patroner-border)]">
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Authority</dt>
                      <dd className="font-mono text-[11px] font-semibold">
                        {selectedNode.data.pattern.authorityLevel}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">E3 Ground Truth</dt>
                      <dd className="font-mono">
                        {selectedNode.data.pattern.isE3GroundTruth ? 'YES (Original)' : 'NO'}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Format</dt>
                      <dd className="font-mono uppercase">{selectedNode.data.pattern.sourceFormat}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Size Range</dt>
                      <dd>{selectedNode.data.pattern.sizeRange}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-2">
                      <dt className="text-[var(--patroner-ink-muted)]">Approval</dt>
                      <dd className="font-mono">{selectedNode.data.pattern.approvalState}</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    onClick={() => onOpenSubModule('technical-pattern-vault')}
                    className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
                  >
                    Open Technical Pattern Vault
                  </button>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-[var(--patroner-ink-muted)] leading-relaxed">
                    PGQ-001 ({workspace.store.dataset.name}, v{workspace.store.dataset.version})
                    organizes workshop-owned garments across strictly separated E1, E2, and E3
                    evidence boundaries.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                      <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">GARMENTS</p>
                      <p className="font-mono text-base font-semibold">
                        {workspace.integrity.activeGarments} / 70
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                      <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">E1 PHOTOS</p>
                      <p className="font-mono text-base font-semibold">
                        {workspace.integrity.totalEvidenceImages}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
                      Recommended Next Steps
                    </p>
                    <ul className="space-y-1 text-[11px] text-[var(--patroner-ink)]">
                      {workspace.integrity.nextRecommendedActions.map(action => (
                        <li
                          key={action}
                          className="p-2 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]"
                        >
                          {action}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="pt-1 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setCreateGarmentModalOpen(true)}
                      className="w-full px-3 py-2 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
                    >
                      + Register Owned Garment
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSubModule('dataset-dashboard')}
                      className="w-full px-3 py-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
                    >
                      Open Overview &amp; Integrity
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export const DatasetGraphWorkspace: React.FC<DatasetGraphWorkspaceProps> = props => (
  <ReactFlowProvider>
    <DatasetGraphWorkspaceInner {...props} />
  </ReactFlowProvider>
);
