import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { BasemapConfig, PoiCategory } from '../src/shared/types.js';
import { LOGISTICS_PRESETS } from './data/jabodetabekGraph.js';
import { OPENAPI_SPEC } from './openapi.js';
import { authService } from './services/authService.js';
import { cacheService } from './services/cacheService.js';
import { eventBus } from './services/eventBus.js';
import { isSafeExternalUrl, isValidCoord } from './services/geoMath.js';
import { metricsService } from './services/metricsService.js';
import { fetchOsrmRoute } from './services/osrmService.js';
import { osmPbfIndex } from './services/osmPbfIndex.js';
import { postgisImportRunner } from './services/postgisImportRunner.js';
import { routingEngine } from './services/routingEngine.js';
import { spatialStore } from './services/spatialStore.js';
import { normalizeGeoJsonPayload } from './services/geoJsonParser.js';
import {
  deleteUploadedDataset,
  handleStreamingDatasetUpload,
  importExistingGeoJsonDataset,
  listUploadedDatasets,
  UploadError,
} from './services/uploadService.js';

const authSetupSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
});

const authLoginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z.string().min(1, 'Password wajib diisi').max(128),
});

const createApiKeySchema = z.object({
  name: z.string().trim().min(2, 'Nama API key minimal 2 karakter').max(80),
  rateLimitPerMinute: z.number().int().min(5).max(6000).default(60),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

const updateApiKeySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  status: z.enum(['active', 'revoked']).optional(),
  rateLimitPerMinute: z.number().int().min(5).max(6000).optional(),
});

const coordSchema = z.object({
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});

const profileSchema = z.enum(['car', 'motorcycle', 'truck']).default('car');

const routeSchema = z.object({
  waypoints: z.array(coordSchema).min(2).max(15),
  profile: profileSchema,
  avoidTolls: z.boolean().optional().default(false),
});

const matrixSchema = z.object({
  locations: z.array(coordSchema).min(2).max(12),
  labels: z.array(z.string().max(80)).optional(),
  profile: profileSchema,
  avoidTolls: z.boolean().optional().default(false),
});

const stopSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(120),
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  demandKg: z.number().finite().min(0).max(50000).optional(),
});

const optimizeSchema = z.object({
  depot: stopSchema,
  stops: z.array(stopSchema).min(1).max(20),
  vehicles: z.number().int().min(1).max(6).default(2),
  profile: profileSchema,
  roundTrip: z.boolean().optional().default(true),
  avoidTolls: z.boolean().optional().default(false),
});

const importLayerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(300).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  data: z.unknown(),
});

const basemapUpdateSchema = z.object({
  mode: z.enum(['vector-fallback', 'pmtiles']),
  pmtilesUrl: z.string().max(500).optional().default(''),
});

const poiCategories: PoiCategory[] = [
  'gudang',
  'pelabuhan',
  'bandara',
  'ritel',
  'spbu',
  'rumah_sakit',
  'stasiun',
  'kantor',
];

