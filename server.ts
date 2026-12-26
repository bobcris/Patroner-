/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import fs from 'node:fs';
import http, { type Server } from 'node:http';
import path from 'node:path';
import express, { type Express } from 'express';
import type { Pool } from 'pg';
import { createAiGatewayRouter, type AiGatewayRouterOptions } from './server/ai-gateway';
import {
  InMemoryTestIdentityRepository,
  LocalDevFileIdentityRepository,
  assertIdentityAdapterSafeForMode
} from './server/auth/adapters';
import type { Argon2idParams } from './server/auth/crypto';
import {
  createDefaultAuthRuntimeConfig,
  createSessionResolverMiddleware
} from './server/auth/middleware';
import { PostgresIdentityRepository } from './server/auth/postgres-repository';
import { createAuthRouters } from './server/auth/router';
import type { IdentityRepository } from './server/auth/types';
import { PostgresDatasetAtelierRepository } from './server/dataset-atelier/postgres-repository';
import {
  createDatasetAtelierRouter,
  type DatasetAtelierRouterOptions
} from './server/dataset-atelier/router';
import {
  UnsafeDatabaseRoleError,
  assertAppRoleLeastPrivilege,
  createPostgresPool,
  resolvePostgresPoolConfigFromEnv
} from './server/db/pool';
import { applySecurityHeaders } from './server/security';
import { createAdminOpsRouter } from './server/admin/ops-router';

export interface ServerAuthOptions {
  readonly repository?: IdentityRepository;
  readonly storageDir?: string;
  readonly encryptionKey?: string;
  readonly embeddedPreviewMode?: boolean;
  readonly trustedOrigins?: readonly string[];
  readonly argon2Params?: Argon2idParams;
  readonly idleTimeoutMs?: number;
  readonly absoluteLifetimeMs?: number;
  readonly platformAdminLifetimeMs?: number;
  readonly now?: () => number;
}

export interface CreateServerAppOptions {
  readonly mode?: 'development' | 'production' | 'test';
  readonly distDir?: string;
  readonly postgresPool?: Pool;
  readonly databaseUrl?: string;
  readonly auth?: ServerAuthOptions;
  readonly gateway?: AiGatewayRouterOptions;
  readonly datasetAtelier?: Omit<DatasetAtelierRouterOptions, 'auth'>;
  readonly httpServer?: Server;
  readonly deferViteStartup?: boolean;
  readonly deferDatabasePrivilegeCheck?: boolean;
}

export interface PatronerServerHandle {
  readonly app: Express;
  readonly authRepository: IdentityRepository;
  readonly warmupVite?: () => void;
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
 * - PF-01 Server-side Identity, Sessions, TOTP MFA & RBAC (`/api/v1/auth/*`, `/api/v1/admin/*`, `/api/v1/platform/*`)
 * - PF-02 Multi-Tenant Organization Domain, Tenant Context Resolver & PostgreSQL 16+ FORCE RLS support
 * - Fail-closed production guard refusing insecure development/test identity adapters
 * - Dataset Atelier authenticated, tenant-scoped & RBAC-enforced API (`/api/v1/dataset-atelier/*`)
 * - Canonical `/api/v1/*` AI Gateway (mounted before SPA fallback so unknown `/api/*` returns JSON 404)
 * - Vite dev middleware in development (sharing the Express HTTP server for HMR to avoid port 24678 conflicts)
 * - Static `dist/` asset serving + SPA HTML fallback in production
 */
export async function createServerApp(
  options: CreateServerAppOptions = {}
): Promise<PatronerServerHandle> {
  const mode = options.mode ?? (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');

  let ownedPool: Pool | null = null;
  let activePool: Pool | null = options.postgresPool ?? null;
  const resolvedPoolConfig = !activePool
    ? resolvePostgresPoolConfigFromEnv(process.env, {
        databaseUrl: options.databaseUrl,
        mode
      })
    : null;

  if (!activePool && resolvedPoolConfig) {
    ownedPool = createPostgresPool(resolvedPoolConfig);
    activePool = ownedPool;
  }

  if (activePool && !options.deferDatabasePrivilegeCheck) {
    await assertAppRoleLeastPrivilege(activePool);
  }

  const identityRepository: IdentityRepository =
    options.auth?.repository ??
    (activePool
      ? new PostgresIdentityRepository(activePool)
      : mode === 'test'
        ? new InMemoryTestIdentityRepository()
        : new LocalDevFileIdentityRepository(options.auth?.storageDir));

  const authConfig = createDefaultAuthRuntimeConfig({
    mode,
    repository: identityRepository,
    encryptionKey: options.auth?.encryptionKey,
    embeddedPreviewMode: options.auth?.embeddedPreviewMode,
    trustedOrigins: options.auth?.trustedOrigins,
    argon2Params: options.auth?.argon2Params,
    idleTimeoutMs: options.auth?.idleTimeoutMs,
    absoluteLifetimeMs: options.auth?.absoluteLifetimeMs,
    platformAdminLifetimeMs: options.auth?.platformAdminLifetimeMs,
    now: options.auth?.now
  });

  // Fail-closed production check: refuses to start with insecure dev/test identity adapters or missing key
  assertIdentityAdapterSafeForMode({
    mode,
    repository: authConfig.repository,
    encryptionKey: authConfig.encryptionKey
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(applySecurityHeaders);

  // Instant non-blocking health & readiness probes (never wait on Vite middleware warmup or cold Cloud SQL wake-up)
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, service: 'patroner-server', mode });
  });
  app.head('/', (_req, res) => {
    res.status(200).end();
  });

