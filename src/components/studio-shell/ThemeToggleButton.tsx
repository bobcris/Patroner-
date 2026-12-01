/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type WorkspaceThemeMode = 'atelier-light' | 'studio-dark';

export const PATRONER_THEME_STORAGE_KEY = 'patroner-ui-theme';

/**
 * Pure helper resolving the initial ephemeral UI theme preference.
 * Strictly visual UI preference — never enters canonical garment or engineering hashes.
 */
export function resolveInitialTheme(
  storedValue: string | null | undefined,
  prefersDark = false
): WorkspaceThemeMode {
  if (storedValue === 'studio-dark') return 'studio-dark';
  if (storedValue === 'atelier-light') return 'atelier-light';
  return prefersDark ? 'studio-dark' : 'atelier-light';
}

export function toggleThemeMode(current: WorkspaceThemeMode): WorkspaceThemeMode {
  return current === 'atelier-light' ? 'studio-dark' : 'atelier-light';
}

export function getThemeLabel(mode: WorkspaceThemeMode): string {
  return mode === 'studio-dark' ? 'Studio Dark' : 'Atelier Light';
}

export interface ThemeToggleButtonProps {
  readonly onThemeChange?: (nextMode: WorkspaceThemeMode) => void;
}

export const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({ onThemeChange }) => {
  const [theme, setTheme] = useState<WorkspaceThemeMode>(() => {
    if (typeof window === 'undefined') return 'atelier-light';
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(PATRONER_THEME_STORAGE_KEY);
    } catch {
      stored = null;
    }
    return resolveInitialTheme(stored, false);
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(PATRONER_THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota/privacy restrictions
    }
  }, [theme]);

  const handleToggle = () => {
    const next = toggleThemeMode(theme);
    setTheme(next);
    onThemeChange?.(next);
  };

  const isDark = theme === 'studio-dark';
  const nextLabel = getThemeLabel(toggleThemeMode(theme));

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={isDark}
      data-testid="theme-toggle-btn"
      data-theme-mode={theme}
      title={`Current theme: ${getThemeLabel(theme)} — switch to ${nextLabel}`}
      aria-label={`Switch workspace theme to ${nextLabel}`}
      className="tr01-topbar-btn h-7 w-7 rounded-sm flex items-center justify-center shrink-0 cursor-pointer transition-colors text-neutral-300 hover:bg-neutral-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
    >
      {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
    </button>
  );
};