function hashKey(prefix: string, payload: unknown): string {
  const digest = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
  return `${prefix}:${digest}`;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

function extractApiKeyHeader(req: Request): string | null {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const bearer = extractBearerToken(req);
  if (bearer && bearer.startsWith('agk_')) {
    return bearer;
  }
  return null;
}

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');

  const tileDirs = [
    ...(process.env.PMTILES_DIR ? [path.resolve(process.env.PMTILES_DIR)] : []),
    path.resolve(process.cwd(), 'data'),
    path.resolve(process.cwd(), 'public', 'tiles'),
    '/data',
  ];

  const resolveLocalTile = (filename: string): string | null => {
    if (!filename || !/^[a-zA-Z0-9._-]+\.pmtiles$/.test(filename)) {
      return null;
    }
    for (const dir of tileDirs) {
      const candidate = path.resolve(dir, filename);
      if (candidate.startsWith(dir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  };

  const detectedLocalAtBoot = Boolean(resolveLocalTile('indonesia.pmtiles'));
  const envPmtilesUrl = (process.env.PMTILES_URL || '').trim();
  let basemapConfig: BasemapConfig = {
    mode: detectedLocalAtBoot || envPmtilesUrl ? 'pmtiles' : 'vector-fallback',
    pmtilesUrl: envPmtilesUrl || (detectedLocalAtBoot ? '/tiles/indonesia.pmtiles' : ''),
    osmPbfDataset: process.env.OSM_PBF_PATH || '/data/indonesia.osm.pbf',
    tileSourceLabel:
      detectedLocalAtBoot || envPmtilesUrl
        ? 'PMTiles Kustom (indonesia.pmtiles)'
        : 'Basemap Kartografi Jabodetabek (Fallback Aktif)',
  };

  if (process.env.VITEST !== 'true') {
    void spatialStore.ensureReady();
    void osmPbfIndex.ensureAutoIndexed();
  }

  // Safe CORS configuration
  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
      exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
    })
  );

  // Baseline iframe-compatible security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api/v1/layers/import', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '2mb' }));

  // Latency & Prometheus instrumentation middleware
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/') || req.path === '/health') {
        metricsService.recordRequest(req.method, req.originalUrl || req.path, res.statusCode, performance.now() - start);
      }
    });
    next();
  });

  // Auth middleware helpers
  const requireSessionAdmin = async (req: Request, res: Response, next: NextFunction) => {
    await authService.ensureReady();
    const token = extractBearerToken(req);
    if (!token || !token.startsWith('ags_')) {
      res.status(401).json({ error: 'Sesi login admin diperlukan.' });
      return;
    }
    const user = authService.verifySession(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid. Silakan login kembali.' });
      return;
    }
    (req as Request & { authUser?: typeof user }).authUser = user;
    next();
  };

  const requireAuthOrApiKey = async (req: Request, res: Response, next: NextFunction) => {
    await authService.ensureReady();

    // 1. Check dashboard session Bearer token
    const bearer = extractBearerToken(req);
    if (bearer && bearer.startsWith('ags_')) {
      const user = authService.verifySession(bearer);
      if (user) {
        (req as Request & { authUser?: typeof user }).authUser = user;
        next();
        return;
      }
      res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid. Silakan login kembali.' });
      return;
    }

    // 2. Check external client API key (X-API-Key or Bearer agk_...)
    const rawKey = extractApiKeyHeader(req);
    if (rawKey) {
      const auth = authService.authenticateApiKey(rawKey);
      if (!auth.key) {
        const msg =
          auth.reason === 'revoked'
            ? 'API key telah dicabut.'
            : auth.reason === 'expired'
              ? 'API key telah kedaluwarsa.'
              : 'API key tidak valid.';
        res.status(401).json({ error: msg });
        return;
      }

      if (auth.rateLimit) {
        res.setHeader('X-RateLimit-Limit', String(auth.rateLimit.limit));
        res.setHeader('X-RateLimit-Remaining', String(auth.rateLimit.remaining));
        res.setHeader('X-RateLimit-Reset', String(auth.rateLimit.resetUnixSeconds));
        if (!auth.rateLimit.allowed) {
          res.status(429).json({
            error: `Batas laju API key terlampaui (${auth.rateLimit.limit} request/menit). Coba lagi setelah reset.`,
          });
          return;
        }
      }
      next();
      return;
    }

    res.status(401).json({
      error: 'Autentikasi diperlukan. Login melalui aplikasi atau sertakan header X-API-Key.',
    });
  };

  // Health & Prometheus scrape endpoints (public)
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'andalasgeo-api',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', async (_req, res) => {
    try {
      res.setHeader('Content-Type', metricsService.registry.contentType);
      res.send(await metricsService.getPrometheusMetrics());
    } catch {
      res.status(500).send('failed to collect metrics');
    }
  });

  // OpenAPI 3.1 Specification (public)
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(OPENAPI_SPEC);
  });

  // Authentication Endpoints
  app.get('/api/v1/auth/status', async (req, res) => {
    const token = extractBearerToken(req);
    const status = await authService.getStatus(token);
    res.json(status);
  });

  app.post('/api/v1/auth/setup', async (req, res) => {
    const parsed = authSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Email atau password tidak valid.',
        details: parsed.error.flatten(),
      });
      return;
    }
    try {
      const session = await authService.setupInitialAdmin(parsed.data.email, parsed.data.password);
      eventBus.publish({
        type: 'auth.login',
        service: 'auth-service',
        summary: `Akun admin awal dibuat (${session.user.email})`,
        durationMs: 1.5,
      });
      res.status(201).json(session);
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Akun admin sudah dikonfigurasi.',
      });
    }
  });

  app.post('/api/v1/auth/login', async (req, res) => {
    const parsed = authLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Email dan password wajib diisi.',
      });
      return;
    }
    const session = await authService.login(parsed.data.email, parsed.data.password);
    if (!session) {
      res.status(401).json({ error: 'Email atau password salah.' });
      return;
    }
    eventBus.publish({
      type: 'auth.login',
      service: 'auth-service',
      summary: `Admin masuk (${session.user.email})`,
      durationMs: 1.1,
    });
    res.json(session);
  });

  app.get('/api/v1/auth/me', requireSessionAdmin, (req, res) => {
    const user = (req as Request & { authUser?: unknown }).authUser;
    res.json({ user });
  });

  app.post('/api/v1/auth/logout', requireSessionAdmin, (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      authService.revokeSession(token);
    }
    eventBus.publish({
      type: 'auth.logout',
      service: 'auth-service',
      summary: 'Sesi admin ditutup',
      durationMs: 0.4,
    });
    res.json({ loggedOut: true });
  });

  // API Key Management (admin session only)
  app.get('/api/v1/keys', requireSessionAdmin, async (_req, res) => {
    const keys = await authService.listApiKeys();
    res.json({ keys });
  });

  app.post('/api/v1/keys', requireSessionAdmin, async (req, res) => {
    const parsed = createApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Payload API key tidak valid.',
        details: parsed.error.flatten(),
      });
      return;
    }
    const created = await authService.createApiKey(parsed.data);
    eventBus.publish({
      type: 'apikey.created',
      service: 'auth-service',
      summary: `API key "${created.key.name}" dibuat (${created.key.rateLimitPerMinute}/mnt)`,
      durationMs: 1.0,
    });
    res.status(201).json(created);
  });

  app.patch('/api/v1/keys/:id', requireSessionAdmin, async (req, res) => {
    const parsed = updateApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Pembaruan API key tidak valid.', details: parsed.error.flatten() });
      return;
    }
    const updated = await authService.updateApiKey(req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'API key tidak ditemukan.' });
      return;
    }
    if (parsed.data.status === 'revoked') {
      eventBus.publish({
        type: 'apikey.revoked',
        service: 'auth-service',
        summary: `API key "${updated.name}" dicabut`,
        durationMs: 0.6,
      });
    }
    res.json({ key: updated });
  });

  app.delete('/api/v1/keys/:id', requireSessionAdmin, async (req, res) => {
    const ok = await authService.deleteApiKey(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'API key tidak ditemukan.' });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  });

  // Streaming Dataset Uploads (up to MAX_UPLOAD_MB, default 500 MB — admin session only)
  app.get('/api/v1/uploads', requireSessionAdmin, (_req, res) => {
    const datasets = listUploadedDatasets(tileDirs);
    res.json({
      maxUploadMb: authService.getMaxUploadMb(),
      datasets,
    });
  });

  app.post('/api/v1/uploads', requireSessionAdmin, async (req, res) => {
    const start = performance.now();
    const maxMb = authService.getMaxUploadMb();
    const maxBytes = maxMb * 1024 * 1024;
    try {
      const dataset = await handleStreamingDatasetUpload(req, maxBytes);
      eventBus.publish({
        type: 'dataset.uploaded',
        service: 'upload-service',
        summary: `Dataset ${dataset.filename} (${(dataset.sizeBytes / (1024 * 1024)).toFixed(2)} MB) diunggah`,
        durationMs: Number((performance.now() - start).toFixed(2)),
      });
      res.status(201).json({ dataset });
    } catch (err) {
      if (err instanceof UploadError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses upload.' });
    }
  });

  app.post('/api/v1/uploads/:filename/import', requireSessionAdmin, async (req, res) => {
    const start = performance.now();
    try {
      const result = await importExistingGeoJsonDataset(req.params.filename, tileDirs, {
        layerName: typeof req.body?.layerName === 'string' ? req.body.layerName : undefined,
        layerColor: typeof req.body?.layerColor === 'string' ? req.body.layerColor : undefined,
      });
      eventBus.publish({
        type: 'layer.imported',
        service: 'spatial-store',
        summary: `Dataset ${result.dataset.filename} diimpor (${result.dataset.importedFeatureCount} fitur · ${spatialStore.getDriver()})`,
        durationMs: Number((performance.now() - start).toFixed(2)),
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof UploadError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengimpor file GeoJSON.' });
    }
  });

  app.delete('/api/v1/uploads/:filename', requireSessionAdmin, async (req, res) => {
    const removed = deleteUploadedDataset(req.params.filename, tileDirs);
    if (!removed) {
      res.status(404).json({ error: 'Dataset tidak ditemukan atau nama file tidak valid.' });
      return;
    }
    await spatialStore.deleteUploadedDatasetMetadata(req.params.filename);
    eventBus.publish({
      type: 'dataset.deleted',
      service: 'upload-service',
      summary: `Dataset ${req.params.filename} dihapus`,
      durationMs: 0.7,
    });
    res.json({ deleted: true, filename: req.params.filename });
  });

  // Spatial Index Status & Rebuild (OSM PBF + PostGIS — admin session only)
  app.get('/api/v1/index/status', requireSessionAdmin, async (_req, res) => {
    await spatialStore.ensureReady();
    res.json({
      postgis: spatialStore.getPostgisStatus(),
      osmPbf: osmPbfIndex.getStatus(),
      optionalPostgisImport: postgisImportRunner.getStatus(),
    });
  });

  app.post('/api/v1/index/osm-pbf/rebuild', requireSessionAdmin, async (_req, res) => {
    const status = osmPbfIndex.getStatus();
    if (!status.available) {
      res.status(404).json({
        error: 'File indonesia.osm.pbf belum ditemukan di folder data server (/data atau ./data).',
      });
      return;
    }
    if (status.building) {
      res.status(409).json({
        error: 'Proses pembangunan indeks OSM PBF sedang berjalan.',
        osmPbf: status,
      });
      return;
    }

    // Start async rebuild so large national PBFs do not time out the HTTP request
    void osmPbfIndex.rebuildIndex().catch(() => {});
    eventBus.publish({
      type: 'poi.searched',
      service: 'osm-pbf-index',
      summary: `Rebuild indeks ${path.basename(status.path || 'indonesia.osm.pbf')} dimulai`,
      durationMs: 1.0,
    });
    res.status(202).json({
      started: true,
      message: 'Pembangunan indeks indonesia.osm.pbf dimulai di latar belakang.',
      osmPbf: osmPbfIndex.getStatus(),
    });
  });

  app.post('/api/v1/index/postgis-import', requireSessionAdmin, (req, res) => {
    const engine = req.body?.engine === 'imposm' ? 'imposm' : 'osm2pgsql';
    const result = postgisImportRunner.start(engine);
    if (!result.started) {
      res.status(409).json({ error: result.message, optionalPostgisImport: result.status });
      return;
    }
    res.status(202).json(result);
  });

  // HTTP Range-capable PMTiles endpoint (supports /tiles/:filename and /data/:filename for Docker mounts)
  const servePmtilesRange = (req: Request, res: Response) => {
    const filePath = resolveLocalTile(req.params.filename);
    if (!filePath) {
      res.status(404).json({
        error: `File ${req.params.filename} tidak ditemukan di ${tileDirs.join(', ')}.`,
      });
      return;
    }

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    const range = req.headers.range;
    if (!range) {
      res.status(200);
      res.setHeader('Content-Length', String(totalSize));
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  };

  app.get('/tiles/:filename', servePmtilesRange);
  app.get('/data/:filename', servePmtilesRange);

  // Protect all geospatial & observability endpoints with Session OR API Key (+ rate limit)
  app.use('/api/v1', requireAuthOrApiKey);

  // Network graph & presets for interactive map
  app.get('/api/v1/network', (_req, res) => {
    res.json({
      nodes: routingEngine.getNodes(),
      edges: routingEngine.getNetworkGeoJson(),
      presets: LOGISTICS_PRESETS,
    });
  });

  // Basemap configuration (PMTiles / OSM PBF)
  app.get('/api/v1/config/basemap', (_req, res) => {
    const localPmtilesAvailable = Boolean(resolveLocalTile('indonesia.pmtiles'));
    res.json({ ...basemapConfig, localPmtilesAvailable, tileSearchPaths: tileDirs });
  });

  app.post('/api/v1/config/basemap', requireSessionAdmin, (req, res) => {
    const parsed = basemapUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Konfigurasi basemap tidak valid', details: parsed.error.flatten() });
      return;
    }

    const { mode, pmtilesUrl } = parsed.data;
    if (mode === 'pmtiles') {
      const urlCheck = isSafeExternalUrl(pmtilesUrl);
      if (!urlCheck.safe) {
        res.status(400).json({ error: urlCheck.reason || 'URL PMTiles tidak aman atau tidak valid' });
        return;
      }
      basemapConfig = {
        ...basemapConfig,
        mode: 'pmtiles',
        pmtilesUrl: pmtilesUrl.trim(),
        tileSourceLabel: 'PMTiles Kustom (indonesia.pmtiles)',
      };
    } else {
      basemapConfig = {
        ...basemapConfig,
        mode: 'vector-fallback',
        tileSourceLabel: 'Basemap Kartografi Jabodetabek (Fallback Aktif)',
      };
    }
    const localPmtilesAvailable = Boolean(resolveLocalTile('indonesia.pmtiles'));
    res.json({ ...basemapConfig, localPmtilesAvailable, tileSearchPaths: tileDirs });
  });

  // 1. Routing Engine Endpoint
  app.post('/api/v1/route', async (req, res) => {
    const start = performance.now();
    const parsed = routeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan rute tidak valid', details: parsed.error.flatten() });
      return;
    }

    const { waypoints, profile, avoidTolls } = parsed.data;
    const key = hashKey('route', { waypoints, profile, avoidTolls });
    const cached = await cacheService.get<Record<string, unknown>>(key);

    if (cached) {
      const computeTimeMs = Number((performance.now() - start).toFixed(2));
      metricsService.recordCacheEvent(true);
      eventBus.publish({
        type: 'cache.hit',
        service: 'cache-service',
        summary: `Cache hit rute ${profile} (${waypoints.length} waypoint)`,
        durationMs: computeTimeMs,
      });
      res.json({ ...cached, cacheHit: true, computeTimeMs });
      return;
    }

    metricsService.recordCacheEvent(false);

    const disableLiveOsrm = process.env.VITEST === 'true' || process.env.DISABLE_LIVE_OSRM === 'true';
    let result: Omit<import('../src/shared/types.js').RouteResponse, 'cacheHit' | 'computeTimeMs'> | null = null;

    if (!disableLiveOsrm) {
      try {
        result = await fetchOsrmRoute(waypoints, profile, avoidTolls);
      } catch {
        result = null;
      }
    }

    if (!result) {
      const fallback = routingEngine.calculateRoute(waypoints, profile, avoidTolls);
      const maxSnapDist = Math.max(...fallback.snappedWaypoints.map((w) => w.snapDistanceMeters));
      if (!disableLiveOsrm && maxSnapDist > 30000) {
        res.status(503).json({
          error:
            'Titik berada di luar graf demo offline Jabodetabek dan server routing jalan (OSRM) sedang tidak terjangkau. Atur env OSRM_URL atau periksa koneksi internet server.',
        });
        return;
      }
      result = { ...fallback, engine: 'jabodetabek-demo-graph' };
    }

    const computeTimeMs = Number((performance.now() - start).toFixed(2));

    await cacheService.set(key, result, 300);
    metricsService.recordCalculation(profile, result.distanceMeters);
    eventBus.publish({
      type: 'route.calculated',
      service: 'routing-engine',
      summary: `Rute ${profile} ${(result.distanceMeters / 1000).toFixed(1)} km (${waypoints.length} titik · ${result.engine === 'osrm-road-graph' ? 'OSRM' : 'graf lokal'})`,
      durationMs: computeTimeMs,
    });

    res.json({ ...result, cacheHit: false, computeTimeMs });
  });

  // 2. Matrix Endpoint
  app.post('/api/v1/matrix', async (req, res) => {
    const start = performance.now();
    const parsed = matrixSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan matrix tidak valid', details: parsed.error.flatten() });
      return;
    }

    const { locations, labels, profile, avoidTolls } = parsed.data;
    const key = hashKey('matrix', { locations, profile, avoidTolls });
    const cached = await cacheService.get<Record<string, unknown>>(key);

    if (cached) {
      const computeTimeMs = Number((performance.now() - start).toFixed(2));
      metricsService.recordCacheEvent(true);
      res.json({ ...cached, cacheHit: true, computeTimeMs });
      return;
    }

    metricsService.recordCacheEvent(false);
    const result = routingEngine.calculateMatrix(locations, labels, profile, avoidTolls);
    const computeTimeMs = Number((performance.now() - start).toFixed(2));

    await cacheService.set(key, result, 300);
    eventBus.publish({
      type: 'matrix.computed',
      service: 'matrix-service',
      summary: `Matrix ${locations.length}×${locations.length} (${profile}) selesai`,
      durationMs: computeTimeMs,
    });

    res.json({ ...result, cacheHit: false, computeTimeMs });
  });

  // 3. Fleet Route Optimization (VRP / TSP)
  app.post('/api/v1/optimize', async (req, res) => {
    const start = performance.now();
    const parsed = optimizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Permintaan optimasi tidak valid', details: parsed.error.flatten() });
      return;
    }

    const key = hashKey('optimize', parsed.data);
    const cached = await cacheService.get<Record<string, unknown>>(key);
    if (cached) {
      const computeTimeMs = Number((performance.now() - start).toFixed(2));
      metricsService.recordCacheEvent(true);
      res.json({ ...cached, cacheHit: true, computeTimeMs });
      return;
    }

    metricsService.recordCacheEvent(false);
    const result = routingEngine.optimizeFleet(parsed.data);
    const computeTimeMs = Number((performance.now() - start).toFixed(2));

    await cacheService.set(key, result, 300);
    metricsService.recordCalculation(
      parsed.data.profile,
      result.totalDistanceMeters,
      result.savingsMeters,
      result.savingsPercent
    );
    eventBus.publish({
      type: 'route.optimized',
      service: 'optimize-service',
      summary: `Optimasi ${result.vehicles} armada, hemat ${result.savingsPercent}% (${(result.savingsMeters / 1000).toFixed(1)} km)`,
      durationMs: computeTimeMs,
    });

    res.json({ ...result, cacheHit: false, computeTimeMs });
  });

  // 4. Autocomplete (OSM PBF + PostGIS imported + seed fallback)
  app.get('/api/v1/autocomplete', async (req, res) => {
    const start = performance.now();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Math.max(1, Math.min(20, Number(req.query.limit) || 8));
    const results = await spatialStore.autocompleteAsync(q, limit);
    res.json({
      query: q,
      count: results.length,
      results,
      computeTimeMs: Number((performance.now() - start).toFixed(2)),
    });
  });

  // 5. Forward Geocode (OSM PBF + PostGIS imported + seed fallback)
  app.get('/api/v1/geocode', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Parameter q wajib diisi' });
      return;
    }
    const match = await spatialStore.geocodeAsync(q);
    eventBus.publish({
      type: 'geocode.queried',
      service: 'geocode-service',
      summary: `Forward geocode "${q}" → ${match ? `${match.name} (${match.source || 'seed'})` : 'tidak ditemukan'}`,
      durationMs: 1.2,
    });
    if (!match) {
      res.status(404).json({ error: 'Alamat tidak ditemukan pada indeks OSM PBF maupun PostGIS.' });
      return;
    }
    res.json({ result: match });
  });

  // 6. Reverse Geocode (OSM PBF + PostGIS imported + seed fallback)
  app.get('/api/v1/reverse', async (req, res) => {
    const lng = Number(req.query.lng);
    const lat = Number(req.query.lat);
    if (!isValidCoord({ lng, lat })) {
      res.status(400).json({ error: 'Parameter lng dan lat tidak valid' });
      return;
    }
    const result = await spatialStore.reverseGeocodeAsync(lng, lat);
    res.json({ result });
  });

  // 7. POI Search (OSM PBF + PostGIS ST_DWithin + imported layers)
  app.get('/api/v1/pois', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawCat = typeof req.query.category === 'string' ? req.query.category : undefined;
    const category = rawCat && poiCategories.includes(rawCat as PoiCategory)
      ? (rawCat as PoiCategory)
      : undefined;
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const radiusMeters = req.query.radius !== undefined ? Number(req.query.radius) : undefined;
    const limit = req.query.limit !== undefined ? Number(req.query.limit) : 50;

    const results = await spatialStore.searchPoisAsync({
      query,
      category,
      city,
      lng: Number.isFinite(lng) ? lng : undefined,
      lat: Number.isFinite(lat) ? lat : undefined,
      radiusMeters: Number.isFinite(radiusMeters) ? radiusMeters : undefined,
      limit: Number.isFinite(limit) ? limit : 50,
    });

    eventBus.publish({
      type: 'poi.searched',
      service: 'spatial-store',
      summary: `Pencarian POI (${category || 'semua'}) → ${results.length} hasil`,
      durationMs: 1.5,
    });

    res.json({
      driver: spatialStore.getDriver(),
      count: results.length,
      results,
    });
  });

  // 8. Custom Layers GeoJSON CRUD (persisted in PostGIS when connected)
  app.get('/api/v1/layers', async (_req, res) => {
    await spatialStore.ensureReady();
    res.json({ layers: spatialStore.getLayers() });
  });

  app.post('/api/v1/layers/import', async (req, res) => {
    const parsed = importLayerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Format GeoJSON tidak valid', details: parsed.error.flatten() });
      return;
    }

    const normalizedFeatures = normalizeGeoJsonPayload(parsed.data.data);
    if (normalizedFeatures.length === 0) {
      res.status(400).json({
        error: 'GeoJSON tidak memiliki fitur dengan geometri valid (Point, LineString, Polygon, Multi*, atau GeometryCollection).',
      });
      return;
    }
    if (normalizedFeatures.length > 25000) {
      res.status(413).json({
        error: 'Payload JSON langsung maksimal 25.000 fitur. Gunakan Upload Dataset Produksi (.geojson) untuk file lebih besar hingga 500 MB.',
      });
      return;
    }

    try {
      const layer = await spatialStore.importLayer({
        name: parsed.data.name,
        description: parsed.data.description,
        color: parsed.data.color,
        data: {
          type: 'FeatureCollection',
          features: normalizedFeatures.slice(0, 10000),
        },
        allFeatures: normalizedFeatures,
        totalFeatureCount: normalizedFeatures.length,
        source: 'import',
      });

      eventBus.publish({
        type: 'layer.imported',
        service: 'spatial-store',
        summary: `Layer "${layer.name}" diimpor (${layer.featureCount} fitur · ${spatialStore.getDriver()})`,
        durationMs: 2.1,
      });

      res.status(201).json({ layer });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan layer GeoJSON.' });
    }
  });

  app.patch('/api/v1/layers/:id', async (req, res) => {
    const visible = typeof req.body?.visible === 'boolean' ? req.body.visible : undefined;
    if (visible === undefined) {
      res.status(400).json({ error: 'Field visible (boolean) wajib diisi' });
      return;
    }
    const updated = await spatialStore.toggleLayerVisibility(req.params.id, visible);
    if (!updated) {
      res.status(404).json({ error: 'Layer tidak ditemukan' });
      return;
    }
    res.json({ layer: updated });
  });

  app.get('/api/v1/layers/:id/export', (req, res) => {
    const layer = spatialStore.getLayerById(req.params.id);
    if (!layer) {
      res.status(404).json({ error: 'Layer tidak ditemukan' });
      return;
    }
    const safeFileName = layer.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layer';
    res.setHeader('Content-Type', 'application/geo+json');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}.geojson"`);
    res.send(JSON.stringify(layer.data, null, 2));
  });

  app.delete('/api/v1/layers/:id', async (req, res) => {
    const ok = await spatialStore.deleteLayer(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Layer tidak ditemukan' });
      return;
    }
    eventBus.publish({
      type: 'layer.deleted',
      service: 'spatial-store',
      summary: `Layer ${req.params.id} dihapus`,
      durationMs: 0.8,
    });
    res.json({ deleted: true, id: req.params.id });
  });

  // 9. Analytics, Monitoring & Event Stream
  app.get('/api/v1/analytics', (_req, res) => {
    res.json(metricsService.getAnalyticsSnapshot());
  });

  app.get('/api/v1/metrics/snapshot', (_req, res) => {
    res.json(metricsService.getMonitoringSnapshot());
  });

  app.get('/api/v1/events', (req, res) => {
    const limit = Number(req.query.limit) || 30;
    res.json({ events: eventBus.getRecent(limit) });
  });

  // Cache clear helper for testing / admin
  app.post('/api/v1/cache/flush', requireSessionAdmin, (_req, res) => {
    cacheService.clear();
    res.json({ flushed: true, stats: cacheService.getStats() });
  });

  // Safe JSON error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: err.message || 'Terjadi kesalahan internal server' });
  });

  return app;
}
