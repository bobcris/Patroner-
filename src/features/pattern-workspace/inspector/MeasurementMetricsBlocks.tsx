/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C5 — Extracted Precision Measurement Metric Formatting & Display Blocks
 * from `PatternAtelierInspectorPanel.tsx`.
 *
 * Strictly behavior-preserving extraction keeping all formatting precision,
 * labels, and `data-testid` attributes identical.
 */

import React from 'react';
import type {
  CubicBezierArcLengthResult,
  MeasurementClassification,
  SpaceDistanceMetrics,
  VertexAngleMeasurementResult
} from '../precision-measurement';
import type { CadInspectableEntity } from '../entity-hit-test';

export function formatUnroundedCm(value: number): string {
  if (!Number.isFinite(value)) return 'NaN';
  return Object.is(value, -0) ? '0' : String(value);
}

export function formatMetricCm(value: number | null, digits = 4): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const normalized = Object.is(value, -0) ? 0 : value;
  return `${normalized.toFixed(digits)} cm`;
}

export function formatSignedMetricCm(value: number | null, digits = 4): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const normalized = Object.is(value, -0) ? 0 : value;
  const sign = normalized > 0 ? '+' : '';
  return `${sign}${normalized.toFixed(digits)} cm`;
}

export function formatDeg(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const normalized = Object.is(value, -0) ? 0 : value;
  return `${normalized.toFixed(digits)}°`;
}

export function formatSciCm(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (value === 0) return '0 cm';
  if (Math.abs(value) < 1e-3 || Math.abs(value) >= 1e4) {
    return `${value.toExponential(2)} cm`;
  }
  return `${value.toFixed(6)} cm`;
}

export function formatClassificationBadge(classification: MeasurementClassification): string {
  switch (classification) {
    case 'algebraic-float64':
      return 'Algebraic Float64';
    case 'numerical-approximation':
      return 'Numerical Approx.';
    case 'indeterminate':
      return 'Indeterminate';
  }
}

export function getEntityKindDisplayLabel(entity: CadInspectableEntity): string {
  switch (entity.entityKind) {
    case 'vertex':
      return entity.isSharedJunction ? 'Shared Contour Vertex' : 'Contour Vertex';
    case 'bezier-handle':
      return `Bézier Control Handle (${entity.handleSlot.toUpperCase()})`;
    case 'edge':
      return 'Straight Edge Segment';
    case 'curve':
      return 'Cubic Bézier Curve';
    case 'notch':
      return 'Pattern Notch';
    case 'dart':
      return 'Dart Path';
    case 'dart-landmark':
      return `Dart Landmark (${entity.landmarkRole})`;
  }
}

export const MetricRow: React.FC<{
  label: string;
  value: React.ReactNode;
  testId?: string;
}> = ({ label, value, testId }) => (
  <div className="flex items-baseline justify-between gap-2 text-[10.5px]">
    <dt className="text-neutral-500 shrink-0">{label}</dt>
    <dd
      data-testid={testId}
      className="font-mono tabular-nums text-neutral-900 text-right truncate"
    >
      {value}
    </dd>
  </div>
);

export const SpaceDistanceBlock: React.FC<{
  title: string;
  subtitle: string;
  metrics: SpaceDistanceMetrics | null;
  unavailableReason?: string;
  testId: string;
}> = ({ title, subtitle, metrics, unavailableReason, testId }) => (
  <div
    data-testid={testId}
    className="bg-white border border-neutral-200 rounded-xs p-2 space-y-1"
  >
    <div className="flex items-baseline justify-between gap-1.5">
      <span className="text-[10px] font-semibold text-neutral-700">{title}</span>
      <span className="text-[9.5px] font-mono text-neutral-400 shrink-0">{subtitle}</span>
    </div>
    {!metrics ? (
      <p className="text-[10px] text-neutral-500 leading-snug">
        {unavailableReason ?? 'Unavailable in this coordinate space.'}
      </p>
    ) : (
      <dl className="space-y-0.5 pt-0.5">
        <MetricRow
          label="Distance"
          value={
            <span className="font-semibold text-amber-900">
              {formatMetricCm(metrics.distanceCm, 4)}
            </span>
          }
          testId={`${testId}-distance`}
        />
        <MetricRow
          label="ΔX"
          value={formatSignedMetricCm(metrics.dxCm, 4)}
          testId={`${testId}-dx`}
        />
        <MetricRow
          label="ΔY"
          value={formatSignedMetricCm(metrics.dyCm, 4)}
          testId={`${testId}-dy`}
        />
        {metrics.isCoincident ? (
          <p className="text-[10px] text-amber-800 pt-0.5 leading-snug">
            {metrics.angleIndeterminateReason ?? 'Coincident points — direction angle indeterminate.'}
          </p>
        ) : (
          metrics.angles && (
            <>
              <MetricRow
                label="Visual Incl."
                value={formatDeg(metrics.angles.visualInclinationDeg, 2)}
              />
              <MetricRow
                label="Bearing (0° N)"
                value={formatDeg(metrics.angles.compassBearingDeg, 2)}
              />
              <MetricRow
                label="Line Orient."
                value={formatDeg(metrics.angles.undirectedOrientationDeg, 2)}
              />
            </>
          )
        )}
      </dl>
    )}
  </div>
);

