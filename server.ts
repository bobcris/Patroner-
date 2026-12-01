/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import express, { type Express } from 'express';
import { createAiGatewayRouter, type AiGatewayRouterOptions } from './server/ai-gateway';
import { applySecurityHeaders } from './server/security';

export interface CreateServerAppOptions {
  readonly mode?: 'development' | 'production';
  readonly distDir?: string;
  readonly gateway?: AiGatewayRouterOptions;
}

export interface PatronerServerHandle {
  readonly app: Express;
  readonly close: () => Promise<void>;
}

/**
 * Builds the unified Patroner Express application:
 * - Preview-compatible security headers
 * - Canonical `/api/v1/*` AI Gateway (mounted before SPA fallback so unknown `/api/*` returns JSON 404)
 * - Vite dev middleware in development (preserving vite.config.ts HMR & host allowlist)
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

  // Mount canonical AI gateway under /api
  app.use('/api', createAiGatewayRouter(options.gateway));

  let viteClose: (() => Promise<void>) | null = null;

  if (mode !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
    viteClose = () => vite.close();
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
      if (viteClose) {
        await viteClose();
      }
    }
  };
}

export async function startServer(
  port = Number(process.env.PORT) || 3000,
  options: CreateServerAppOptions = {}
): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
  const handle = await createServerApp(options);
  const server = await new Promise<Server>((resolve, reject) => {
    const srv = handle.app.listen(port, '0.0.0.0', () => resolve(srv));
    srv.on('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: actualPort,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close(err => (err ? reject(err) : resolve()));
      });
      await handle.close();
    }
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isEntrypoint) {
  const port = Number(process.env.PORT) || 3000;
  startServer(port)
    .then(({ port: boundPort }) => {
      const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
      process.stdout.write(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: 'patroner-server',
          event: 'listening',
          mode,
          port: boundPort
        }) + '\n'
      );
    })
    .catch(err => {
      process.stderr.write(`Failed to start Patroner server: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
