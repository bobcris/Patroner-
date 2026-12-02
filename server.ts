/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import fs from 'node:fs';
import http, { type Server } from 'node:http';
import path from 'node:path';
import express, { type Express } from 'express';
import { createAiGatewayRouter, type AiGatewayRouterOptions } from './server/ai-gateway';
import {
  createDatasetAtelierRouter,
  type DatasetAtelierRouterOptions
} from './server/dataset-atelier/router';
import { applySecurityHeaders } from './server/security';

export interface CreateServerAppOptions {
  readonly mode?: 'development' | 'production';
  readonly distDir?: string;
  readonly gateway?: AiGatewayRouterOptions;
  readonly datasetAtelier?: DatasetAtelierRouterOptions;
  readonly httpServer?: Server;
  readonly deferViteStartup?: boolean;
}

export interface PatronerServerHandle {
  readonly app: Express;
  readonly close: () => Promise<void>;
}

function parseCliServerArgs(argv: readonly string[]): { port?: number; host?: string } {
  let port: number | undefined;
  let host: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
        port = parsed;
      }
      i += 1;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
        port = parsed;
      }
    } else if ((arg === '--host' || arg === '-H') && argv[i + 1]) {
      host = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    }
  }

  return { port, host };
}

/**
 * Builds the unified Patroner Express application:
 * - Preview-compatible security headers
 * - Dataset Atelier persistent API (`/api/v1/dataset-atelier/*`)
 * - Canonical `/api/v1/*` AI Gateway (mounted before SPA fallback so unknown `/api/*` returns JSON 404)
 * - Vite dev middleware in development (sharing the Express HTTP server for HMR to avoid port 24678 conflicts)
 * - Static `dist/` asset serving + SPA HTML fallback in production
 */
export async function createServerApp(
  options: CreateServerAppOptions = {}
): Promise<PatronerServerHandle> {
  const mode = options.mode ?? (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(applySecurityHeaders);

  // Mount Dataset Atelier operational API before /api catch-all
  app.use('/api/v1/dataset-atelier', createDatasetAtelierRouter(options.datasetAtelier));

  // Mount canonical AI gateway under /api
  app.use('/api', createAiGatewayRouter(options.gateway));

  let viteClose: (() => Promise<void>) | null = null;
  let viteReadyPromise: Promise<import('vite').ViteDevServer> | null = null;

  if (mode !== 'production') {
    const initVite = async (): Promise<import('vite').ViteDevServer> => {
      const { createServer: createViteServer } = await import('vite');
      const isHmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ...(isHmrDisabled
            ? { hmr: false, ws: false, watch: null }
            : options.httpServer
              ? { ws: { server: options.httpServer } }
              : {})
        },
        optimizeDeps: {
          entries: ['index.html']
        },
        appType: 'spa'
      });
      viteClose = () => vite.close();
      return vite;
    };

    if (options.deferViteStartup) {
      const ensureViteReady = (): Promise<import('vite').ViteDevServer> => {
        if (!viteReadyPromise) {
          viteReadyPromise = initVite().catch(err => {
            viteReadyPromise = null;
            process.stderr.write(
              `Vite middleware initialization failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`
            );
            throw err;
          });
        }
        return viteReadyPromise;
      };
      // Kick off Vite initialization in the background right after Express mounts so port binding is immediate
      ensureViteReady().catch(() => {});
      app.use((req, res, next) => {
        ensureViteReady()
          .then(vite => vite.middlewares(req, res, next))
          .catch(next);
      });
    } else {
      const vite = await initVite();
      app.use(vite.middlewares);
    }
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        etag: true,
        maxAge: '1h'
      })
    );

    const indexHtmlPath = path.join(distDir, 'index.html');
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).json({
          ok: false,
          errorCode: 'INTERNAL_ERROR',
          message: 'Production bundle not built. Run "npm run build" first.'
        });
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  return {
    app,
    close: async () => {
      if (viteReadyPromise && !viteClose) {
        try {
          const vite = await viteReadyPromise;
          await vite.close();
          return;
        } catch {
          return;
        }
      }
      if (viteClose) {
        await viteClose();
      }
    }
  };
}

export async function startServer(
  port = Number(process.env.PORT) || 3000,
  options: CreateServerAppOptions & { readonly host?: string } = {}
): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
  const host = options.host ?? '0.0.0.0';
  const server = http.createServer();
  const handle = await createServerApp({
    ...options,
    httpServer: server
  });
  server.on('request', handle.app);

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      server.on('error', err => {
        process.stderr.write(`Patroner HTTP server error: ${err instanceof Error ? err.message : String(err)}\n`);
      });
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: actualPort,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close(err => (err ? reject(err) : resolve()));
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
      });
      await handle.close();
    }
  };
}

export function resolveEntrypointPort(
  cliPort: number | undefined,
  env: Record<string, string | undefined> = process.env
): number {
  if (cliPort !== undefined) {
    return cliPort;
  }
  const mode = env.NODE_ENV === 'production' ? 'production' : 'development';
  const envPort = Number(env.PORT);
  const nginxPort = Number(env.NGINX_PORT);
  const defaultAppPort = Number(env.DEFAULT_APP_PORT) || 3000;

  if (
    mode !== 'production' &&
    Number.isInteger(envPort) &&
    envPort > 0 &&
    Number.isInteger(nginxPort) &&
    envPort === nginxPort
  ) {
    return defaultAppPort;
  }
  return Number.isInteger(envPort) && envPort > 0 ? envPort : defaultAppPort;
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isEntrypoint) {
  const cli = parseCliServerArgs(process.argv.slice(2));
  const port = resolveEntrypointPort(cli.port, process.env);
  const host = cli.host ?? '0.0.0.0';
  startServer(port, { host, deferViteStartup: true })
    .then(handle => {
      const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
      process.stdout.write(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: 'patroner-server',
          event: 'listening',
          mode,
          host,
          port: handle.port
        }) + '\n'
      );
      let shuttingDown = false;
      const shutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        const forceExitTimer = setTimeout(() => process.exit(0), 3000);
        forceExitTimer.unref();
        handle
          .close()
          .catch(() => {})
          .finally(() => process.exit(0));
      };
      process.once('SIGTERM', shutdown);
      process.once('SIGINT', shutdown);
    })
    .catch(err => {
      process.stderr.write(`Failed to start Patroner server: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
