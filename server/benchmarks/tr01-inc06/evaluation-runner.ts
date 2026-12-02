/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createAiGatewayRouter } from '../../ai-gateway';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiAiProvider,
  GeminiClientTransport,
  GeminiProviderConfig,
  resolveGeminiProviderConfig
} from '../../provider/gemini-provider';
import {
  GarmentVisionAnalysis,
  PROMPT_VERSION_VISION,
  VISION_SCHEMA_VERSION
} from '../../schemas/vision-schemas';
import { createRateLimiter } from '../../security';
import {
  AggregateModelQualityMetrics,
  PerImageComparisonMetrics,
  RepeatabilityAttempt,
  RepeatabilityEvaluationReport,
  aggregateModelQualityMetrics,
  deepFreeze,
  evaluateRepeatability,
  evaluateSingleImageAgainstGroundTruth
} from './metrics-evaluator';
import { createInferenceSafeInput, verifyPartitionIntegrity } from './partitioning';
import {
  BenchmarkImageProvenanceRecord,
  DatasetIntegrityManifest,
  DatasetIntegrityManifestSchema,
  HumanAnnotationRecord,
  HumanAnnotationRecordSchema,
  INC06_MANIFEST_VERSION,
  ModelImageEvaluationRecord
} from './types-and-schemas';

export const BENCHMARK_MODEL_ORDER = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

export interface SingleProductionVisionCallResult {
  readonly execution: ModelImageEvaluationRecord;
  readonly tempDirCleanAfterRequest: boolean;
}

