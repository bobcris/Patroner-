/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { BodyMeasurements, DesignSpecification, StandardSize } from '../../types';
import {
  STANDARD_SIZING_SYSTEM,
  calculateGarmentDimensions,
  calculateBodiceGarmentDimensions,
  calculateSleeveGarmentDimensions,
  validateBodyMeasurements,
  validateBodiceMeasurements,
  validateSleeveMeasurements
} from '../../engine/measurements/standards';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Compass, CheckCircle2, AlertTriangle, ArrowRight, Scissors, ShieldCheck } from 'lucide-react';
import {
  isCadDraftingSupportedCategory,
  MeasurementApprovalStatus,
  MeasurementOrigin,
  MeasurementProvenanceEvidence,
  NON_APPROVABLE_PRODUCTION_MEASUREMENT_ORIGINS,
  transitionMeasurementProvenance,
  validateMeasurementProvenanceEvidence
} from '../../engine/production';
import { useOptionalPatternProposalSummary } from '../pattern-workspace/PatternProposalSummaryContext';
import { buildFabricEaseClaritySummary } from '../design-specification/design-intent-bridge';
import { FabricMechanicsAndEaseCard } from '../design-specification/FabricMechanicsAndEaseCard';

interface MeasurementWorkspaceProps {
  currentMeasurements: BodyMeasurements;
  activeSize: StandardSize | 'custom';
  currentSpec: DesignSpecification;
  measurementProvenance?: MeasurementOrigin;
  measurementApprovalState?: MeasurementApprovalStatus;
  measurementProvenanceEvidence?: MeasurementProvenanceEvidence;
  measurementRevisionId?: string;
  onUpdateMeasurements: (
    m: BodyMeasurements,
    sizeLabel: StandardSize | 'custom',
    provenance?: MeasurementOrigin
  ) => void;
  onUpdateMeasurementApproval?: (state: MeasurementApprovalStatus) => void;
  onUpdateMeasurementProvenance?: (
    origin: MeasurementOrigin,
    evidence?: MeasurementProvenanceEvidence
  ) => void;
  onNavigateToCAD: () => void;
}

