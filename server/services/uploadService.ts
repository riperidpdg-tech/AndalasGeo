import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Busboy from 'busboy';
import { Request } from 'express';
import { UploadedDatasetRecord, PoiItem } from '../../src/shared/types.js';
import { NormalizedFeature, parseGeoJsonFileStream } from './geoJsonParser.js';
import { osmPbfIndex } from './osmPbfIndex.js';
import {
  DEFAULT_MAX_IMPORT_POIS,
  extractSinglePoiFromFeature,
  spatialStore,
} from './spatialStore.js';

const PMTILES_MAGIC = Buffer.from('PMTiles', 'ascii');
const MAX_GEOJSON_PREVIEW_FEATURES = 10000;
const MAX_GEOJSON_PERSIST_IN_MEMORY_FEATURES = DEFAULT_MAX_IMPORT_POIS;

export type AllowedDatasetType = 'geojson' | 'pmtiles' | 'osm-pbf';

export function resolveUploadDir(): string {
  const candidates = [
    ...(process.env.PMTILES_DIR ? [path.resolve(process.env.PMTILES_DIR)] : []),
    '/data',
    path.resolve(process.cwd(), 'data'),
  ];

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir)) {
        fs.accessSync(dir, fs.constants.W_OK);
        return dir;
      }
    } catch {
      // Directory exists but read-only or inaccessible; try next candidate
    }
  }

  const fallback = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

export function classifyDatasetFilename(rawName: string): {
  sanitized: string;
  type: AllowedDatasetType;
} | null {
  const base = path.basename(rawName || '').trim();
  const lowered = base.toLowerCase();

  let type: AllowedDatasetType | null = null;
  let ext = '';
  if (lowered.endsWith('.osm.pbf')) {
    type = 'osm-pbf';
    ext = '.osm.pbf';
  } else if (lowered.endsWith('.pmtiles')) {
    type = 'pmtiles';
    ext = '.pmtiles';
  } else if (lowered.endsWith('.geojson')) {
    type = 'geojson';
    ext = '.geojson';
  } else if (lowered.endsWith('.json')) {
    type = 'geojson';
    ext = '.json';
  }

  if (!type) return null;

  const stemRaw = base.slice(0, base.length - ext.length);
  const stem = stemRaw
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);

  if (!stem) return null;
  const sanitized = `${stem}${ext}`;
  if (!/^[a-zA-Z0-9._-]+$/.test(sanitized)) return null;

  return { sanitized, type };
}

function isInsideDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function verifyPmtilesMagic(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(7);
    const bytesRead = fs.readSync(fd, header, 0, 7, 0);
    if (bytesRead < 7) return false;
    return header.equals(PMTILES_MAGIC);
  } finally {
    fs.closeSync(fd);
  }
}

export function listUploadedDatasets(searchDirs: string[]): UploadedDatasetRecord[] {
  const seen = new Map<string, UploadedDatasetRecord>();

  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.endsWith('.part')) continue;
      const classified = classifyDatasetFilename(entry);
      if (!classified || seen.has(classified.sanitized)) continue;
      const fullPath = path.resolve(dir, entry);
      if (!isInsideDir(fullPath, dir)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        const meta = spatialStore.getUploadedDatasetMeta(entry);
        seen.set(entry, {
          filename: entry,
          type: classified.type,
          sizeBytes: stat.size,
          uploadedAt: stat.mtime.toISOString(),
          tileUrl: classified.type === 'pmtiles' ? `/tiles/${encodeURIComponent(entry)}` : undefined,
          importedLayerId: meta?.importedLayerId,
          importedFeatureCount: meta?.importedFeatureCount,
          indexedStatus: meta?.indexedStatus,
        });
      } catch {
        // Skip unreadable file
      }
    }
  }

  return Array.from(seen.values()).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function deleteUploadedDataset(filename: string, searchDirs: string[]): boolean {
  const classified = classifyDatasetFilename(filename);
  if (!classified || classified.sanitized !== filename) return false;

  let removed = false;
  for (const dir of searchDirs) {
    const fullPath = path.resolve(dir, classified.sanitized);
    if (!isInsideDir(fullPath, dir)) continue;
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      fs.unlinkSync(fullPath);
      removed = true;
    }
  }
  return removed;
}

