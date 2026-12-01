/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RefObject, useEffect, useRef } from 'react';

/**
 * Standard WCAG 2.2 AA selector for keyboard-focusable controls inside dialogs/drawers.
 */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled]):not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

/**
 * Pure cyclic Tab index calculation for deterministic unit testing.
 */
export function computeNextFocusIndex(
  currentIndex: number,
  totalFocusable: number,
  shiftKey: boolean
): number {
  if (totalFocusable <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= totalFocusable) {
    return shiftKey ? totalFocusable - 1 : 0;
  }
  return shiftKey
    ? (currentIndex - 1 + totalFocusable) % totalFocusable
    : (currentIndex + 1) % totalFocusable;
}

export interface UseFocusTrapOptions {
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose?: boolean;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter(el => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    if (el.tabIndex < 0) return false;
    // Exclude hidden/collapsed nodes
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

/**
 * Traps keyboard Tab / Shift+Tab navigation inside `containerRef` while `isOpen` is true
 * and restores focus to the triggering control upon close.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  options?: UseFocusTrapOptions
): void {
  const restoreFocusOnClose = options?.restoreFocusOnClose ?? true;
  const initialFocusRef = options?.initialFocusRef;
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const restorePreviousFocus = () => {
      if (!restoreFocusOnClose) return;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus();
      }
    };

    if (!isOpen) {
      if (wasOpenRef.current) {
        restorePreviousFocus();
      }
      wasOpenRef.current = false;
      return;
    }

    wasOpenRef.current = true;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;
      if (initialFocusRef?.current && typeof initialFocusRef.current.focus === 'function') {
        initialFocusRef.current.focus();
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      const currentIdx = active ? focusables.indexOf(active) : -1;

      if (currentIdx === -1) {
        event.preventDefault();
        const fallbackIdx = computeNextFocusIndex(-1, focusables.length, event.shiftKey);
        focusables[fallbackIdx]?.focus();
        return;
      }

      const isAtFirst = currentIdx === 0;
      const isAtLast = currentIdx === focusables.length - 1;
      if ((event.shiftKey && isAtFirst) || (!event.shiftKey && isAtLast)) {
        event.preventDefault();
        const nextIdx = computeNextFocusIndex(currentIdx, focusables.length, event.shiftKey);
        focusables[nextIdx]?.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      restorePreviousFocus();
      wasOpenRef.current = false;
    };
  }, [containerRef, initialFocusRef, isOpen, restoreFocusOnClose]);
}
