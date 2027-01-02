/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Validation Protocol, Quantitative Error Metrics & Runtime Profiler
 *
 * Computes quantitative accuracy metrics (Relative Error, MAE, RMSE, Max Deviation,
 * Elastic Recovery Error, Derivative Consistency, Orthotropic Symmetry) and records
 * honest runtime performance metrics (yarn segments, contact candidates, step time,
 * memory footprint).
 */

import {
  simulateCyclicHysteresisCurve,
  verifyConstitutiveDerivativeConsistency
} from './constitutive-mechanics';
import { inspectRestContacts } from './contact-friction';
import { homogenizeTextileRuc, type HomogenizationResult } from './homogenization-engine';
import { generateKnittedRuc } from './knitted-engine';
import { type ReferenceTextileSample } from './reference-datasets';
import { type TextileDefinition, validateTextileDefinition } from './textile-schema';
import { generateWovenRuc, type TextileRucAssembly } from './woven-engine';
import { validateYarnGeometry } from './yarn-geometry';

export interface QuantitativeErrorMetrics {
  readonly relativeErrorPct: number;
  readonly mae: number;
  readonly rmse: number;
  readonly maxDeviation: number;
}

export interface SampleValidationReport {
  readonly sampleId: string;
  readonly name: string;
  readonly family: 'woven' | 'knitted';
  readonly subtype: string;
  readonly schemaValid: boolean;
  readonly geometryValid: boolean;
  readonly maxRestPenetrationM: number;
  readonly derivativeConsistencyRelErr: number;
  readonly derivativeCheckPassed: boolean;
  readonly reciprocityResidual: number;
  readonly homogenizationError: QuantitativeErrorMetrics;
  readonly cyclicRecoveryRatio: number;
  readonly cyclicHysteresisRatio: number;
  readonly arealDensityGsm: number;
  readonly gsmWithinReferenceEnvelope: boolean;
  readonly computeTimeMs: number;
  readonly estimatedMemoryBytes: number;
  readonly segmentCount: number;
  readonly yarnCount: number;
  readonly passed: boolean;
  readonly notes: readonly string[];
}

/**
 * Computes standard quantitative error metrics between predicted and reference arrays.
 */
export function computeErrorMetrics(
  predicted: readonly number[],
  reference: readonly number[]
): QuantitativeErrorMetrics {
  const n = Math.min(predicted.length, reference.length);
  if (n === 0) {
    return { relativeErrorPct: 0, mae: 0, rmse: 0, maxDeviation: 0 };
  }
  let sumAbs = 0;
  let sumSq = 0;
  let maxDev = 0;
  let sumRefAbs = 0;

  for (let i = 0; i < n; i++) {
    const diff = Math.abs(predicted[i] - reference[i]);
    sumAbs += diff;
    sumSq += diff * diff;
    if (diff > maxDev) maxDev = diff;
    sumRefAbs += Math.abs(reference[i]);
  }

  const mae = sumAbs / n;
  const rmse = Math.sqrt(sumSq / n);
  const relativeErrorPct = sumRefAbs > 1e-12 ? (sumAbs / sumRefAbs) * 100 : 0;

  return {
    relativeErrorPct: Number(relativeErrorPct.toFixed(3)),
    mae: Number(mae.toFixed(4)),
    rmse: Number(rmse.toFixed(4)),
    maxDeviation: Number(maxDev.toFixed(4))
  };
}

/**
 * Builds the appropriate RUC assembly (Woven or Knitted) for any TextileDefinition.
 */
export function generateTextileRuc(
  definition: TextileDefinition,
  options?: { readonly repeatTiles?: number; readonly resolution?: number }
): TextileRucAssembly {
  if (definition.construction.family === 'woven') {
    return generateWovenRuc(definition, {
      repeatTiles: options?.repeatTiles ?? 1,
      samplesPerCrossing: options?.resolution ?? 8
    });
  }
  return generateKnittedRuc(definition, {
    repeatTiles: options?.repeatTiles ?? 1,
    samplesPerLoop: options?.resolution ?? 14
  });
}

/**
 * Estimates actual heap TypedArray memory usage of a TextileRucAssembly [bytes].
 */
