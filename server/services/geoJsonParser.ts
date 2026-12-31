import fs from 'node:fs';
import { GeoJsonFeatureCollection } from '../../src/shared/types.js';

export type SupportedGeoJsonGeometryType =
  | 'Point'
  | 'LineString'
  | 'Polygon'
  | 'MultiPoint'
  | 'MultiLineString'
  | 'MultiPolygon';

const SUPPORTED_GEOM_TYPES = new Set<string>([
  'Point',
  'LineString',
  'Polygon',
  'MultiPoint',
  'MultiLineString',
  'MultiPolygon',
]);

export type NormalizedFeature = GeoJsonFeatureCollection['features'][number];

export interface ParsedGeoJsonSummary {
  totalFeatures: number;
  validFeatures: number;
  skippedInvalid: number;
  previewTruncated: boolean;
  previewFeatures: NormalizedFeature[];
  geometryTypes: string[];
  center: { lng: number; lat: number } | null;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function extractFirstCoord(coordinates: unknown): { lng: number; lat: number } | null {
  if (!Array.isArray(coordinates)) return null;
  if (
    coordinates.length >= 2 &&
    typeof coordinates[0] === 'number' &&
    typeof coordinates[1] === 'number' &&
    Number.isFinite(coordinates[0]) &&
    Number.isFinite(coordinates[1])
  ) {
    const [lng, lat] = coordinates;
    if (lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) {
      return { lng, lat };
    }
    return null;
  }
  for (const child of coordinates) {
    const found = extractFirstCoord(child);
    if (found) return found;
  }
  return null;
}

export function normalizeGeometry(
  rawGeom: unknown
): Array<{ type: SupportedGeoJsonGeometryType; coordinates: unknown }> {
  if (!rawGeom || typeof rawGeom !== 'object') return [];
  const g = rawGeom as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  const type = typeof g.type === 'string' ? g.type : '';

  if (SUPPORTED_GEOM_TYPES.has(type) && Array.isArray(g.coordinates)) {
    return [{ type: type as SupportedGeoJsonGeometryType, coordinates: g.coordinates }];
  }

  if (type === 'GeometryCollection' && Array.isArray(g.geometries)) {
    const flat: Array<{ type: SupportedGeoJsonGeometryType; coordinates: unknown }> = [];
    for (const sub of g.geometries) {
      flat.push(...normalizeGeometry(sub));
    }
    return flat;
  }

  return [];
}

export function normalizeSingleFeature(raw: unknown): NormalizedFeature[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as {
    type?: unknown;
    geometry?: unknown;
    properties?: unknown;
    id?: unknown;
  };

  if (obj.type === 'Feature') {
    const geoms = normalizeGeometry(obj.geometry);
    if (geoms.length === 0) return [];
    const safeProps: Record<string, unknown> =
      obj.properties && typeof obj.properties === 'object' && !Array.isArray(obj.properties)
        ? { ...(obj.properties as Record<string, unknown>) }
        : {};
    if (obj.id !== undefined && safeProps.id === undefined) {
      safeProps.id = obj.id;
    }
    return geoms.map((geometry) => ({
      type: 'Feature',
      geometry,
      properties: safeProps,
    }));
  }

  // Allow bare geometry objects
  const geoms = normalizeGeometry(raw);
  if (geoms.length > 0) {
    return geoms.map((geometry) => ({
      type: 'Feature',
      geometry,
      properties: {},
    }));
  }

  return [];
}

export function normalizeGeoJsonPayload(rawPayload: unknown): NormalizedFeature[] {
  if (!rawPayload || typeof rawPayload !== 'object') return [];

  if (Array.isArray(rawPayload)) {
    const out: NormalizedFeature[] = [];
    for (const item of rawPayload) {
      out.push(...normalizeSingleFeature(item));
    }
    return out;
  }

  const obj = rawPayload as { type?: unknown; features?: unknown };
  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    const out: NormalizedFeature[] = [];
    for (const feat of obj.features) {
      out.push(...normalizeSingleFeature(feat));
    }
    return out;
  }

  return normalizeSingleFeature(rawPayload);
}

/**
 * Streams a GeoJSON file from disk without exceeding V8 max string length (~512 MB).
 * Handles FeatureCollection of any size up to 500 MB (UTF-8 BOM safe),
 * plus falls back to full JSON parse for single Feature / bare Geometry / array files <= 64 MB.
 */