function buildMultipartUploadBody(params: {
  readonly fileName: string;
  readonly mimeType: string;
  readonly imageBuffer: Buffer;
  readonly contextObj: Record<string, unknown>;
}): { contentType: string; body: Uint8Array<ArrayBuffer> } {
  const boundary = `PatronerInc06Boundary_${crypto.randomBytes(6).toString('hex')}`;
  const parts: Buffer[] = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="${params.fileName}"\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      'utf8'
    ),
    params.imageBuffer,
    Buffer.from('\r\n', 'utf8'),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="context"\r\n\r\n${JSON.stringify(params.contextObj)}\r\n`,
      'utf8'
    ),
    Buffer.from(`--${boundary}--\r\n`, 'utf8')
  ];
  const combined = Buffer.concat(parts);
  const bytes = new Uint8Array(new ArrayBuffer(combined.length));
  bytes.set(combined);
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: bytes
  };
}

/**
 * Verifies an on-disk image's SHA-256 matches its recorded `originalSha256` in the dataset integrity manifest.
 */
export function verifyImageSha256OnDisk(
  imagePath: string,
  expectedSha256: string
): { readonly ok: boolean; readonly actualSha256: string | null; readonly reason?: string } {
  if (!fs.existsSync(imagePath)) {
    return { ok: false, actualSha256: null, reason: `Image file not found: ${imagePath}` };
  }
  const buf = fs.readFileSync(imagePath);
  const actualSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  if (actualSha256 !== expectedSha256) {
    return {
      ok: false,
      actualSha256,
      reason: `SHA-256 mismatch for ${imagePath}: expected ${expectedSha256}, got ${actualSha256}.`
    };
  }
  return { ok: true, actualSha256 };
}

export interface BenchmarkRunOptions {
  readonly modelId: string;
  readonly datasetRootDir: string;
  readonly integrityManifest: DatasetIntegrityManifest;
  readonly annotationsByImageId: ReadonlyMap<string, HumanAnnotationRecord>;
  readonly targetPartition?: 'development' | 'validation' | 'held_out';
  readonly repeatabilityImageIds?: readonly string[];
  readonly repeatabilityAttemptsPerImage?: number;
  readonly neutralDesignerContext?: string;
  /**
   * Optional transport override strictly for LOCAL DETERMINISTIC UNIT TESTS ONLY.
   * Never used for live model qualification; live runs always use server-side GEMINI_API_KEY.
   */
  readonly testOnlyTransportOverride?: GeminiClientTransport | null;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface ModelBenchmarkRunOutcome {
  readonly status: 'COMPLETED' | 'NOT_EXECUTED' | 'BLOCKED';
  readonly reason: string;
  readonly modelId: string;
  readonly productionDefaultModelUnchanged: typeof DEFAULT_GEMINI_MODEL;
  readonly executions: readonly ModelImageEvaluationRecord[];
  readonly comparisons: readonly PerImageComparisonMetrics[];
  readonly aggregateMetrics: AggregateModelQualityMetrics | null;
  readonly repeatability: RepeatabilityEvaluationReport | null;
  readonly allTempDirsClean: boolean;
}

/**
 * Executes a controlled TR-01-INC-06 model evaluation through the ACTUAL production
 * Express `/api/v1/ai/vision` pathway (`createAiGatewayRouter` + `GeminiAiProvider`).
 *
 * Guarantees:
 * - Does NOT alter `DEFAULT_GEMINI_MODEL` or production timeout/retry defaults.
 * - Verifies manifest, partition integrity, human-review status, and image SHA-256 before inference.
 * - Strips all ground-truth labels before calling the vision endpoint.
 * - Deep-freezes human annotations so model execution cannot mutate them.
 * - Never substitutes mock/synthetic responses when a live request fails.
 * - Verifies scoped temporary upload workspace cleanup after every request.
 */
export async function runProductionPathwayBenchmark(
  options: BenchmarkRunOptions
): Promise<ModelBenchmarkRunOutcome> {
  const manifestCheck = DatasetIntegrityManifestSchema.safeParse(options.integrityManifest);
  if (!manifestCheck.success) {
    return {
      status: 'BLOCKED',
      reason: `Dataset integrity manifest failed schema validation: ${manifestCheck.error.issues.map(i => i.message).join('; ')}`,
      modelId: options.modelId,
      productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
      executions: [],
      comparisons: [],
      aggregateMetrics: null,
      repeatability: null,
      allTempDirsClean: true
    };
  }

  const partitionTarget = options.targetPartition ?? 'held_out';
  const targetImages: BenchmarkImageProvenanceRecord[] = manifestCheck.data.images.filter(
    img => img.partition === partitionTarget
  );

  if (manifestCheck.data.totalImages === 0 || targetImages.length === 0) {
    return {
      status: 'NOT_EXECUTED',
      reason: `No authorized images ingested for partition "${partitionTarget}" (totalImages=${manifestCheck.data.totalImages}). Refusing to fabricate data.`,
      modelId: options.modelId,
      productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
      executions: [],
      comparisons: [],
      aggregateMetrics: null,
      repeatability: null,
      allTempDirsClean: true
    };
  }

  const partitionIntegrity = verifyPartitionIntegrity(manifestCheck.data.images);
  if (!partitionIntegrity.ok) {
    return {
      status: 'BLOCKED',
      reason: `Partition leakage or integrity failure: ${partitionIntegrity.errors.join('; ')}`,
      modelId: options.modelId,
      productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
      executions: [],
      comparisons: [],
      aggregateMetrics: null,
      repeatability: null,
      allTempDirsClean: true
    };
  }

  // Validate and freeze every required human annotation before inference
  const frozenAnnotations = new Map<string, Readonly<HumanAnnotationRecord>>();
  for (const img of targetImages) {
    const rawAnnotation = options.annotationsByImageId.get(img.imageId);
    if (!rawAnnotation) {
      return {
        status: 'BLOCKED',
        reason: `Image "${img.imageId}" is missing a human-reviewed ground-truth annotation record.`,
        modelId: options.modelId,
        productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
        executions: [],
        comparisons: [],
        aggregateMetrics: null,
        repeatability: null,
        allTempDirsClean: true
      };
    }
    const parsedAnn = HumanAnnotationRecordSchema.safeParse(rawAnnotation);
    if (!parsedAnn.success || parsedAnn.data.reviewStatus !== 'reviewed') {
      return {
        status: 'BLOCKED',
        reason: `Image "${img.imageId}" does not have a valid completed human review (reviewStatus must be "reviewed" and human-authored).`,
        modelId: options.modelId,
        productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
        executions: [],
        comparisons: [],
        aggregateMetrics: null,
        repeatability: null,
        allTempDirsClean: true
      };
    }
    frozenAnnotations.set(img.imageId, deepFreeze(structuredClone(parsedAnn.data)));
  }

  // Resolve provider configuration without mutating process.env or production defaults
  const baseConfig = resolveGeminiProviderConfig(options.env ?? process.env);
  const isMockTest = options.testOnlyTransportOverride !== undefined;
  if (!isMockTest && (!baseConfig.configured || baseConfig.disabled)) {
    return {
      status: 'BLOCKED',
      reason: baseConfig.disabled
        ? 'Server AI gateway is disabled (AI_GATEWAY_DISABLED=true).'
        : 'Server-side GEMINI_API_KEY is not configured; live model evaluation cannot execute without credentials.',
      modelId: options.modelId,
      productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
      executions: [],
      comparisons: [],
      aggregateMetrics: null,
      repeatability: null,
      allTempDirsClean: true
    };
  }

  const runConfig: GeminiProviderConfig = {
    ...baseConfig,
    model: options.modelId,
    configured: isMockTest ? true : baseConfig.configured,
    apiKey: isMockTest ? baseConfig.apiKey ?? 'local-deterministic-test-key' : baseConfig.apiKey
  };

  const provider = new GeminiAiProvider(runConfig, options.testOnlyTransportOverride);
  const tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-inc06-eval-'));

  const app = express();
  app.use(
    '/api',
    createAiGatewayRouter({
      provider,
      visionTempBaseDir: tempBaseDir,
      rateLimiter: createRateLimiter({ windowMs: 60_000, maxRequests: 500 }),
      logger: () => undefined
    })
  );

  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>(resolve => server.close(() => resolve()));
    fs.rmSync(tempBaseDir, { recursive: true, force: true });
    throw new Error('Failed to bind local evaluation gateway server.');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const executions: ModelImageEvaluationRecord[] = [];
  const comparisons: PerImageComparisonMetrics[] = [];
  const repeatabilityAttempts: RepeatabilityAttempt[] = [];
  let allTempDirsClean = true;

  const invokeOnce = async (
    img: BenchmarkImageProvenanceRecord
  ): Promise<SingleProductionVisionCallResult> => {
    const absPath = path.resolve(options.datasetRootDir, img.relativePath);
    const hashCheck = verifyImageSha256OnDisk(absPath, img.originalSha256);
    if (!hashCheck.ok) {
      return {
        execution: {
          datasetVersion: INC06_MANIFEST_VERSION,
          imageId: img.imageId,
          modelId: options.modelId,
          promptVersion: PROMPT_VERSION_VISION,
          schemaVersion: VISION_SCHEMA_VERSION,
          requestId: null,
          timestamp: new Date().toISOString(),
          latencyMs: null,
          httpStatus: null,
          providerErrorClassification: 'IMAGE_INTEGRITY_MISMATCH',
          schemaValidationPassed: false,
          canonicalResult: null,
          humanComparisonStatus: 'BLOCKED'
        },
        tempDirCleanAfterRequest: fs.readdirSync(tempBaseDir).length === 0
      };
    }

    const safeInput = createInferenceSafeInput(img, options.neutralDesignerContext);
    const imageBuffer = fs.readFileSync(absPath);
    const mp = buildMultipartUploadBody({
      fileName: path.basename(absPath),
      mimeType: safeInput.format,
      imageBuffer,
      contextObj: {
        designerNote: safeInput.neutralDesignerContext,
        viewHints: [...safeInput.viewHints]
      }
    });

    const startedAt = Date.now();
    const res = await fetch(`${baseUrl}/api/v1/ai/vision`, {
      method: 'POST',
      headers: { 'Content-Type': mp.contentType },
      body: mp.body
    });
    const latencyMs = Date.now() - startedAt;
    const tempDirCleanAfterRequest = fs.readdirSync(tempBaseDir).length === 0;
    if (!tempDirCleanAfterRequest) allTempDirsClean = false;

    const requestId = res.headers.get('x-request-id');
    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (res.status === 200 && body.ok === true && body.analysis) {
      const analysis = body.analysis as GarmentVisionAnalysis;
      return {
        execution: {
          datasetVersion: INC06_MANIFEST_VERSION,
          imageId: img.imageId,
          modelId: options.modelId,
          promptVersion: analysis.provenance.promptVersion,
          schemaVersion: analysis.schemaVersion,
          requestId: analysis.provenance.requestId,
          timestamp: analysis.provenance.executedAt,
          latencyMs: analysis.provenance.latencyMs ?? latencyMs,
          httpStatus: 200,
          providerErrorClassification: null,
          schemaValidationPassed: analysis.schemaVersion === VISION_SCHEMA_VERSION,
          canonicalResult: analysis,
          humanComparisonStatus: 'EVALUATED'
        },
        tempDirCleanAfterRequest
      };
    }

    return {
      execution: {
        datasetVersion: INC06_MANIFEST_VERSION,
        imageId: img.imageId,
        modelId: options.modelId,
        promptVersion: PROMPT_VERSION_VISION,
        schemaVersion: VISION_SCHEMA_VERSION,
        requestId: (typeof body.requestId === 'string' ? body.requestId : requestId) ?? null,
        timestamp: new Date().toISOString(),
        latencyMs,
        httpStatus: res.status,
        providerErrorClassification:
          typeof body.errorCode === 'string' ? body.errorCode : `HTTP_${res.status}`,
        schemaValidationPassed: false,
        canonicalResult: null,
        humanComparisonStatus: 'FAILED_REQUEST'
      },
      tempDirCleanAfterRequest
    };
  };

  try {
    for (const img of targetImages) {
      const callResult = await invokeOnce(img);
      executions.push(callResult.execution);
      if (callResult.execution.canonicalResult) {
        const truth = frozenAnnotations.get(img.imageId)!;
        comparisons.push(
          evaluateSingleImageAgainstGroundTruth(callResult.execution.canonicalResult, truth)
        );
      }
    }

    // Optional Phase G Repeatability runs on a bounded held-out subset
    const repeatIds = options.repeatabilityImageIds ?? [];
    const repeatAttemptsPerImage = Math.max(2, Math.min(5, options.repeatabilityAttemptsPerImage ?? 3));
    if (repeatIds.length > 0) {
      const imgById = new Map(targetImages.map(i => [i.imageId, i]));
      for (const imageId of repeatIds) {
        const img = imgById.get(imageId);
        if (!img) continue;
        for (let k = 1; k <= repeatAttemptsPerImage; k++) {
          const r = await invokeOnce(img);
          repeatabilityAttempts.push({
            imageId,
            attemptIndex: k,
            succeeded: r.execution.httpStatus === 200 && r.execution.canonicalResult !== null,
            providerErrorClassification: r.execution.providerErrorClassification,
            schemaValid: r.execution.schemaValidationPassed,
            analysis: r.execution.canonicalResult
          });
        }
      }
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    fs.rmSync(tempBaseDir, { recursive: true, force: true });
  }

  const aggregateMetrics = aggregateModelQualityMetrics({
    modelId: options.modelId,
    executions,
    comparisons
  });
  const repeatability =
    repeatabilityAttempts.length > 0
      ? evaluateRepeatability(options.modelId, repeatabilityAttempts)
      : null;

  return {
    status: 'COMPLETED',
    reason: `Evaluated ${executions.length} image(s) through production /api/v1/ai/vision pathway (${aggregateMetrics.successfulRequests} succeeded, ${aggregateMetrics.failedRequests} failed).`,
    modelId: options.modelId,
    productionDefaultModelUnchanged: DEFAULT_GEMINI_MODEL,
    executions,
    comparisons,
    aggregateMetrics,
    repeatability,
    allTempDirsClean
  };
}