async function importGeoJsonFileIntoStore(
  filePath: string,
  filename: string,
  sizeBytes: number,
  options?: { layerName?: string; layerColor?: string }
): Promise<{
  layerId: string;
  featureCount: number;
  skippedInvalid: number;
  previewTruncated: boolean;
  center: { lng: number; lat: number } | null;
}> {
  const layerId = `layer_${crypto.randomBytes(4).toString('hex')}`;
  const layerName =
    options?.layerName?.trim() ||
    filename.replace(/\.(geo)?json$/i, '').replace(/[-_]+/g, ' ');
  const shouldCollectFullGeoms = spatialStore.getDriver() === 'postgis';
  const allFeatures: NormalizedFeature[] = [];
  const extractedPois: PoiItem[] = [];
  let featureIdx = 0;

  const summary = await parseGeoJsonFileStream(filePath, {
    previewLimit: MAX_GEOJSON_PREVIEW_FEATURES,
    onFeature: (feat) => {
      if (extractedPois.length < DEFAULT_MAX_IMPORT_POIS) {
        const poi = extractSinglePoiFromFeature(layerId, layerName, feat, featureIdx);
        if (poi) extractedPois.push(poi);
      }
      if (shouldCollectFullGeoms && allFeatures.length < MAX_GEOJSON_PERSIST_IN_MEMORY_FEATURES) {
        allFeatures.push(feat);
      }
      featureIdx += 1;
    },
  });

  if (summary.validFeatures === 0) {
    throw new UploadError(
      400,
      'File GeoJSON tidak memiliki fitur dengan geometri valid (Point, LineString, Polygon, Multi*, atau GeometryCollection).'
    );
  }

  const labelSize =
    sizeBytes >= 1024 * 1024
      ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : `${(sizeBytes / 1024).toFixed(1)} KB`;

  const layer = await spatialStore.importLayer({
    layerId,
    name: layerName,
    description:
      summary.skippedInvalid > 0
        ? `Diunggah dari ${filename} (${labelSize}, ${summary.validFeatures} valid, ${summary.skippedInvalid} dilewati)`
        : `Diunggah dari ${filename} (${labelSize})`,
    color:
      options?.layerColor && /^#[0-9a-fA-F]{6}$/.test(options.layerColor)
        ? options.layerColor
        : '#0369A1',
    source: 'import',
    totalFeatureCount: summary.validFeatures,
    ...(shouldCollectFullGeoms ? { allFeatures } : {}),
    preExtractedPois: extractedPois,
    data: {
      type: 'FeatureCollection',
      features: summary.previewFeatures,
    },
  });

  return {
    layerId: layer.id,
    featureCount: layer.featureCount,
    skippedInvalid: summary.skippedInvalid,
    previewTruncated: summary.previewTruncated,
    center: summary.center,
  };
}