export async function parseGeoJsonFileStream(
  filePath: string,
  options?: {
    previewLimit?: number;
    onFeature?: (feature: NormalizedFeature) => void;
  }
): Promise<ParsedGeoJsonSummary> {
  const previewLimit = options?.previewLimit ?? 10000;
  const stat = fs.statSync(filePath);
  const previewFeatures: NormalizedFeature[] = [];
  const geomTypeSet = new Set<string>();
  let totalFeatures = 0;
  let validFeatures = 0;
  let skippedInvalid = 0;
  let center: { lng: number; lat: number } | null = null;

  const recordParsed = (rawObj: unknown) => {
    totalFeatures += 1;
    const normalized = normalizeSingleFeature(rawObj);
    if (normalized.length === 0) {
      skippedInvalid += 1;
      return;
    }
    for (const feat of normalized) {
      validFeatures += 1;
      geomTypeSet.add(feat.geometry.type);
      if (!center) {
        center = extractFirstCoord(feat.geometry.coordinates);
      }
      if (previewFeatures.length < previewLimit) {
        previewFeatures.push(feat);
      }
      options?.onFeature?.(feat);
    }
  };

  // Try fast streaming scan for FeatureCollection "features": [ ... ]
  const streamed = await new Promise<{ foundFeaturesArray: boolean; parseError: Error | null }>((resolve) => {
    const rs = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
    let bomStripped = false;
    let state: 'searching_key' | 'searching_bracket' | 'in_array' | 'done' = 'searching_key';
    let tail = '';
    let braceDepth = 0;
    let inString = false;
    let escaped = false;
    let currentObj = '';
    let settled = false;

    const finish = (foundFeaturesArray: boolean, parseError: Error | null) => {
      if (settled) return;
      settled = true;
      rs.destroy();
      resolve({ foundFeaturesArray, parseError });
    };

    const feedArrayChars = (text: string, startIdx: number) => {
      let i = startIdx;
      while (i < text.length) {
        const ch = text[i++];

        if (inString) {
          if (braceDepth > 0) currentObj += ch;
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }

        if (ch === '"') {
          inString = true;
          if (braceDepth > 0) currentObj += ch;
          continue;
        }

        if (ch === '{') {
          braceDepth += 1;
          currentObj += ch;
          continue;
        }

        if (ch === '}') {
          if (braceDepth > 0) {
            braceDepth -= 1;
            currentObj += ch;
            if (braceDepth === 0) {
              try {
                const parsed = JSON.parse(currentObj);
                recordParsed(parsed);
              } catch {
                skippedInvalid += 1;
              }
              currentObj = '';
            }
          }
          continue;
        }

        if (braceDepth > 0) {
          currentObj += ch;
        } else if (ch === ']') {
          state = 'done';
          return;
        }
      }
    };

    rs.on('data', (rawChunk) => {
      if (settled || state === 'done') return;
      let chunk = typeof rawChunk === 'string' ? rawChunk : rawChunk.toString('utf8');
      if (!bomStripped) {
        chunk = stripBom(chunk);
        bomStripped = true;
      }

      if (state === 'searching_key') {
        const combined = tail + chunk;
        const match = /"features"\s*:/.exec(combined);
        if (match) {
          const afterColon = match.index + match[0].length;
          state = 'searching_bracket';
          tail = '';
          const bracketIdx = combined.indexOf('[', afterColon);
          if (bracketIdx !== -1) {
            state = 'in_array';
            feedArrayChars(combined, bracketIdx + 1);
          } else {
            tail = combined.slice(afterColon);
          }
        } else {
          // Keep small overlap so `"features":` split across chunk boundaries still matches
          tail = combined.slice(-64);
          // Bail out quickly if file clearly isn't a FeatureCollection within first 2 MB
          if (stat.size <= 64 * 1024 * 1024 && combined.length > 2 * 1024 * 1024) {
            finish(false, null);
          }
        }
        return;
      }

      if (state === 'searching_bracket') {
        const combined = tail + chunk;
        const bracketIdx = combined.indexOf('[');
        if (bracketIdx !== -1) {
          state = 'in_array';
          tail = '';
          feedArrayChars(combined, bracketIdx + 1);
        } else {
          if (/\S/.test(combined.replace(/^\s*/, ''))) {
            finish(false, null);
            return;
          }
          tail = combined.slice(-32);
        }
        return;
      }

      if (state === 'in_array') {
        feedArrayChars(chunk, 0);
      }
    });

    rs.on('error', (err) => finish(false, err));
    rs.on('end', () => finish(state === 'in_array' || state === 'done', null));
  });

  if (streamed.parseError) {
    throw streamed.parseError;
  }

  // Fallback for single Feature, bare Geometry, or JSON array of features (<= 64 MB)
  if (!streamed.foundFeaturesArray) {
    if (stat.size > 64 * 1024 * 1024) {
      throw new Error('File GeoJSON > 64 MB harus berformat FeatureCollection dengan array "features".');
    }
    const text = stripBom(fs.readFileSync(filePath, 'utf8'));
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('File GeoJSON tidak dapat diparse sebagai JSON yang valid.');
    }

    const features = normalizeGeoJsonPayload(parsed);
    totalFeatures = features.length;
    for (const feat of features) {
      validFeatures += 1;
      geomTypeSet.add(feat.geometry.type);
      if (!center) {
        center = extractFirstCoord(feat.geometry.coordinates);
      }
      if (previewFeatures.length < previewLimit) {
        previewFeatures.push(feat);
      }
      options?.onFeature?.(feat);
    }
  }

  return {
    totalFeatures,
    validFeatures,
    skippedInvalid,
    previewTruncated: validFeatures > previewFeatures.length,
    previewFeatures,
    geometryTypes: Array.from(geomTypeSet),
    center,
  };
}
