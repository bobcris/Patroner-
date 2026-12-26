import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

/**
 * Explicitly allowlisted hostnames for Vite development server host-header validation (AUDIT-04.6.2.3.5-01).
 *
 * Security rationale:
 * - Never use unrestricted `allowedHosts: true`, which disables DNS-rebinding / host-header protection.
 * - Accepts exact preview hostnames supplied via `VITE_ALLOWED_HOSTS` (comma-separated), `APP_URL`, or `SHARED_APP_URL`.
 * - Preserves the active AI Studio Cloud Run preview hostnames (`ais-dev-...run.app` and `ais-pre-...run.app`).
 * - Scopes dynamic Cloud Run revision hostnames strictly to the `.run.app` domain suffix because Cloud Run
 *   container preview URLs rotate across dynamic service revisions, while rejecting arbitrary external domains.
 */
export function resolveAllowedPreviewHosts(
  env: Record<string, string | undefined> = process.env
): string[] {
  const hosts = new Set<string>([
    'localhost',
    '127.0.0.1',
    'ais-dev-2anxszslqxyctn6qzb56jm-631135174463.europe-west3.run.app',
    'ais-pre-2anxszslqxyctn6qzb56jm-631135174463.europe-west3.run.app',
    // Scoped strictly to Google Cloud Run preview domain suffix (.run.app) to support dynamic container revisions
    '.run.app'
  ]);

  const envHostList = env.VITE_ALLOWED_HOSTS;
  if (typeof envHostList === 'string' && envHostList.trim().length > 0) {
    for (const raw of envHostList.split(',')) {
      const trimmed = raw.trim().toLowerCase();
      if (!trimmed || trimmed === 'true' || trimmed === '*') {
        continue;
      }
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        try {
          const parsed = new URL(trimmed);
          if (parsed.hostname) {
            hosts.add(parsed.hostname.toLowerCase());
          }
        } catch {
          // Ignore malformed URL entry
        }
      } else {
        hosts.add(trimmed);
      }
    }
  }

  for (const urlVar of [env.APP_URL, env.SHARED_APP_URL]) {
    if (typeof urlVar === 'string' && urlVar.trim().length > 0) {
      try {
        const parsed = new URL(urlVar.trim());
        if (parsed.hostname) {
          hosts.add(parsed.hostname.toLowerCase());
        }
      } catch {
        // Ignore malformed URL env var
      }
    }
  }

  return Array.from(hosts);
}

export const ALLOWED_PREVIEW_HOSTS: readonly string[] = Object.freeze(resolveAllowedPreviewHosts());

export default defineConfig(({ command, mode }) => {
  const isDevArtifactOverrideEnabled = command === 'serve' && mode !== 'production';
  return {
    plugins: [react(), tailwindcss()],
    define: {
      __PATRONER_DEV_ARTIFACT_OVERRIDE__: JSON.stringify(isDevArtifactOverrideEnabled),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (normalized.includes('/node_modules/three/')) {
              return 'three-vendor';
            }
            if (
              normalized.includes('/node_modules/motion/') ||
              normalized.includes('/node_modules/framer-motion/')
            ) {
              return 'motion-vendor';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'icons-vendor';
            }
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (normalized.includes('/src/engine/production/')) {
              return 'production-engine';
            }
            if (
              normalized.includes('/src/engine/simulation/') ||
              normalized.includes('/src/engine/prototype/')
            ) {
              return 'simulation-engine';
            }
            if (
              normalized.includes('/src/engine/drafting/') ||
              normalized.includes('/src/engine/grading/') ||
              normalized.includes('/src/engine/assembly/') ||
              normalized.includes('/src/engine/geometry/') ||
              normalized.includes('/src/engine/fabric/') ||
              normalized.includes('/src/engine/measurements/') ||
              normalized.includes('/src/engine/validation/')
            ) {
              return 'cad-engine';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
      holdUntilCrawlEnd: false,
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: [...ALLOWED_PREVIEW_HOSTS],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/docs/**',
                '**/artifacts/**',
                '**/benchmarks/**',
                '**/plan/**',
                '**/.patroner-local-data/**',
                '**/.playwright-cli/**',
                '**/apps/**',
                '**/packages/**',
                '**/services/**',
                '**/tools/**',
                '**/scripts/**',
                '**/public/assets/**',
                '**/public/avatars/**',
                '**/public/animations/**',
                '**/dist/**',
              ],
            },
    },
  };
});