export async function importExistingGeoJsonDataset(
  filename: string,
  searchDirs: string[],
  options?: { layerName?: string; layerColor?: string }
): Promise<{
  dataset: UploadedDatasetRecord;
  center: { lng: number; lat: number } | null;
}> {
  const classified = classifyDatasetFilename(filename);
  if (!classified || classified.sanitized !== filename || classified.type !== 'geojson') {
    throw new UploadError(400, 'File bukan arsip GeoJSON (.geojson / .json) yang valid.');
  }

  let foundPath: string | null = null;
  for (const dir of searchDirs) {
    const candidate = path.resolve(dir, classified.sanitized);
    if (isInsideDir(candidate, dir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      foundPath = candidate;
      break;
    }
  }

  if (!foundPath) {
    throw new UploadError(404, `File ${filename} tidak ditemukan di penyimpanan server.`);
  }

  const stat = fs.statSync(foundPath);
  const imported = await importGeoJsonFileIntoStore(foundPath, classified.sanitized, stat.size, options);
  const indexedStatus = spatialStore.getDriver() === 'postgis' ? 'postgis-imported' : 'memory-imported';

  const record: UploadedDatasetRecord = {
    filename: classified.sanitized,
    type: 'geojson',
    sizeBytes: stat.size,
    uploadedAt: stat.mtime.toISOString(),
    importedLayerId: imported.layerId,
    importedFeatureCount: imported.featureCount,
    indexedStatus,
  };

  await spatialStore.recordUploadedDataset({
    ...record,
    storagePath: foundPath,
  });

  return { dataset: record, center: imported.center };
}

export class UploadError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function handleStreamingDatasetUpload(
  req: Request,
  maxBytes: number
): Promise<UploadedDatasetRecord> {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new UploadError(400, 'Content-Type harus multipart/form-data.');
  }

  const declaredLength = Number(req.headers['content-length'] || 0);
  // Allow slight multipart overhead (1 MB) for headers/boundaries
  if (declaredLength > maxBytes + 1024 * 1024) {
    throw new UploadError(
      413,
      `Ukuran file melebihi batas maksimum ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`
    );
  }

  const uploadDir = resolveUploadDir();
  fs.mkdirSync(uploadDir, { recursive: true });

  return new Promise<UploadedDatasetRecord>((resolve, reject) => {
    let settled = false;
    let fileSeen = false;
    let bytesWritten = 0;
    let layerNameOverride = '';
    let layerColorOverride = '';
    let tempFilePath: string | null = null;
    let finalFilePath: string | null = null;
    let writeStream: fs.WriteStream | null = null;
    let classified: { sanitized: string; type: AllowedDatasetType } | null = null;

    const cleanupTemp = () => {
      if (writeStream) {
        writeStream.destroy();
        writeStream = null;
      }
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch {
          // Ignore cleanup errors
        }
      }
    };

    const fail = (statusCode: number, message: string) => {
      if (settled) return;
      settled = true;
      cleanupTemp();
      req.unpipe(bb);
      req.resume();
      reject(new UploadError(statusCode, message));
    };

    const bb = Busboy({
      headers: req.headers,
      limits: {
        files: 1,
        fields: 5,
        fileSize: maxBytes,
      },
    });

    bb.on('field', (name, val) => {
      if (name === 'layerName') layerNameOverride = String(val || '').trim().slice(0, 120);
      if (name === 'layerColor' && /^#[0-9a-fA-F]{6}$/.test(String(val || ''))) {
        layerColorOverride = String(val);
      }
    });

    bb.on('file', (_fieldname, fileStream, info) => {
      if (fileSeen) {
        fileStream.resume();
        return;
      }
      fileSeen = true;

      const parsedName = classifyDatasetFilename(info.filename || '');
      if (!parsedName) {
        fileStream.resume();
        fail(400, 'Format file tidak didukung. Gunakan .geojson, .json, .pmtiles, atau .osm.pbf.');
        return;
      }
      classified = parsedName;

      const targetPath = path.resolve(uploadDir, parsedName.sanitized);
      if (!isInsideDir(targetPath, uploadDir)) {
        fileStream.resume();
        fail(400, 'Nama file tidak valid.');
        return;
      }
      finalFilePath = targetPath;
      tempFilePath = path.resolve(
        uploadDir,
        `.upload-${crypto.randomBytes(8).toString('hex')}-${parsedName.sanitized}.part`
      );
      if (!isInsideDir(tempFilePath, uploadDir)) {
        fileStream.resume();
        fail(400, 'Path upload tidak valid.');
        return;
      }

      const ws = fs.createWriteStream(tempFilePath);
      writeStream = ws;

      ws.on('error', () => {
        fail(500, 'Gagal menulis file ke penyimpanan server.');
      });

      fileStream.on('limit', () => {
        fail(
          413,
          `Ukuran file melebihi batas maksimum ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`
        );
      });

      fileStream.on('data', (chunk: Buffer) => {
        bytesWritten += chunk.length;
        if (bytesWritten > maxBytes) {
          fail(
            413,
            `Ukuran file melebihi batas maksimum ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`
          );
        }
      });

      fileStream.pipe(ws);
    });

    bb.on('error', () => {
      fail(400, 'Gagal membaca stream upload multipart.');
    });

    bb.on('close', () => {
      if (settled) return;
      if (!fileSeen || !classified || !tempFilePath || !finalFilePath) {
        fail(400, 'Tidak ada file yang dikirim.');
        return;
      }
      if (bytesWritten === 0) {
        fail(400, 'File yang diunggah kosong.');
        return;
      }

      const finishWrite = async () => {
        if (settled || !classified || !tempFilePath || !finalFilePath) return;

        try {
          if (classified.type === 'pmtiles') {
            if (!verifyPmtilesMagic(tempFilePath)) {
              fail(400, 'Header arsip PMTiles tidak valid (magic bytes bukan "PMTiles").');
              return;
            }
          }

          let importedLayerId: string | undefined;
          let importedFeatureCount: number | undefined;
          let indexedStatus = classified.type === 'pmtiles' ? 'disk-pmtiles' : 'disk-ready';

          if (classified.type === 'geojson') {
            let imported: Awaited<ReturnType<typeof importGeoJsonFileIntoStore>>;
            try {
              imported = await importGeoJsonFileIntoStore(tempFilePath, classified.sanitized, bytesWritten, {
                layerName: layerNameOverride,
                layerColor: layerColorOverride,
              });
            } catch (err) {
              if (err instanceof UploadError) {
                fail(err.statusCode, err.message);
                return;
              }
              fail(
                400,
                err instanceof Error ? err.message : 'File GeoJSON tidak dapat diparse sebagai JSON yang valid.'
              );
              return;
            }
            importedLayerId = imported.layerId;
            importedFeatureCount = imported.featureCount;
            indexedStatus = spatialStore.getDriver() === 'postgis' ? 'postgis-imported' : 'memory-imported';
          }

          // Atomic rename to final destination
          fs.renameSync(tempFilePath, finalFilePath);
          const stat = fs.statSync(finalFilePath);

          if (classified.type === 'osm-pbf') {
            indexedStatus = 'indexing-queued';
            setTimeout(() => {
              void osmPbfIndex.rebuildIndex(finalFilePath!).catch(() => {});
            }, 50);
          }

          const record: UploadedDatasetRecord = {
            filename: classified.sanitized,
            type: classified.type,
            sizeBytes: stat.size,
            uploadedAt: stat.mtime.toISOString(),
            tileUrl:
              classified.type === 'pmtiles'
                ? `/tiles/${encodeURIComponent(classified.sanitized)}`
                : undefined,
            importedLayerId,
            importedFeatureCount,
            indexedStatus,
          };

          await spatialStore.recordUploadedDataset({
            ...record,
            storagePath: finalFilePath,
          });

          settled = true;
          resolve(record);
        } catch (err) {
          fail(
            500,
            err instanceof Error ? err.message : 'Gagal memvalidasi dan menyimpan file unggahan.'
          );
        }
      };

      if (writeStream && !writeStream.writableFinished) {
        writeStream.once('finish', () => {
          void finishWrite();
        });
      } else {
        void finishWrite();
      }
    });

    req.on('aborted', () => {
      fail(499, 'Upload dibatalkan oleh klien.');
    });

    req.pipe(bb);
  });
}
