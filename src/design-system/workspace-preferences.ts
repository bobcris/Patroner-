/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';

export type WorkspaceTheme = 'atelier-light' | 'studio-dark';
export type WorkspaceDensity = 'comfortable' | 'compact';

export interface WorkspacePreferences {
  readonly theme: WorkspaceTheme;
  readonly density: WorkspaceDensity;
}

const THEME_STORAGE_KEY = 'patroner.workspace.theme';
const DENSITY_STORAGE_KEY = 'patroner.workspace.density';

export function normalizeWorkspaceTheme(value: unknown): WorkspaceTheme {
  return value === 'studio-dark' ? 'studio-dark' : 'atelier-light';
}

export function normalizeWorkspaceDensity(value: unknown): WorkspaceDensity {
  return value === 'compact' ? 'compact' : 'comfortable';
}

export function readStoredWorkspacePreferences(): WorkspacePreferences {
  if (typeof window === 'undefined') {
    return { theme: 'atelier-light', density: 'comfortable' };
  }
  try {
    const domTheme = document.documentElement.dataset.theme;
    const domDensity = document.documentElement.dataset.density;
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY) ?? domTheme;
    const storedDensity = window.localStorage.getItem(DENSITY_STORAGE_KEY) ?? domDensity;
    return {
      theme: normalizeWorkspaceTheme(storedTheme),
      density: normalizeWorkspaceDensity(storedDensity)
    };
  } catch {
    return { theme: 'atelier-light', density: 'comfortable' };
  }
}

export function applyWorkspacePreferencesToDocument(prefs: WorkspacePreferences): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = prefs.theme;
  document.documentElement.dataset.density = prefs.density;
}

export function useWorkspacePreferences(): {
  readonly theme: WorkspaceTheme;
  readonly density: WorkspaceDensity;
  readonly setTheme: (theme: WorkspaceTheme) => void;
  readonly setDensity: (density: WorkspaceDensity) => void;
  readonly toggleTheme: () => void;
  readonly toggleDensity: () => void;
} {
  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => readStoredWorkspacePreferences());

  useEffect(() => {
    applyWorkspacePreferencesToDocument(prefs);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, prefs.theme);
        window.localStorage.setItem(DENSITY_STORAGE_KEY, prefs.density);
      } catch {
        // Storage unavailable in restricted preview contexts
      }
    }
  }, [prefs]);

  // Keep synchronized when another component updates document dataset attributes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCustomSync = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<WorkspacePreferences>>).detail;
      if (!detail) return;
      setPrefs(prev => ({
        theme: detail.theme ? normalizeWorkspaceTheme(detail.theme) : prev.theme,
        density: detail.density ? normalizeWorkspaceDensity(detail.density) : prev.density
      }));
    };
    window.addEventListener('patroner:workspace-prefs', onCustomSync);
    return () => window.removeEventListener('patroner:workspace-prefs', onCustomSync);
  }, []);

  const broadcast = useCallback((next: WorkspacePreferences) => {
    setPrefs(next);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('patroner:workspace-prefs', { detail: next }));
    }
  }, []);

  const setTheme = useCallback(
    (theme: WorkspaceTheme) => {
      broadcast({ ...prefs, theme: normalizeWorkspaceTheme(theme) });
    },
    [broadcast, prefs]
  );

  const setDensity = useCallback(
    (density: WorkspaceDensity) => {
      broadcast({ ...prefs, density: normalizeWorkspaceDensity(density) });
    },
    [broadcast, prefs]
  );

  const toggleTheme = useCallback(() => {
    broadcast({
      ...prefs,
      theme: prefs.theme === 'atelier-light' ? 'studio-dark' : 'atelier-light'
    });
  }, [broadcast, prefs]);

  const toggleDensity = useCallback(() => {
    broadcast({
      ...prefs,
      density: prefs.density === 'comfortable' ? 'compact' : 'comfortable'
    });
  }, [broadcast, prefs]);

  return {
    theme: prefs.theme,
    density: prefs.density,
    setTheme,
    setDensity,
    toggleTheme,
    toggleDensity
  };
}
