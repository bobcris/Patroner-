/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  DatasetAtelierWorkspacePayload,
  GarmentRecord
} from './domain/types';
import { fetchDatasetWorkspace } from '../../services/dataset-atelier/client';
import { useAuthSession } from '../../state/AuthSessionContext';

export interface DatasetAtelierContextValue {
  readonly workspace: DatasetAtelierWorkspacePayload | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly selectedGarmentId: string | null;
  readonly setSelectedGarmentId: (garmentId: string | null) => void;
  readonly selectedGarment: GarmentRecord | null;
  readonly selectedNodeId: string | null;
  readonly setSelectedNodeId: (nodeId: string | null) => void;
  readonly comparisonGarmentIds: readonly string[];
  readonly toggleComparisonGarment: (garmentId: string) => void;
  readonly clearComparison: () => void;
  readonly notice: { readonly tone: 'info' | 'success' | 'warning' | 'error'; readonly text: string } | null;
  readonly showNotice: (
    tone: 'info' | 'success' | 'warning' | 'error',
    text: string
  ) => void;
  readonly clearNotice: () => void;
  readonly refresh: () => Promise<void>;
  readonly applyWorkspace: (next: DatasetAtelierWorkspacePayload) => void;
  readonly createGarmentModalOpen: boolean;
  readonly setCreateGarmentModalOpen: (open: boolean) => void;
  readonly createCollectionModalOpen: boolean;
  readonly setCreateCollectionModalOpen: (open: boolean) => void;
  readonly dossierGarmentId: string | null;
  readonly openGarmentDossier: (garmentId: string) => void;
  readonly closeGarmentDossier: () => void;
}

const DatasetAtelierContext = createContext<DatasetAtelierContextValue | null>(null);

export const DatasetAtelierProvider: React.FC<{
  readonly children: React.ReactNode;
}> = ({ children }) => {
  const {
    status: authStatus,
    user,
    activeOrganization,
    hasPermission,
    activeBreakGlass
  } = useAuthSession();
  const canReadDataset = authStatus === 'authenticated' && hasPermission('dataset:read');

  const [workspace, setWorkspace] = useState<DatasetAtelierWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('dataset:PGQ-001');
  const [comparisonGarmentIds, setComparisonGarmentIds] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<DatasetAtelierContextValue['notice']>(null);
  const [createGarmentModalOpen, setCreateGarmentModalOpen] = useState(false);
  const [createCollectionModalOpen, setCreateCollectionModalOpen] = useState(false);
  const [dossierGarmentId, setDossierGarmentId] = useState<string | null>(null);

  const openGarmentDossier = useCallback((garmentId: string) => {
    setSelectedGarmentId(garmentId);
    setDossierGarmentId(garmentId);
  }, []);

  const closeGarmentDossier = useCallback(() => {
    setDossierGarmentId(null);
  }, []);

  const showNotice = useCallback(
    (tone: 'info' | 'success' | 'warning' | 'error', text: string) => {
      setNotice({ tone, text });
    },
    []
  );

  const clearNotice = useCallback(() => setNotice(null), []);

  const refresh = useCallback(async () => {
    if (!canReadDataset) {
      setWorkspace(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDatasetWorkspace();
      setWorkspace(data);
      setSelectedGarmentId(prev => {
        const activeList = data.store.garments.filter(g => g.lifecycleState === 'active');
        if (prev && activeList.some(g => g.id === prev)) return prev;
        return activeList[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load Dataset Atelier state.'
      );
    } finally {
      setLoading(false);
    }
  }, [canReadDataset]);

  useEffect(() => {
    if (!canReadDataset) {
      setWorkspace(null);
      setLoading(false);
      setError(null);
      setSelectedGarmentId(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchDatasetWorkspace(controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setWorkspace(data);
        setSelectedGarmentId(prev => {
          const activeList = data.store.garments.filter(g => g.lifecycleState === 'active');
          if (prev && activeList.some(g => g.id === prev)) return prev;
          return activeList[0]?.id ?? null;
        });
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load Dataset Atelier state.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [canReadDataset, user?.id, activeOrganization?.id, activeBreakGlass?.id]);

  const applyWorkspace = useCallback((next: DatasetAtelierWorkspacePayload) => {
    setWorkspace(next);
    setError(null);
    setSelectedGarmentId(prev => {
      const activeList = next.store.garments.filter(g => g.lifecycleState === 'active');
      if (prev && activeList.some(g => g.id === prev)) return prev;
      return activeList[0]?.id ?? null;
    });
  }, []);

  const toggleComparisonGarment = useCallback((garmentId: string) => {
    setComparisonGarmentIds(prev => {
      if (prev.includes(garmentId)) {
        return prev.filter(id => id !== garmentId);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), garmentId];
      }
      return [...prev, garmentId];
    });
  }, []);

  const clearComparison = useCallback(() => setComparisonGarmentIds([]), []);

  const selectedGarment = useMemo(() => {
    if (!workspace || !selectedGarmentId) return null;
    return workspace.store.garments.find(g => g.id === selectedGarmentId) ?? null;
  }, [workspace, selectedGarmentId]);

  const value = useMemo<DatasetAtelierContextValue>(
    () => ({
      workspace,
      loading,
      error,
      selectedGarmentId,
      setSelectedGarmentId,
      selectedGarment,
      selectedNodeId,
      setSelectedNodeId,
      comparisonGarmentIds,
      toggleComparisonGarment,
      clearComparison,
      notice,
      showNotice,
      clearNotice,
      refresh,
      applyWorkspace,
      createGarmentModalOpen,
      setCreateGarmentModalOpen,
      createCollectionModalOpen,
      setCreateCollectionModalOpen,
      dossierGarmentId,
      openGarmentDossier,
      closeGarmentDossier
    }),
    [
      workspace,
      loading,
      error,
      selectedGarmentId,
      selectedGarment,
      selectedNodeId,
      comparisonGarmentIds,
      toggleComparisonGarment,
      clearComparison,
      notice,
      showNotice,
      clearNotice,
      refresh,
      applyWorkspace,
      createGarmentModalOpen,
      createCollectionModalOpen,
      dossierGarmentId,
      openGarmentDossier,
      closeGarmentDossier
    ]
  );

  return (
    <DatasetAtelierContext.Provider value={value}>
      {children}
    </DatasetAtelierContext.Provider>
  );
};

export function useDatasetAtelier(): DatasetAtelierContextValue {
  const ctx = useContext(DatasetAtelierContext);
  if (!ctx) {
    throw new Error('useDatasetAtelier must be used within a DatasetAtelierProvider.');
  }
  return ctx;
}
