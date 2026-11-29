/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C2 — Structured 7-Category Construction Feature Binding Editor.
 *
 * Replaces the legacy hardcoded `'closure'`-only feature creator in
 * `DesignSpecificationView.tsx` with explicit support for all 7 canonical categories
 * (`closure`, `waistband`, `pocket`, `hem`, `dart`, `vent`, `neckline`), surfacing
 * conservative piece-code & seam-role bindings from `buildStructuredFeatureBindings`.
 */

import React, { useMemo, useState } from 'react';
import { Plus, Tag, Trash2 } from 'lucide-react';
import type { DesignSpecification, GarmentConstructionFeature, PatternPiece } from '../../types';
import {
  CONSTRUCTION_FEATURE_CATEGORIES,
  type ConstructionFeatureCategory
} from '../pattern-workspace/contracts/wp-c-shared-contracts';
import { buildStructuredFeatureBindings } from './design-intent-bridge';

export interface DesignFeatureBindingEditorProps {
  readonly spec: DesignSpecification;
  readonly pieces?: readonly Pick<PatternPiece, 'id' | 'pieceCode' | 'name' | 'seams'>[];
  readonly onAddFeature: (feature: GarmentConstructionFeature) => void;
  readonly onRemoveFeature: (featureId: string) => void;
}

const CATEGORY_LABELS: Readonly<Record<ConstructionFeatureCategory, string>> = {
  closure: 'Closure (Zipper / Buttons / Placket)',
  waistband: 'Waistband / Facing',
  pocket: 'Pocket',
  hem: 'Hem Finish',
  dart: 'Dart / Shaping',
  vent: 'Vent / Kick Pleat',
  neckline: 'Neckline / Collar'
};

export const DesignFeatureBindingEditor: React.FC<DesignFeatureBindingEditorProps> = ({
  spec,
  pieces = [],
  onAddFeature,
  onRemoveFeature
}) => {
  const [category, setCategory] = useState<ConstructionFeatureCategory>('closure');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [patternImpact, setPatternImpact] = useState('');

  const bindings = useMemo(
    () => buildStructuredFeatureBindings(spec, pieces),
    [spec, pieces]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const newFeature: GarmentConstructionFeature = {
      id: `feat-${category}-${Date.now().toString(36)}`,
      category,
      name: trimmedName,
      description:
        description.trim() || `${CATEGORY_LABELS[category]} detail specified in Design Specification.`,
      patternImpact:
        patternImpact.trim() || 'Requires matching seam allowance, notch alignment, and construction check.'
    };
    onAddFeature(newFeature);
    setName('');
    setDescription('');
    setPatternImpact('');
  };

  return (
    <div
      data-testid="design-feature-binding-editor"
      className="space-y-3 text-xs text-neutral-800"
    >
      {/* Existing Structured Feature Bindings */}
      <div className="space-y-2">
        {bindings.length === 0 ? (
          <div className="p-2.5 rounded-xs border border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500">
            No construction features declared yet. Add a structured feature below across any of the
            7 garment categories.
          </div>
        ) : (
          bindings.map(binding => (
            <div
              key={binding.featureId}
              data-testid={`feature-binding-card-${binding.category}`}
              className="p-2.5 rounded-xs border border-neutral-200 bg-white space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.25 rounded-xs bg-neutral-900 text-white font-mono text-[9px] uppercase">
                      <Tag className="w-2.5 h-2.5" />
                      {binding.category}
                    </span>
                    <span className="px-1.5 py-0.25 rounded-xs bg-neutral-100 border border-neutral-200 font-mono text-[9px] text-neutral-700">
                      {binding.provenance}
                    </span>
                    <span className="font-semibold text-[11.5px] text-neutral-900">
                      {binding.name}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-neutral-700 leading-snug">
                    {binding.description}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`remove-feature-${binding.featureId}`}
                  onClick={() => onRemoveFeature(binding.featureId)}
                  aria-label={`Remove ${binding.name}`}
                  className="p-1 text-neutral-400 hover:text-rose-700 cursor-pointer shrink-0 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="text-[10px] text-neutral-600">
                <strong className="text-neutral-800">Pattern Impact:</strong> {binding.patternImpact}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono text-[9.5px]">
                <span className="text-neutral-500">Bound Pieces:</span>
                {binding.targetPieceCodes.length > 0 ? (
                  binding.targetPieceCodes.map(code => (
                    <span
                      key={code}
                      className="px-1.5 py-0.25 rounded-xs bg-indigo-50 text-indigo-900 border border-indigo-200"
                    >
                      {code}
                    </span>
                  ))
                ) : (
                  <span className="text-neutral-500 italic">No drafted pieces matched</span>
                )}
                <span className="text-neutral-300">|</span>
                <span className="text-neutral-500">Seam Roles:</span>
                {binding.seamRoles.map(role => (
                  <span
                    key={role}
                    className="px-1.5 py-0.25 rounded-xs bg-neutral-100 text-neutral-700 border border-neutral-200"
                  >
                    {role}
                  </span>
                ))}
              </div>

              <div className="text-[9.5px] text-neutral-500 border-t border-neutral-100 pt-1">
                {binding.advisoryEngineeringNote}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add New Structured Feature Form (All 7 Categories) */}
      <form
        onSubmit={handleSubmit}
        data-testid="add-feature-binding-form"
        className="p-2.5 rounded-xs border border-neutral-200 bg-neutral-50/80 space-y-2"
      >
        <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
          Add Construction Feature (7 Categories)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="space-y-0.5 block">
            <span className="font-mono text-[9.5px] text-neutral-600">Category</span>
            <select
              data-testid="feature-category-select"
              value={category}
              onChange={e => setCategory(e.target.value as ConstructionFeatureCategory)}
              className="w-full px-2 py-1.5 rounded-xs border border-neutral-300 bg-white text-[11px] text-neutral-900"
            >
              {CONSTRUCTION_FEATURE_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-0.5 block">
            <span className="font-mono text-[9.5px] text-neutral-600">Feature Name</span>
            <input
              type="text"
              data-testid="feature-name-input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g., Center-Back Kick Vent"
              className="w-full px-2 py-1.5 rounded-xs border border-neutral-300 bg-white text-[11px] text-neutral-900"
            />
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="space-y-0.5 block">
            <span className="font-mono text-[9.5px] text-neutral-600">Specification Detail</span>
            <input
              type="text"
              data-testid="feature-description-input"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="e.g., 16 cm overlapped vent at CB hem"
              className="w-full px-2 py-1.5 rounded-xs border border-neutral-300 bg-white text-[11px] text-neutral-900"
            />
          </label>
          <label className="space-y-0.5 block">
            <span className="font-mono text-[9.5px] text-neutral-600">Pattern Impact</span>
            <input
              type="text"
              data-testid="feature-impact-input"
              value={patternImpact}
              onChange={e => setPatternImpact(e.target.value)}
              placeholder="e.g., Adds 4 cm vent extension on Back CB seam"
              className="w-full px-2 py-1.5 rounded-xs border border-neutral-300 bg-white text-[11px] text-neutral-900"
            />
          </label>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="feature-add-submit-btn"
            disabled={!name.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-neutral-900 hover:bg-neutral-800 disabled:bg-neutral-300 text-white font-mono text-[10px] font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Add {category} Feature</span>
          </button>
        </div>
      </form>
    </div>
  );
};
