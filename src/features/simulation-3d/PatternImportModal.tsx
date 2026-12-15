/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Check, FileCode2, Sparkles, Upload, X } from 'lucide-react';
import {
  autoSewImportedFrontBack,
  createSampleSvgPattern,
  importPatternFile,
  type PatternImportUnit,
  type PatternImportResult
} from './runtime/pattern-file-importer';
import type { Pattern2DDocument } from './runtime/pattern-2d-cad-engine';

interface PatternImportModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onImportDocument: (doc: Pattern2DDocument, summary: string) => void;
}

export const PatternImportModal: React.FC<PatternImportModalProps> = ({
  open,
  onClose,
  onImportDocument
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawFilename, setRawFilename] = useState<string>('');
  const [rawContent, setRawContent] = useState<string>('');
  const [unitMode, setUnitMode] = useState<PatternImportUnit>('auto');
  const [scaleMultiplier, setScaleMultiplier] = useState<number>(1.0);
  const [autoSew, setAutoSew] = useState<boolean>(true);
  const [dragOver, setDragOver] = useState<boolean>(false);

  const parsedResult = useMemo<PatternImportResult | null>(() => {
    if (!rawContent.trim() || !rawFilename) return null;
    const base = importPatternFile(rawFilename, rawContent, {
      unit: unitMode,
      scale: scaleMultiplier
    });
    if (base.ok && base.document && autoSew && base.document.sewingLines.length === 0) {
      return {
        ...base,
        document: autoSewImportedFrontBack(base.document)
      };
    }
    return base;
  }, [rawFilename, rawContent, unitMode, scaleMultiplier, autoSew]);

  const handleReadFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setRawFilename(file.name);
      setRawContent(text);
    };
    reader.readAsText(file);
  }, []);

  const handleLoadSampleSvg = useCallback(() => {
    setRawFilename('sample-tailored-bodice.svg');
    setRawContent(createSampleSvgPattern());
    setUnitMode('cm');
    setScaleMultiplier(1.0);
    setAutoSew(true);
  }, []);

  const handleApplyImport = useCallback(() => {
    if (!parsedResult || !parsedResult.ok || !parsedResult.document) return;
    onImportDocument(
      parsedResult.document,
      `Imported ${parsedResult.pieceSummaries.length} pattern piece${parsedResult.pieceSummaries.length === 1 ? '' : 's'} from ${parsedResult.format.toUpperCase()} (${parsedResult.detectedUnit}).`
    );
    onClose();
  }, [onClose, onImportDocument, parsedResult]);

  if (!open) return null;

  return (
    <div
      data-testid="sim3d-pattern-import-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Import 2D Fashion Pattern"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-xl rounded-sm bg-white border border-neutral-300 shadow-2xl text-neutral-900 overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-[#F7F5F0] border-b border-neutral-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#C2593F]" />
            <div>
              <h2 className="text-xs font-semibold tracking-tight text-neutral-900">
                Import 2D Pattern File
              </h2>
              <p className="text-[10px] text-neutral-500">
                Supports SVG, DXF / ASTM-AAMA, OBJ 2D panels, and Patroner JSON
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close import modal"
            onClick={onClose}
            className="h-7 w-7 rounded-xs hover:bg-neutral-200 text-neutral-600 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <input
            ref={fileInputRef}
            type="file"
            accept=".svg,.dxf,.aama,.obj,.json"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) {
                handleReadFile(file);
                e.target.value = '';
              }
            }}
          />

          {/* Drop Zone */}
          <div
            onDragOver={e => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleReadFile(file);
            }}
            className={`rounded-sm border-2 border-dashed p-4 text-center transition-colors ${
              dragOver
                ? 'border-[#C2593F] bg-[#FDEEE8]/50'
                : 'border-neutral-300 bg-[#FAF8F4]'
            }`}
          >
            <Upload className="w-5 h-5 mx-auto text-neutral-500 mb-1.5" />
            <p className="text-[11px] font-medium text-neutral-800">
              {rawFilename ? `Loaded: ${rawFilename}` : 'Drop a pattern file here or choose from disk'}
            </p>
            <p className="text-[10px] text-neutral-500 mt-0.5">
              .SVG (Illustrator / Seamly2D / Inkscape) · .DXF (CLO3D / Gerber / Lectra / AAMA) · .OBJ · .JSON
            </p>
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                data-testid="sim3d-import-browse-btn"
                onClick={() => fileInputRef.current?.click()}
                className="h-7 px-3 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[10.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Choose File</span>
              </button>
              <button
                type="button"
                data-testid="sim3d-import-sample-svg-btn"
                onClick={handleLoadSampleSvg}
                className="h-7 px-3 rounded-xs border border-[#C2593F]/40 bg-[#FDEEE8] hover:bg-[#F9DFD4] text-[#9E3E26] text-[10.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Load Sample SVG Bodice</span>
              </button>
            </div>
          </div>

          {/* Calibration Controls */}
          <div className="grid grid-cols-3 gap-3 p-2.5 rounded-xs bg-[#F7F5F0] border border-neutral-200">
            <label className="flex flex-col gap-1">
              <span className="text-[9.5px] font-mono uppercase text-neutral-600">Source Units</span>
              <select
                data-testid="sim3d-import-unit-select"
                value={unitMode}
                onChange={e => setUnitMode(e.target.value as PatternImportUnit)}
                className="h-7 px-2 rounded-xs border border-neutral-300 bg-white text-[10.5px] text-neutral-900"
              >
                <option value="auto">Auto-Detect</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="mm">Millimeters (mm)</option>
                <option value="in">Inches (in)</option>
                <option value="px">Pixels (96 DPI)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[9.5px] font-mono">
                <span className="uppercase text-neutral-600">Scale</span>
                <span className="font-semibold tabular-nums">{Math.round(scaleMultiplier * 100)}%</span>
              </div>
              <input
                type="range"
                data-testid="sim3d-import-scale-slider"
                min={0.25}
                max={2.5}
                step={0.05}
                value={scaleMultiplier}
                onChange={e => setScaleMultiplier(Number(e.target.value))}
                className="w-full h-1.5 mt-1.5 accent-[#C2593F] cursor-pointer"
              />
            </label>

            <label className="flex items-center gap-2 pt-3 cursor-pointer">
              <input
                type="checkbox"
                data-testid="sim3d-import-autosew-checkbox"
                checked={autoSew}
                onChange={e => setAutoSew(e.target.checked)}
                className="accent-[#C2593F]"
              />
              <span className="text-[10.5px] text-neutral-800 leading-tight">
                Auto-sew matched front &amp; back side seams
              </span>
            </label>
          </div>

          {/* Parse Preview Table */}
          {parsedResult && (
            <div className="rounded-xs border border-neutral-200 overflow-hidden">
              {!parsedResult.ok ? (
                <div className="p-3 bg-rose-50 text-rose-800 text-[11px]">
                  {parsedResult.error ?? 'Could not parse pattern file.'}
                </div>
              ) : (
                <div>
                  <div className="px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-emerald-900">
                      Parsed {parsedResult.pieceSummaries.length} pattern piece
                      {parsedResult.pieceSummaries.length === 1 ? '' : 's'} ·{' '}
                      {parsedResult.document?.sewingLines.length ?? 0} seams
                    </span>
                    <span className="font-mono text-emerald-700 uppercase">
                      {parsedResult.format} · {parsedResult.detectedUnit}
                    </span>
                  </div>
                  <div className="max-h-40 overflow-y-auto">
                    <table className="w-full text-left text-[10px] font-mono">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                        <tr>
                          <th className="px-2.5 py-1 font-medium">Piece</th>
                          <th className="px-2.5 py-1 font-medium">Dimensions</th>
                          <th className="px-2.5 py-1 font-medium">Vertices</th>
                          <th className="px-2.5 py-1 font-medium">3D Zone</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {parsedResult.pieceSummaries.map((p, idx) => (
                          <tr key={`${p.id}-${idx}`}>
                            <td className="px-2.5 py-1 font-sans font-medium text-neutral-900">
                              {p.name}
                            </td>
                            <td className="px-2.5 py-1 tabular-nums text-neutral-700">
                              {p.widthCm.toFixed(1)} × {p.heightCm.toFixed(1)} cm
                            </td>
                            <td className="px-2.5 py-1 tabular-nums text-neutral-600">
                              {p.vertexCount}
                            </td>
                            <td className="px-2.5 py-1 text-neutral-600">{p.arrangementZone}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {parsedResult.warnings.length > 0 && (
                    <div className="px-3 py-1.5 bg-amber-50 border-t border-amber-200 text-[10px] text-amber-900">
                      {parsedResult.warnings.join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#F7F5F0] border-t border-neutral-300 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-3 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-[10.5px] font-medium text-neutral-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="sim3d-import-apply-btn"
            disabled={!parsedResult?.ok}
            onClick={handleApplyImport}
            className="h-7 px-3.5 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[10.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Load onto 2D Board &amp; Sync 3D</span>
          </button>
        </div>
      </div>
    </div>
  );
};