export const VertexAngleDetailsBlock: React.FC<{
  result: VertexAngleMeasurementResult;
  compact?: boolean;
}> = ({ result, compact = false }) => (
  <div className="space-y-2">
    <div className="bg-white border border-neutral-200 rounded-xs p-2 space-y-1">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold text-neutral-700">
          {compact ? 'Vertex Angle Preview' : 'Vertex Angle Breakdown'}
        </span>
        {result.usedHigherOrderEndpointTangent && (
          <span className="text-[9px] font-mono font-semibold text-amber-800 bg-amber-100 px-1 py-0.5 rounded-xs">
            L&apos;Hôpital
          </span>
        )}
      </div>
      <dl className="space-y-0.5">
        <MetricRow
          label="Included Angle"
          value={
            <span className="font-semibold text-neutral-900">
              {formatDeg(result.includedAngleDeg, 2)}
            </span>
          }
          testId="inspector-vertex-included-angle"
        />
        <MetricRow label="Turn Deflection" value={formatDeg(result.turnAngleDeg, 2)} />
        {result.interiorExteriorStatus === 'determined' ? (
          <>
            <MetricRow
              label="Interior Angle"
              value={
                <span className="font-semibold text-amber-900">
                  {formatDeg(result.interiorAngleDeg, 2)}
                  {result.isReflex ? ' (Reflex)' : ''}
                </span>
              }
              testId="inspector-vertex-interior-angle"
            />
            <MetricRow
              label="Exterior Angle"
              value={formatDeg(result.exteriorAngleDeg, 2)}
              testId="inspector-vertex-exterior-angle"
            />
          </>
        ) : (
          <div
            data-testid="inspector-vertex-indeterminate-notice"
            className="mt-1 p-1.5 rounded-xs bg-amber-50 border border-amber-200 text-[10px] text-amber-900 leading-snug"
          >
            <div className="font-semibold">Interior / Exterior: Indeterminate</div>
            <div>
              {result.indeterminateReason ??
                'Contour orientation could not be verified; unsigned included angle preserved.'}
            </div>
          </div>
        )}
      </dl>
    </div>

    {!compact && (
      <div className="bg-white border border-neutral-200 rounded-xs p-2 space-y-1">
        <span className="text-[10px] font-semibold text-neutral-700 block">
          Contour Orientation (Green&apos;s Theorem)
        </span>
        <dl className="space-y-0.5">
          <MetricRow label="Status" value={result.contourOrientation.status} />
          <MetricRow
            label="Signed Area"
            value={
              result.contourOrientation.algebraicSignedAreaCm2 !== null
                ? `${result.contourOrientation.algebraicSignedAreaCm2.toFixed(3)} cm²`
                : '—'
            }
          />
          <MetricRow
            label="Visual Winding"
            value={result.contourOrientation.visualWinding ?? 'Indeterminate'}
          />
          <MetricRow
            label="Incoming Seg"
            value={result.incomingSegmentId ?? '—'}
          />
          <MetricRow
            label="Outgoing Seg"
            value={result.outgoingSegmentId ?? '—'}
          />
        </dl>
      </div>
    )}
  </div>
);

export const ArcLengthSubBlock: React.FC<{
  title: string;
  result: CubicBezierArcLengthResult;
  testId: string;
}> = ({ title, result, testId }) => (
  <div
    data-testid={testId}
    className="bg-white border border-neutral-200 rounded-xs p-2 space-y-1"
  >
    <div className="flex items-center justify-between gap-1.5">
      <span className="text-[10px] font-semibold text-neutral-700">{title}</span>
      <span
        data-testid={`${testId}-convergence`}
        className={`text-[9px] font-mono font-semibold px-1 py-0.5 rounded-xs shrink-0 ${
          result.converged
            ? 'text-emerald-800 bg-emerald-100'
            : 'text-rose-800 bg-rose-100'
        }`}
      >
        {result.converged ? 'Converged' : 'Non-Converged'}
      </span>
    </div>
    <dl className="space-y-0.5">
      <MetricRow
        label="Approx. Length"
        value={
          <span className="font-semibold text-amber-900">
            {formatMetricCm(result.arcLengthCm, 4)}
          </span>
        }
        testId={`${testId}-value`}
      />
      <MetricRow
        label="Quadrature Error Est."
        value={formatSciCm(result.quadratureErrorEstimateCm)}
        testId={`${testId}-quad-err`}
      />
      <MetricRow
        label="Geom. Enclosure Width"
        value={formatSciCm(result.geometricEnclosureWidthCm)}
        testId={`${testId}-enclosure`}
      />
      <MetricRow
        label="Tolerance (abs)"
        value={formatSciCm(result.options.absoluteToleranceCm)}
      />
      <MetricRow
        label="Subdivisions / Depth"
        value={`${result.subdivisionsEvaluated} / d=${result.maxDepthReached}`}
      />
    </dl>
    <p className="text-[9.5px] text-neutral-500 leading-snug pt-0.5">
      Quadrature error is a numerical estimator (not a certified error bound); enclosure width is
      control-polygon upper minus chord lower bound.
    </p>
    {result.warning && (
      <div className="p-1.5 rounded-xs bg-rose-50 border border-rose-200 text-[10px] text-rose-900 leading-snug">
        {result.warning}
      </div>
    )}
    {result.geometricEnclosureNote && (
      <div className="p-1.5 rounded-xs bg-amber-50 border border-amber-200 text-[10px] text-amber-900 leading-snug">
        {result.geometricEnclosureNote}
      </div>
    )}
  </div>
);
