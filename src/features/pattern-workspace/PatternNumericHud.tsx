/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Check, Crosshair } from 'lucide-react';

export type CadDisplayUnit = 'cm' | 'mm' | 'in';

export function cmToDisplayUnit(cm: number, unit: CadDisplayUnit): number {
  if (unit === 'mm') return cm * 10;
  if (unit === 'in') return cm / 2.54;
  return cm;
}

export function displayUnitToCm(value: number, unit: CadDisplayUnit): number {
  if (unit === 'mm') return value / 10;
  if (unit === 'in') return value * 2.54;
  return value;
}

export interface PatternNumericHudProps {
  readonly targetLabel: string;
  readonly targetScope: 'board-offset' | 'proposal-vertex';
  readonly xCm: number;
  readonly yCm: number;
  readonly onCommitCm: (nextXCm: number, nextYCm: number) => void;
}

/**
 * NP2-W2 — Floating Precision Numeric Input HUD for Pattern Atelier.
 *
 * Allows direct keyboard entry of exact X/Y board offsets (or contour vertex coordinates)
 * in cm, mm, or inches with Tab navigation and Enter commit.
 */
export const PatternNumericHud: React.FC<PatternNumericHudProps> = React.memo(
  ({ targetLabel, targetScope, xCm, yCm, onCommitCm }) => {
    const [unit, setUnit] = useState<CadDisplayUnit>('cm');
    const [xDraft, setXDraft] = useState<string>('');
    const [yDraft, setYDraft] = useState<string>('');

    useEffect(() => {
      const decimals = unit === 'mm' ? 1 : 2;
      setXDraft(cmToDisplayUnit(xCm, unit).toFixed(decimals));
      setYDraft(cmToDisplayUnit(yCm, unit).toFixed(decimals));
    }, [xCm, yCm, unit]);

    const handleCommit = () => {
      const parsedX = Number(xDraft);
      const parsedY = Number(yDraft);
      if (!Number.isFinite(parsedX) || !Number.isFinite(parsedY)) return;
      onCommitCm(displayUnitToCm(parsedX, unit), displayUnitToCm(parsedY, unit));
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleCommit();
        (e.currentTarget as HTMLInputElement).blur();
      } else if (e.key === 'Escape') {
        const decimals = unit === 'mm' ? 1 : 2;
        setXDraft(cmToDisplayUnit(xCm, unit).toFixed(decimals));
        setYDraft(cmToDisplayUnit(yCm, unit).toFixed(decimals));
        (e.currentTarget as HTMLInputElement).blur();
      }
    };

    return (
      <div
        data-testid="pattern-numeric-hud"
        className="absolute bottom-2.5 left-2.5 z-20 bg-white/95 border border-neutral-300/90 shadow-md rounded-md px-2 py-1.5 flex items-center gap-2 text-[10px] font-mono text-neutral-800"
      >
        <span className="inline-flex items-center gap-1 text-neutral-500 max-w-[110px] truncate" title={targetLabel}>
          <Crosshair className="w-3 h-3 shrink-0 text-neutral-600" />
          <span className="truncate font-sans font-medium text-neutral-700">{targetLabel}</span>
        </span>

        <label className="inline-flex items-center gap-1">
          <span className="text-neutral-500">X</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="X coordinate"
            data-testid="numeric-hud-x"
            value={xDraft}
            onChange={e => setXDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-14 h-5 px-1 bg-neutral-50 border border-neutral-300 rounded-xs text-right tabular-nums text-neutral-900 focus:bg-white focus:border-neutral-800 focus:outline-none"
          />
        </label>

        <label className="inline-flex items-center gap-1">
          <span className="text-neutral-500">Y</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Y coordinate"
            data-testid="numeric-hud-y"
            value={yDraft}
            onChange={e => setYDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-14 h-5 px-1 bg-neutral-50 border border-neutral-300 rounded-xs text-right tabular-nums text-neutral-900 focus:bg-white focus:border-neutral-800 focus:outline-none"
          />
        </label>

        <select
          aria-label="Numeric HUD display unit"
          data-testid="numeric-hud-unit"
          value={unit}
          onChange={e => setUnit(e.target.value as CadDisplayUnit)}
          className="h-5 px-1 bg-neutral-50 border border-neutral-300 rounded-xs text-[10px] text-neutral-700 cursor-pointer"
        >
          <option value="cm">cm</option>
          <option value="mm">mm</option>
          <option value="in">in</option>
        </select>

        <button
          type="button"
          onClick={handleCommit}
          data-testid="numeric-hud-apply"
          title={`Commit ${targetScope === 'proposal-vertex' ? 'proposal vertex coordinate' : 'board placement'} (Enter)`}
          aria-label="Apply numeric coordinates"
          className="h-5 w-5 rounded-xs bg-neutral-900 text-white hover:bg-neutral-800 inline-flex items-center justify-center cursor-pointer shrink-0"
        >
          <Check className="w-3 h-3" />
        </button>
      </div>
    );
  }
);

PatternNumericHud.displayName = 'PatternNumericHud';
