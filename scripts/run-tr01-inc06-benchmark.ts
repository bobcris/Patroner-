/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  BENCHMARK_MODEL_ORDER,
  runProductionPathwayBenchmark,
  verifyImageSha256OnDisk
} from '../server/benchmarks/tr01-inc06/evaluation-runner';
import { verifyPartitionIntegrity } from '../server/benchmarks/tr01-inc06/partitioning';
import {
  DatasetIntegrityManifestSchema,
  HumanAnnotationRecord,
  HumanAnnotationRecordSchema,
  INC06_IMMUTABLE_GOVERNANCE
} from '../server/benchmarks/tr01-inc06/types-and-schemas';

const BENCHMARK_DIR = path.resolve(process.cwd(), 'benchmarks', 'tr01-inc06-fashion-quality');
const INTEGRITY_MANIFEST_PATH = path.join(BENCHMARK_DIR, 'dataset-integrity-manifest.json');
const ANNOTATIONS_DIR = path.join(BENCHMARK_DIR, 'annotations');

function loadAnnotations(): Map<string, HumanAnnotationRecord> {
  const map = new Map<string, HumanAnnotationRecord>();
  if (!fs.existsSync(ANNOTATIONS_DIR)) return map;
  for (const entry of fs.readdirSync(ANNOTATIONS_DIR)) {
    if (!entry.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(ANNOTATIONS_DIR, entry), 'utf8'));
    const parsed = HumanAnnotationRecordSchema.parse(raw);
    map.set(parsed.imageId, parsed);
  }
  return map;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const integrityRaw = JSON.parse(fs.readFileSync(INTEGRITY_MANIFEST_PATH, 'utf8'));
  const integrityParsed = DatasetIntegrityManifestSchema.safeParse(integrityRaw);

  if (!integrityParsed.success) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: 'Dataset integrity manifest validation failed.',
          issues: integrityParsed.error.issues
        },
        null,
        2
      )
    );
    process.exitCode = 1;
    return;
  }

  const manifest = integrityParsed.data;
  const partitionReport = verifyPartitionIntegrity(manifest.images);
  const hashChecks = manifest.images.map(img => ({
    imageId: img.imageId,
    ...verifyImageSha256OnDisk(path.resolve(BENCHMARK_DIR, img.relativePath), img.originalSha256)
  }));

  if (args.has('--verify-manifest') || !args.has('--evaluate')) {
    console.log(
      JSON.stringify(
        {
          ok: partitionReport.ok && hashChecks.every(h => h.ok),
          mode: 'verify-manifest',
          manifestVersion: manifest.manifestVersion,
          integrityStatus: manifest.integrityStatus,
          totalImages: manifest.totalImages,
          partitionReport,
          hashChecksCount: hashChecks.length,
          governance: INC06_IMMUTABLE_GOVERNANCE
        },
        null,
        2
      )
    );
    return;
  }

  const annotations = loadAnnotations();
  const modelOutcomes = [];
  for (const modelId of BENCHMARK_MODEL_ORDER) {
    const outcome = await runProductionPathwayBenchmark({
      modelId,
      datasetRootDir: BENCHMARK_DIR,
      integrityManifest: manifest,
      annotationsByImageId: annotations,
      targetPartition: 'held_out'
    });
    modelOutcomes.push({
      modelId: outcome.modelId,
      status: outcome.status,
      reason: outcome.reason,
      productionDefaultModelUnchanged: outcome.productionDefaultModelUnchanged,
      allTempDirsClean: outcome.allTempDirsClean,
      aggregateMetrics: outcome.aggregateMetrics
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: 'evaluate',
        manifestVersion: manifest.manifestVersion,
        integrityStatus: manifest.integrityStatus,
        modelOutcomes,
        governance: INC06_IMMUTABLE_GOVERNANCE
      },
      null,
      2
    )
  );
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