  // Fail-closed lazy PostgreSQL least-privilege guard when startup check is deferred
  // (prevents Cloud SQL scale-to-zero / Auth Proxy cold boot from delaying port 3000 binding)
  if (activePool && options.deferDatabasePrivilegeCheck) {
    const poolToVerify = activePool;
    let verifiedPrivilegePromise: Promise<void> | null = null;
    const ensureAppRoleVerified = (): Promise<void> => {
      if (!verifiedPrivilegePromise) {
        verifiedPrivilegePromise = assertAppRoleLeastPrivilege(poolToVerify)
          .then(() => undefined)
          .catch(err => {
            verifiedPrivilegePromise = null;
            throw err;
          });
      }
      return verifiedPrivilegePromise;
    };
    app.use('/api', (_req, res, next) => {
      ensureAppRoleVerified()
        .then(() => next())
        .catch(err => {
          const isUnsafeRole = err instanceof UnsafeDatabaseRoleError;
          process.stderr.write(
            `PostgreSQL least-privilege verification failed: ${err instanceof Error ? err.message : String(err)}\n`
          );
          res.status(503).json({
            ok: false,
            errorCode: isUnsafeRole ? 'UNSAFE_DATABASE_ROLE' : 'DATABASE_UNAVAILABLE',
            message: isUnsafeRole
              ? 'Database runtime role failed least-privilege verification.'
              : 'Database is waking up or temporarily unavailable. Please retry.'
          });
        });
    });
  }

  // Resolve opaque session cookies & active organization context on all /api requests
  app.use('/api', createSessionResolverMiddleware(authConfig));

  // Mount PF-01 / PF-02 Identity, Platform Orgs/Break-Glass, System Ops & Org-Scoped Admin routers
  const { authRouter, adminUsersRouter, platformRouter } = createAuthRouters(authConfig);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/platform', platformRouter);
  app.use(
    '/api/v1/admin/system-ops',
    createAdminOpsRouter({
      authConfig,
      hasPostgresPool: Boolean(activePool),
      aiGatewayMaxRequestBytes: options.gateway?.maxRequestBytes
    })
  );
  app.use('/api/v1/admin', adminUsersRouter);

  const datasetStorage =
    options.datasetAtelier?.storage ??
    (activePool
      ? new PostgresDatasetAtelierRepository(activePool, {
          blobBaseDir: options.datasetAtelier?.storageDir
        })
      : undefined);

  // Mount Dataset Atelier operational API (globally authenticated, tenant-scoped & RBAC-enforced)
  app.use(
    '/api/v1/dataset-atelier',
    createDatasetAtelierRouter({
      ...options.datasetAtelier,
      storage: datasetStorage,
      auth: authConfig
    })
  );

  // Mount canonical AI gateway under /api
  app.use('/api', createAiGatewayRouter(options.gateway));

  let viteClose: (() => Promise<void>) | null = null;
  let viteReadyPromise: Promise<import('vite').ViteDevServer> | null = null;
  let warmupVite: (() => void) | undefined;

  if (mode === 'development') {
    const initVite = async (): Promise<import('vite').ViteDevServer> => {
      const { createServer: createViteServer } = await import('vite');
      const isHmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ...(isHmrDisabled
            ? { hmr: false, ws: false, watch: null }
            : options.httpServer
              ? { hmr: { server: options.httpServer } }
              : {})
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
      // Trigger Vite warmup only after the HTTP server has bound its listening port
      warmupVite = () => {
        ensureViteReady().catch(() => {});
      };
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
    authRepository: identityRepository,
    warmupVite,
    close: async () => {
      try {
        if (viteReadyPromise && !viteClose) {
          try {
            const vite = await viteReadyPromise;
            await vite.close();
          } catch {
            // ignore vite init close failure
          }
        } else if (viteClose) {
          await viteClose();
        }
      } finally {
        if (ownedPool) {
          await ownedPool.end().catch(() => {});
        }
      }
    }
  };
}

export async function startServer(
  port = Number(process.env.PORT) || 3000,
  options: CreateServerAppOptions & { readonly host?: string } = {}
): Promise<{ server: Server; port: number; authRepository: IdentityRepository; close: () => Promise<void> }> {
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

  if (handle.warmupVite) {
    setImmediate(() => handle.warmupVite?.());
  }

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: actualPort,
    authRepository: handle.authRepository,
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

  const effectiveNginxPort = Number.isInteger(nginxPort) && nginxPort > 0 ? nginxPort : 8080;
  if (
    mode !== 'production' &&
    Number.isInteger(envPort) &&
    envPort > 0 &&
    envPort === effectiveNginxPort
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
  startServer(port, { host, deferViteStartup: true, deferDatabasePrivilegeCheck: true })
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
      process.once('SIGHUP', shutdown);
    })
    .catch(err => {
      process.stderr.write(`Failed to start Patroner server: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