export const MeasurementWorkspace: React.FC<MeasurementWorkspaceProps> = ({
  currentMeasurements,
  activeSize,
  currentSpec,
  measurementProvenance = 'standard-chart',
  measurementApprovalState = 'unverified',
  measurementProvenanceEvidence,
  measurementRevisionId = 'meas-rev-1',
  onUpdateMeasurements,
  onUpdateMeasurementApproval,
  onUpdateMeasurementProvenance,
  onNavigateToCAD
}) => {
  const [selectedSize, setSelectedSize] = useState<StandardSize | 'custom'>(activeSize);
  const [measurements, setMeasurements] = useState<BodyMeasurements>(currentMeasurements);

  // Keep local editor synchronized when measurements or active size update from shared workspace context
  useEffect(() => {
    setSelectedSize(activeSize);
    setMeasurements(currentMeasurements);
  }, [activeSize, currentMeasurements]);
  const [targetVerifiedOrigin, setTargetVerifiedOrigin] = useState<MeasurementOrigin>(
    measurementProvenance === 'physically-measured' ||
      measurementProvenance === 'operator-confirmed' ||
      measurementProvenance === 'user-entered' ||
      measurementProvenance === 'imported'
      ? measurementProvenance
      : 'physically-measured'
  );
  const [operatorNameInput, setOperatorNameInput] = useState<string>(
    measurementProvenanceEvidence?.operatorName ?? ''
  );
  const [measurementSourceInput, setMeasurementSourceInput] = useState<string>(
    measurementProvenanceEvidence?.measurementSource ?? ''
  );
  const [sessionReferenceInput, setSessionReferenceInput] = useState<string>(
    measurementProvenanceEvidence?.sessionReference ?? ''
  );
  const [provenanceError, setProvenanceError] = useState<string | null>(null);

  const isBodice = currentSpec.garmentCategory === 'bodice';
  const bodiceValidation = isBodice ? validateBodiceMeasurements(measurements) : { isValid: true, errors: [], warnings: [] };
  const sleeveValidation = isBodice ? validateSleeveMeasurements(measurements) : { isValid: true, errors: [], warnings: [] };
  const skirtValidation = !isBodice ? validateBodyMeasurements(measurements) : { isValid: true, errors: [], warnings: [] };

  const validation = {
    isValid: isBodice ? (bodiceValidation.isValid && sleeveValidation.isValid) : skirtValidation.isValid,
    errors: isBodice ? [...bodiceValidation.errors, ...sleeveValidation.errors] : skirtValidation.errors,
    warnings: isBodice ? [...bodiceValidation.warnings, ...sleeveValidation.warnings] : skirtValidation.warnings
  };

  const garmentDims = !isBodice
    ? calculateGarmentDimensions(measurements, currentSpec.easeProfile, currentSpec.fabric, {
        targetLengthCm: currentSpec.lengthCm,
        explicitEaseCm: currentSpec.explicitEaseCm
      })
    : {
        garmentWaistCm: measurements.waist + (currentSpec.explicitEaseCm?.waist ?? 4),
        garmentHipCm: measurements.lowHip + (currentSpec.explicitEaseCm?.hip ?? 5),
        totalLengthCm: currentSpec.lengthCm,
        appliedWaistEaseCm: currentSpec.explicitEaseCm?.waist ?? 4,
        appliedHipEaseCm: currentSpec.explicitEaseCm?.hip ?? 5
      };
  
  const bodiceDims = isBodice
    ? calculateBodiceGarmentDimensions(measurements, currentSpec.easeProfile, currentSpec.fabric, {
        targetLengthCm: currentSpec.lengthCm,
        explicitEaseCm: currentSpec.explicitEaseCm
      })
    : null;
  const sleeveDims = isBodice ? calculateSleeveGarmentDimensions(measurements, currentSpec.sleeveEaseStrategy ?? 'classic', currentSpec.fabric) : null;

  const fabricEaseClarity = useMemo(
    () =>
      buildFabricEaseClaritySummary({
        spec: currentSpec,
        measurements,
        sleeveEaseStrategy: currentSpec.sleeveEaseStrategy ?? 'classic'
      }),
    [currentSpec, measurements]
  );

  const handleSelectStandardSize = (size: StandardSize) => {
    setSelectedSize(size);
    const standardValues: BodyMeasurements = {
      ...STANDARD_SIZING_SYSTEM.sizes[size],
      skirtLength: currentSpec.lengthCm || STANDARD_SIZING_SYSTEM.sizes[size].skirtLength
    };
    setMeasurements(standardValues);
    setProvenanceError(null);
    onUpdateMeasurements(standardValues, size, 'standard-chart');
  };

  const handleCustomFieldChange = (field: keyof BodyMeasurements, val: number) => {
    const updated: BodyMeasurements = {
      ...measurements,
      [field]: val
    };
    setSelectedSize('custom');
    setMeasurements(updated);
    setProvenanceError(null);
    // Editing a numeric field on standard-chart transitions to 'user-entered' (unverified bespoke draft),
    // never automatically to 'physically-measured'.
    onUpdateMeasurements(updated, 'custom', 'user-entered');
  };

  const activeEvidence: MeasurementProvenanceEvidence | undefined =
    measurementProvenanceEvidence ??
    (operatorNameInput.trim() || measurementSourceInput.trim()
      ? {
          operatorName: operatorNameInput.trim(),
          measurementSource: measurementSourceInput.trim(),
          sessionReference: sessionReferenceInput.trim() || undefined,
          recordedAt: new Date().toISOString()
        }
      : undefined);

  const evidenceValidation = validateMeasurementProvenanceEvidence(
    measurementProvenance,
    activeEvidence
  );

  const canApproveMeasurements =
    validation.isValid &&
    !NON_APPROVABLE_PRODUCTION_MEASUREMENT_ORIGINS.has(measurementProvenance) &&
    evidenceValidation.isValid;

  const handleRecordProvenanceEvidence = () => {
    const candidateEvidence: MeasurementProvenanceEvidence = {
      operatorName: operatorNameInput.trim(),
      measurementSource: measurementSourceInput.trim(),
      sessionReference: sessionReferenceInput.trim() || undefined,
      recordedAt: new Date().toISOString()
    };
    const transitionResult = transitionMeasurementProvenance(
      measurementProvenance,
      targetVerifiedOrigin,
      candidateEvidence
    );
    if (!transitionResult.isValid) {
      setProvenanceError(transitionResult.reason ?? 'Invalid provenance transition.');
      return;
    }
    setProvenanceError(null);
    onUpdateMeasurementProvenance?.(transitionResult.nextOrigin, transitionResult.evidence);
  };

  const proposalSummary = useOptionalPatternProposalSummary();
  const hasActiveAtelierProposal = Boolean(proposalSummary?.summary.hasActiveProposal);
  const isAtelierProposalDrifted = Boolean(
    proposalSummary && proposalSummary.summary.driftStatus !== 'aligned'
  );

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-neutral-200 pb-6 gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs uppercase tracking-widest text-neutral-500 font-mono">Module 03</span>
            <span className="text-neutral-300">/</span>
            <Badge variant="dark" size="sm">Anthropometric Engine</Badge>
            <span className="text-neutral-400 font-mono text-xs">INTERNAL UNIT: CENTIMETRES (CM)</span>
          </div>
          <h2 className="text-2xl lg:text-3xl font-serif font-bold text-neutral-900 tracking-tight">
            Measurement &amp; Sizing Engine
          </h2>
          <p className="text-sm text-neutral-600 mt-1 max-w-2xl">
            Strict separation between anatomical body measurements, mechanical ease, and finished garment pattern dimensions.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={onNavigateToCAD}
          icon={<Scissors className="w-4 h-4" />}
          className="font-mono text-xs uppercase tracking-wider"
        >
          Draft in Pattern CAD <ArrowRight className="w-3.5 h-3.5 ml-1" />
        </Button>
      </div>

      {/* WP-B5: Read-Only Cross-Environment Revision Drift Disclosure */}
      {(hasActiveAtelierProposal || isAtelierProposalDrifted) && proposalSummary && (
        <div
          data-testid="wpb5-measurement-drift-notice"
          className={`border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            isAtelierProposalDrifted
              ? 'border-amber-400 bg-amber-50 text-amber-950'
              : 'border-indigo-200 bg-indigo-50/70 text-indigo-950'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="space-y-0.5">
              <div className="font-semibold uppercase tracking-wider text-[10px]">
                {isAtelierProposalDrifted
                  ? 'Pattern Atelier Proposal Stale After Source Change'
                  : 'Active Pattern Atelier Proposal Present'}
              </div>
              <p className="text-[11px] leading-snug">
                {proposalSummary.summary.driftSummaryMessage} Changing body measurements or active size marks
                downstream proposals stale without silently rewriting or discarding proposal history.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={proposalSummary.openPayloadV3Drawer}
            className="border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-stone-800 shrink-0"
          >
            Inspect Drift &amp; Payload v3
          </button>
        </div>
      )}

      {!isCadDraftingSupportedCategory(currentSpec.garmentCategory) && (
        <div className="bg-amber-50 border border-amber-300 rounded-sm p-4 text-xs font-mono text-amber-950">
          <strong>SPECS ONLY NOTICE:</strong> Anthropometric body inputs below can be edited and staged, but deterministic CAD block ease projections are currently calibrated only for{' '}
          <strong>skirt</strong> and <strong>bodice</strong> garments (category{' '}
          <strong className="uppercase">{currentSpec.garmentCategory}</strong> block pending).
        </div>
      )}

      {/* Sizing Standard Citation & Explicit Measurement Provenance/Approval Banner */}
      <div className="bg-stone-50 border border-stone-200 rounded-sm p-4 text-xs flex flex-col gap-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono">
              <span className="font-semibold text-neutral-900">REFERENCE STANDARD:</span>
              <span className="text-neutral-700">{STANDARD_SIZING_SYSTEM.system}</span>
              <Badge variant="neutral" size="sm">ISO 13402</Badge>
              <span className="text-neutral-400">|</span>
              <span className="text-neutral-600">REV: {measurementRevisionId}</span>
            </div>
            <p className="text-neutral-600 text-[11px]">
              {STANDARD_SIZING_SYSTEM.description}
            </p>
          </div>
          <div className="text-[11px] font-mono text-neutral-500">
            MODE: {selectedSize === 'custom' ? 'CUSTOM BESPOKE PROFILE' : `STANDARD SIZE ${selectedSize}`}
          </div>
        </div>

        <div className="pt-3 border-t border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3 font-mono">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-neutral-500">ACTIVE PROVENANCE:</span>
            <Badge
              variant={
                NON_APPROVABLE_PRODUCTION_MEASUREMENT_ORIGINS.has(measurementProvenance)
                  ? 'neutral'
                  : 'dark'
              }
              size="sm"
            >
              {measurementProvenance}
            </Badge>

            {measurementProvenanceEvidence?.operatorName && (
              <span className="text-[11px] text-neutral-700">
                OPERATOR: <strong>{measurementProvenanceEvidence.operatorName}</strong> ({measurementProvenanceEvidence.measurementSource})
              </span>
            )}

            <span className="text-neutral-400">|</span>
            <span className="text-neutral-500">APPROVAL STATE:</span>
            <Badge
              variant={
                measurementApprovalState === 'approved'
                  ? 'success'
                  : measurementApprovalState === 'rejected'
                  ? 'danger'
                  : 'warning'
              }
              size="sm"
            >
              {measurementApprovalState.toUpperCase()}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            {measurementApprovalState === 'approved' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onUpdateMeasurementApproval?.('unverified')}
                className="text-xs font-mono"
              >
                Mark Unverified
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={!canApproveMeasurements}
                onClick={() => {
                  if (canApproveMeasurements) {
                    onUpdateMeasurementApproval?.('approved');
                  }
                }}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                className="text-xs font-mono uppercase"
              >
                Approve Measurement Set (Local Operator)
              </Button>
            )}
          </div>
        </div>

        {/* Evidence-Based Provenance Declaration & Upgrade Control (AUDIT-04.6.2.3.5-05) */}
        <div className="pt-3 border-t border-stone-200 bg-white/80 p-3 rounded border border-stone-200/80 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="font-mono text-[11px] font-semibold text-neutral-900">
              MEASUREMENT PROVENANCE &amp; OPERATOR EVIDENCE DECLARATION
            </div>
            <span className="text-[11px] text-neutral-500 font-mono">
              {NON_APPROVABLE_PRODUCTION_MEASUREMENT_ORIGINS.has(measurementProvenance)
                ? `Approval blocked for '${measurementProvenance}' — record verified measurement source & operator evidence below`
                : 'Verified measurement provenance active'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs font-mono">
            <div>
              <label htmlFor="select-target-provenance" className="block text-[10px] text-neutral-500 mb-1">
                VERIFIED ORIGIN TYPE
              </label>
              <select
                id="select-target-provenance"
                aria-label="Target Verified Measurement Provenance"
                value={targetVerifiedOrigin}
                onChange={e => setTargetVerifiedOrigin(e.target.value as MeasurementOrigin)}
                className="w-full text-xs px-2 py-1.5 border border-stone-300 rounded bg-white text-neutral-900 font-semibold"
              >
                <option value="physically-measured">physically-measured (Direct Tape)</option>
                <option value="operator-confirmed">operator-confirmed (Confirmed Fit)</option>
                <option value="user-entered">user-entered (Bespoke Operator)</option>
                <option value="imported">imported (External Body Scan)</option>
              </select>
            </div>

            <div>
              <label htmlFor="input-operator-name" className="block text-[10px] text-neutral-500 mb-1">
                OPERATOR / PATTERNMAKER NAME
              </label>
              <input
                id="input-operator-name"
                type="text"
                placeholder="e.g. E. Rostova (Atelier Lead)"
                value={operatorNameInput}
                onChange={e => setOperatorNameInput(e.target.value)}
                className="w-full text-xs px-2 py-1.5 border border-stone-300 rounded bg-white text-neutral-900"
              />
            </div>

            <div>
              <label htmlFor="input-measurement-source" className="block text-[10px] text-neutral-500 mb-1">
                MEASUREMENT SOURCE / METHOD
              </label>
              <input
                id="input-measurement-source"
                type="text"
                placeholder="e.g. Direct tape on client / dress form"
                value={measurementSourceInput}
                onChange={e => setMeasurementSourceInput(e.target.value)}
                className="w-full text-xs px-2 py-1.5 border border-stone-300 rounded bg-white text-neutral-900"
              />
            </div>

            <div className="flex flex-col justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRecordProvenanceEvidence}
                className="w-full text-xs font-mono"
              >
                Record Evidence &amp; Set Provenance
              </Button>
            </div>
          </div>

          {provenanceError && (
            <div className="text-[11px] font-mono text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded">
              {provenanceError}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column: Size Selector & Body Measurement Inputs */}
        <div className="lg:col-span-7 space-y-6">
          {/* Standard Size Selector Pills */}
          <div className="bg-white border border-neutral-200 rounded-sm p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider font-mono text-neutral-900">
                1. Standard Sizing Chart (XS – XXL)
              </h3>
              <span className="text-[10px] text-neutral-400 font-mono">EU BASE</span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(['XS', 'S', 'M', 'L', 'XL', 'XXL'] as StandardSize[]).map(size => {
                const isSelected = selectedSize === size;
                const sizeData = STANDARD_SIZING_SYSTEM.sizes[size];
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => handleSelectStandardSize(size)}
                    className={`p-3 text-center rounded border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-neutral-900 bg-neutral-900 text-white shadow-xs'
                        : 'border-neutral-200 bg-neutral-50/50 hover:bg-neutral-100 text-neutral-800'
                    }`}
                  >
                    <span className="text-sm font-bold font-mono block">{size}</span>
                    <span className="text-[10px] font-mono block opacity-80 mt-1">W: {sizeData.waist}cm</span>
                    <span className="text-[10px] font-mono block opacity-80">H: {sizeData.lowHip}cm</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Anatomical Measurement Inputs */}
          <div className="bg-white border border-neutral-200 rounded-sm p-6 shadow-2xs space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider font-mono text-neutral-900 flex items-center gap-2">
                <Compass className="w-4 h-4 text-neutral-500" />
                2. Anatomical Body Measurements (cm)
              </h3>
              <span className="text-[11px] font-mono text-neutral-500">
                {selectedSize === 'custom' ? 'CUSTOM INPUTS' : 'DERIVED FROM SIZING TABLE'}
              </span>
            </div>

            <div className="space-y-4 text-xs" data-testid="measurement-inputs-container">
            {isBodice ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs" data-testid="measurement-inputs-grid">
                <div>
                  <label htmlFor="input-bust" className="block text-neutral-700 font-medium mb-1">
                    Full Bust Girth
                  </label>
                  <div className="relative">
                    <input
                      id="input-bust"
                      type="number"
                      step="0.5"
                      min="65"
                      max="160"
                      value={measurements.bust}
                      onChange={e => handleCustomFieldChange('bust', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Fullest horizontal line over bust apex</span>
                </div>

                <div>
                  <label htmlFor="input-waist" className="block text-neutral-700 font-medium mb-1">
                    Natural Waist Girth
                  </label>
                  <div className="relative">
                    <input
                      id="input-waist"
                      type="number"
                      step="0.5"
                      min="45"
                      max="150"
                      value={measurements.waist}
                      onChange={e => handleCustomFieldChange('waist', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Narrowest torso circumference</span>
                </div>

                <div>
                  <label htmlFor="input-biceps" className="block text-neutral-700 font-medium mb-1">
                    Biceps Girth (Upper Arm)
                  </label>
                  <div className="relative">
                    <input
                      id="input-biceps"
                      type="number"
                      step="0.5"
                      min="18"
                      max="55"
                      value={measurements.bicepsCircumference ?? 28}
                      onChange={e => handleCustomFieldChange('bicepsCircumference', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Fullest upper arm circumference</span>
                </div>

                <div>
                  <label htmlFor="input-wrist" className="block text-neutral-700 font-medium mb-1">
                    Wrist Girth
                  </label>
                  <div className="relative">
                    <input
                      id="input-wrist"
                      type="number"
                      step="0.5"
                      min="12"
                      max="30"
                      value={measurements.wristCircumference ?? 16}
                      onChange={e => handleCustomFieldChange('wristCircumference', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Circumference over wrist bone</span>
                </div>

                <div>
                  <label htmlFor="input-sleeve-length" className="block text-neutral-700 font-medium mb-1">
                    Sleeve Length (Shoulder to Wrist)
                  </label>
                  <div className="relative">
                    <input
                      id="input-sleeve-length"
                      type="number"
                      step="0.5"
                      min="40"
                      max="75"
                      value={measurements.sleeveLength ?? 59}
                      onChange={e => handleCustomFieldChange('sleeveLength', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Shoulder tip over slightly bent elbow</span>
                </div>

                <div>
                  <label htmlFor="input-elbow-length" className="block text-neutral-700 font-medium mb-1">
                    Arm Length to Elbow
                  </label>
                  <div className="relative">
                    <input
                      id="input-elbow-length"
                      type="number"
                      step="0.5"
                      min="24"
                      max="45"
                      value={measurements.armLengthToElbow ?? 34}
                      onChange={e => handleCustomFieldChange('armLengthToElbow', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Shoulder tip to elbow point</span>
                </div>

                <div>
                  <label htmlFor="input-across-back" className="block text-neutral-700 font-medium mb-1">
                    Across Back Width
                  </label>
                  <div className="relative">
                    <input
                      id="input-across-back"
                      type="number"
                      step="0.5"
                      min="28"
                      max="55"
                      value={measurements.acrossBack}
                      onChange={e => handleCustomFieldChange('acrossBack', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Width between posterior arm creases</span>
                </div>

                <div>
                  <label htmlFor="input-shoulder" className="block text-neutral-700 font-medium mb-1">
                    Shoulder Seam Length
                  </label>
                  <div className="relative">
                    <input
                      id="input-shoulder"
                      type="number"
                      step="0.5"
                      min="9"
                      max="18"
                      value={measurements.shoulderLength}
                      onChange={e => handleCustomFieldChange('shoulderLength', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Side neck point to acromion tip</span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs" data-testid="measurement-inputs-grid">
                <div>
                  <label htmlFor="input-waist" className="block text-neutral-700 font-medium mb-1">
                    Natural Waist Girth
                  </label>
                  <div className="relative">
                    <input
                      id="input-waist"
                      type="number"
                      step="0.5"
                      min="45"
                      max="150"
                      value={measurements.waist}
                      onChange={e => handleCustomFieldChange('waist', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Narrowest point of torso</span>
                </div>

                <div>
                  <label htmlFor="input-lowhip" className="block text-neutral-700 font-medium mb-1">
                    Low Hip Girth (Fullest)
                  </label>
                  <div className="relative">
                    <input
                      id="input-lowhip"
                      type="number"
                      step="0.5"
                      min="60"
                      max="180"
                      value={measurements.lowHip}
                      onChange={e => handleCustomFieldChange('lowHip', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Fullest horizontal line over buttocks</span>
                </div>

                <div>
                  <label htmlFor="input-wth" className="block text-neutral-700 font-medium mb-1">
                    Waist to Hip Depth
                  </label>
                  <div className="relative">
                    <input
                      id="input-wth"
                      type="number"
                      step="0.5"
                      min="14"
                      max="30"
                      value={measurements.waistToHip}
                      onChange={e => handleCustomFieldChange('waistToHip', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Vertical drop from waist to low hip</span>
                </div>

                <div>
                  <label htmlFor="input-length" className="block text-neutral-700 font-medium mb-1">
                    Garment Length (Waist to Hem)
                  </label>
                  <div className="relative">
                    <input
                      id="input-length"
                      type="number"
                      step="1"
                      min="30"
                      max="120"
                      value={measurements.skirtLength}
                      onChange={e => handleCustomFieldChange('skirtLength', parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 pr-10 border border-neutral-300 rounded font-mono font-semibold text-neutral-900 bg-white"
                    />
                    <span className="absolute right-3 top-2.5 text-neutral-400 font-mono text-xs">cm</span>
                  </div>
                  <span className="text-[10px] text-neutral-400 block mt-1">Target design length</span>
                </div>
              </div>
            )}

            {/* Validation Feedback */}
            {!validation.isValid && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800 space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  Measurement Bounds Error
                </div>
                {validation.errors.map((err, i) => (
                  <p key={i} className="text-[11px]">• {err}</p>
                ))}
              </div>
            )}

            {validation.warnings.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800 space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Anthropometric Warning
                </div>
                {validation.warnings.map((warn, i) => (
                  <p key={i} className="text-[11px]">• {warn}</p>
                ))}
              </div>
            )}

            {validation.isValid && validation.warnings.length === 0 && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Measurements verified within valid anthropometric ranges.</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Three-Way Dimension Breakdown */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-neutral-200 rounded-sm p-6 shadow-2xs space-y-6">
            <div className="border-b border-neutral-100 pb-3">
              <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 block">
                MATHEMATICAL RECONCILIATION
              </span>
              <h3 className="text-sm font-semibold uppercase tracking-wider font-mono text-neutral-900 mt-0.5">
                Body vs. Garment vs. Pattern Dimensions
              </h3>
            </div>

            {/* Reconciliation Cards */}
            <div className="space-y-3 font-mono text-xs">
              {isBodice && bodiceDims ? (
                <>
                  {/* Bust Tier */}
                  <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                      <span>BUSTLINE TIER</span>
                      <Badge variant="neutral" size="sm">EASE: {currentSpec.easeProfile.toUpperCase()}</Badge>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between text-neutral-600">
                        <span>1. Body Dimension (Naked):</span>
                        <span className="font-semibold text-neutral-900">{(measurements.bust ?? 88).toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>2. Applied Bust Ease:</span>
                        <span className="font-semibold text-emerald-700">+{bodiceDims.appliedBustEaseCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-900 font-bold border-t border-dashed border-neutral-300 pt-1">
                        <span>3. Finished Garment Bust:</span>
                        <span className="text-neutral-900">{bodiceDims.garmentBustCm.toFixed(1)} cm</span>
                      </div>
                    </div>
                  </div>

                  {/* Waist Tier */}
                  <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                      <span>WAISTLINE TIER</span>
                      <Badge variant="neutral" size="sm">FITTED DART SUPPRESSION</Badge>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between text-neutral-600">
                        <span>1. Body Dimension (Naked):</span>
                        <span className="font-semibold text-neutral-900">{measurements.waist.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>2. Applied Waist Ease:</span>
                        <span className="font-semibold text-emerald-700">+{bodiceDims.appliedWaistEaseCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-900 font-bold border-t border-dashed border-neutral-300 pt-1">
                        <span>3. Finished Garment Waist:</span>
                        <span className="text-neutral-900">{bodiceDims.garmentWaistCm.toFixed(1)} cm</span>
                      </div>
                    </div>
                  </div>

                  {/* Sleeve & Biceps Tier */}
                  {sleeveDims && (
                    <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                      <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                        <span>SLEEVE &amp; BICEPS TIER</span>
                        <Badge variant="dark" size="sm">{(currentSpec.sleeveEaseStrategy ?? 'classic').toUpperCase()}</Badge>
                      </div>

                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between text-neutral-600">
                          <span>1. Biceps Girth (Naked):</span>
                          <span className="font-semibold text-neutral-900">{(sleeveDims.garmentBicepsCm - sleeveDims.appliedBicepsEaseCm).toFixed(1)} cm</span>
                        </div>
                        <div className="flex justify-between text-neutral-600">
                          <span>2. Applied Biceps Ease:</span>
                          <span className="font-semibold text-emerald-700">+{sleeveDims.appliedBicepsEaseCm.toFixed(1)} cm</span>
                        </div>
                        <div className="flex justify-between text-neutral-900 font-bold border-t border-dashed border-neutral-300 pt-1">
                          <span>3. Finished Girth at Underarm:</span>
                          <span className="text-neutral-900">{sleeveDims.garmentBicepsCm.toFixed(1)} cm</span>
                        </div>
                        <div className="flex justify-between text-neutral-600 text-[10px]">
                          <span>Target Cap Ease / Sleeve Length:</span>
                          <span className="font-mono text-neutral-800">+{sleeveDims.targetCapEaseCm.toFixed(1)} cm / {sleeveDims.totalSleeveLengthCm.toFixed(1)} cm</span>
                        </div>
                        <div className="flex justify-between text-neutral-500 text-[10px]">
                          <span>Seam Allowances:</span>
                          <span>1.2cm seams / 3.0cm hem</span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Waist Tier */}
                  <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                      <span>WAISTLINE TIER</span>
                      <Badge variant="neutral" size="sm">EASE: {currentSpec.easeProfile.toUpperCase()}</Badge>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between text-neutral-600">
                        <span>1. Body Dimension (Naked):</span>
                        <span className="font-semibold text-neutral-900">{measurements.waist.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>2. Applied Mechanical Ease:</span>
                        <span className="font-semibold text-emerald-700">+{garmentDims.appliedWaistEaseCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-900 font-bold border-t border-dashed border-neutral-300 pt-1">
                        <span>3. Finished Garment Circumference:</span>
                        <span className="text-neutral-900">{garmentDims.garmentWaistCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-500 text-[10px]">
                        <span>4. Pattern Quarter Block Cut (before dart):</span>
                        <span>{(garmentDims.garmentWaistCm / 4).toFixed(2)} cm</span>
                      </div>
                    </div>
                  </div>

                  {/* Low Hip Tier */}
                  <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                      <span>LOW HIP TIER</span>
                      <Badge variant="neutral" size="sm">FULL CONTOUR</Badge>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between text-neutral-600">
                        <span>1. Body Dimension (Naked):</span>
                        <span className="font-semibold text-neutral-900">{measurements.lowHip.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>2. Applied Mechanical Ease:</span>
                        <span className="font-semibold text-emerald-700">+{garmentDims.appliedHipEaseCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-900 font-bold border-t border-dashed border-neutral-300 pt-1">
                        <span>3. Finished Garment Circumference:</span>
                        <span className="text-neutral-900">{garmentDims.garmentHipCm.toFixed(1)} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-500 text-[10px]">
                        <span>4. Pattern Quarter Block Cut:</span>
                        <span>{(garmentDims.garmentHipCm / 4).toFixed(2)} cm</span>
                      </div>
                    </div>
                  </div>

                  {/* Length Tier */}
                  <div className="p-3 bg-neutral-50 rounded border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-neutral-800 font-semibold border-b border-neutral-200 pb-1.5">
                      <span>LENGTH &amp; ALLOWANCES</span>
                      <Badge variant="neutral" size="sm">CUT SPECS</Badge>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between text-neutral-600">
                        <span>Finished Skirt Length:</span>
                        <span className="font-semibold text-neutral-900">{garmentDims.totalLengthCm} cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>Hem Allowance (Cut Offset):</span>
                        <span className="font-semibold text-neutral-800">+3.0 cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>Waist Seam Allowance:</span>
                        <span className="font-semibold text-neutral-800">+1.0 cm</span>
                      </div>
                      <div className="flex justify-between text-neutral-600">
                        <span>Side Seam Allowance:</span>
                        <span className="font-semibold text-neutral-800">+1.5 cm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
            </div>

            {/* WP-C2: Synchronized Fabric-Adapted Ease Clarity Summary */}
            <FabricMechanicsAndEaseCard summary={fabricEaseClarity} compact />

            {/* Action to CAD */}
            <Button
              variant="primary"
              size="lg"
              onClick={onNavigateToCAD}
              className="w-full font-mono text-xs uppercase tracking-wider"
              icon={<Scissors className="w-4 h-4" />}
            >
              Open Pattern CAD Canvas
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