export function estimateRucMemoryBytes(ruc: TextileRucAssembly): number {
  let bytes = 0;
  for (const y of ruc.yarns) {
    bytes +=
      y.positions.byteLength +
      y.restPositions.byteLength +
      y.arcLengths.byteLength +
      y.restEdgeLengths.byteLength +
      y.tangents.byteLength +
      y.bishopU.byteLength +
      y.bishopV.byteLength +
      y.twistAngles.byteLength +
      y.restTwistDiffs.byteLength +
      y.radiusMajor.byteLength +
      y.radiusMinor.byteLength;
  }
  return bytes;
}

/**
 * Runs the full automated validation protocol on a ReferenceTextileSample.
 */
export function validateReferenceTextileSample(sample: ReferenceTextileSample): {
  readonly report: SampleValidationReport;
  readonly ruc: TextileRucAssembly;
  readonly homogenization: HomogenizationResult;
} {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const schemaReport = validateTextileDefinition(sample.definition);
  const ruc = generateTextileRuc(sample.definition);

  let geometryValid = true;
  for (const y of ruc.yarns) {
    if (!validateYarnGeometry(y).valid) {
      geometryValid = false;
      break;
    }
  }

  const restContactCheck = inspectRestContacts(ruc.yarns, 0);
  const homogenization = homogenizeTextileRuc(ruc, { curveSteps: 6, relaxationSteps: 6 });

  // Evaluate error metrics between RUC uniaxial + shear curves and fitted homogenized model
  const pred: number[] = [];
  const ref: number[] = [];
  for (const test of [
    homogenization.tests.uniaxialAxis1,
    homogenization.tests.uniaxialAxis2,
    homogenization.tests.shear
  ]) {
    for (const pt of test.points) {
      if (pt.strain > 1e-9 && pt.fittedStressNM !== undefined) {
        pred.push(pt.fittedStressNM);
        ref.push(pt.stressNM);
      }
    }
  }
  const homogenizationError = computeErrorMetrics(pred, ref);

  const derivCheck = verifyConstitutiveDerivativeConsistency(
    homogenization.constitutive,
    [1.03, 0.04, 0.01, 1.02]
  );

  const cyclic = simulateCyclicHysteresisCurve(
    homogenization.constitutive,
    'axis1',
    sample.definition.family === 'woven' ? 0.05 : 0.15,
    4.0,
    16
  );

  const arealDensityGsm = Number((ruc.arealDensityKgM2 * 1000).toFixed(1));
  const [minGsm, maxGsm] = sample.referenceEnvelope.expectedGsmRange;
  // Allow generous +/- 45% structural envelope margin for RUC geometry idealization
  const gsmWithinReferenceEnvelope =
    arealDensityGsm >= minGsm * 0.55 && arealDensityGsm <= maxGsm * 1.45;

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const segmentCount = ruc.yarns.reduce((acc, y) => acc + (y.vertexCount - 1), 0);

  const passed =
    schemaReport.valid &&
    geometryValid &&
    derivCheck.passed &&
    homogenization.calibration.reciprocityResidual < 1e-6 &&
    homogenizationError.relativeErrorPct < 35;

  const report: SampleValidationReport = {
    sampleId: sample.definition.id,
    name: sample.definition.name,
    family: sample.definition.family,
    subtype: sample.definition.subtype,
    schemaValid: schemaReport.valid,
    geometryValid,
    maxRestPenetrationM: restContactCheck.maxPenetrationM,
    derivativeConsistencyRelErr: derivCheck.relativeError,
    derivativeCheckPassed: derivCheck.passed,
    reciprocityResidual: homogenization.calibration.reciprocityResidual,
    homogenizationError,
    cyclicRecoveryRatio: Number(cyclic.elasticRecoveryRatio.toFixed(3)),
    cyclicHysteresisRatio: Number(cyclic.hysteresisRatio.toFixed(3)),
    arealDensityGsm,
    gsmWithinReferenceEnvelope,
    computeTimeMs: Number((t1 - t0).toFixed(2)),
    estimatedMemoryBytes: estimateRucMemoryBytes(ruc),
    segmentCount,
    yarnCount: ruc.yarns.length,
    passed,
    notes: [
      `Standard reference: ${sample.referenceEnvelope.testStandard}`,
      `Homogenization fit MAE=${homogenizationError.mae} N/m, RMSE=${homogenizationError.rmse} N/m, RelErr=${homogenizationError.relativeErrorPct}%`,
      `Maturity: Numerically verified (literature-derived parameters; physical coupon lab testing pending).`
    ]
  };

  return { report, ruc, homogenization };
}
