import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { PoiCategory, PoiItem } from '../../src/shared/types.js';
import { haversineMeters } from './geoMath.js';

const MAX_BLOB_HEADER_BYTES = 64 * 1024;
const MAX_COMPRESSED_BLOB_BYTES = 32 * 1024 * 1024;
const MAX_DECOMPRESSED_BLOB_BYTES = 32 * 1024 * 1024;
const CELL_SIZE_DEG = 0.25;
const MAX_SEARCH_CACHE_RECORDS = 250000;

export interface OsmPbfManifest {
  version: number;
  sourcePath: string;
  sourceSizeBytes: number;
  sourceMtimeMs: number;
  indexedCount: number;
  gridCells: number;
  builtAt: string;
}

export interface OsmPbfStatus {
  path: string | null;
  available: boolean;
  sizeBytes: number;
  indexDir: string;
  indexed: boolean;
  indexedCount: number;
  gridCells: number;
  building: boolean;
  progressBlobs: number;
  builtAt: string | null;
  lastError: string | null;
  stale: boolean;
}

interface IndexedEntry {
  id: string;
  name: string;
  address: string;
  district: string;
  city: string;
  category: PoiCategory;
  lng: number;
  lat: number;
  postalCode: string;
}

function isInsideDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function cellCoord(lat: number, lng: number): { latCell: number; lngCell: number } {
  return {
    latCell: Math.floor(lat / CELL_SIZE_DEG),
    lngCell: Math.floor(lng / CELL_SIZE_DEG),
  };
}

function cellKey(latCell: number, lngCell: number): string {
  return `${latCell}_${lngCell}`;
}

function decodeZigZag(n: bigint): bigint {
  return (n >> 1n) ^ -(n & 1n);
}

class ProtoReader {
  private buf: Buffer;
  private pos: number;
  private end: number;

  constructor(buf: Buffer, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }

  get eof(): boolean {
    return this.pos >= this.end;
  }

  readVarintBigInt(): bigint {
    let result = 0n;
    let shift = 0n;
    while (this.pos < this.end) {
      const byte = this.buf[this.pos++];
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7n;
      if (shift > 70n) throw new Error('Protobuf varint overflow');
    }
    throw new Error('Unexpected EOF reading protobuf varint');
  }

  readVarintNumber(): number {
    return Number(this.readVarintBigInt());
  }

  readTag(): { fieldNumber: number; wireType: number } | null {
    if (this.pos >= this.end) return null;
    const tag = this.readVarintNumber();
    return { fieldNumber: tag >>> 3, wireType: tag & 0x07 };
  }

  readBytes(): Buffer {
    const len = this.readVarintNumber();
    if (len < 0 || this.pos + len > this.end) {
      throw new Error('Invalid protobuf length-delimited field');
    }
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  skipField(wireType: number): void {
    switch (wireType) {
      case 0:
        this.readVarintBigInt();
        break;
      case 1:
        this.pos += 8;
        break;
      case 2: {
        const len = this.readVarintNumber();
        this.pos += len;
        break;
      }
      case 5:
        this.pos += 4;
        break;
      default:
        throw new Error(`Unsupported protobuf wire type: ${wireType}`);
    }
    if (this.pos > this.end) {
      throw new Error('Unexpected EOF skipping protobuf field');
    }
  }
}

function parseBlobHeader(buf: Buffer): { type: string; datasize: number } {
  const reader = new ProtoReader(buf);
  let type = '';
  let datasize = 0;
  while (!reader.eof) {
    const tag = reader.readTag();
    if (!tag) break;
    if (tag.fieldNumber === 1 && tag.wireType === 2) {
      type = reader.readBytes().toString('utf8');
    } else if (tag.fieldNumber === 3 && tag.wireType === 0) {
      datasize = reader.readVarintNumber();
    } else {
      reader.skipField(tag.wireType);
    }
  }
  return { type, datasize };
}

function parseBlobData(buf: Buffer): Buffer | null {
  const reader = new ProtoReader(buf);
  let raw: Buffer | null = null;
  let rawSize = 0;
  let zlibData: Buffer | null = null;

  while (!reader.eof) {
    const tag = reader.readTag();
    if (!tag) break;
    if (tag.fieldNumber === 1 && tag.wireType === 2) {
      raw = reader.readBytes();
    } else if (tag.fieldNumber === 2 && tag.wireType === 0) {
      rawSize = reader.readVarintNumber();
    } else if (tag.fieldNumber === 3 && tag.wireType === 2) {
      zlibData = reader.readBytes();
    } else {
      reader.skipField(tag.wireType);
    }
  }

  if (raw) {
    if (raw.length > MAX_DECOMPRESSED_BLOB_BYTES) {
      throw new Error('Ukuran blob PBF melebihi batas 32 MB.');
    }
    return raw;
  }

  if (zlibData) {
    if (rawSize > MAX_DECOMPRESSED_BLOB_BYTES) {
      throw new Error('Ukuran raw_size blob PBF melebihi batas 32 MB.');
    }
    const inflated = zlib.inflateSync(zlibData, { maxOutputLength: MAX_DECOMPRESSED_BLOB_BYTES });
    return inflated;
  }

  return null;
}

function parseStringTable(buf: Buffer): string[] {
  const reader = new ProtoReader(buf);
  const strings: string[] = [];
  while (!reader.eof) {
    const tag = reader.readTag();
    if (!tag) break;
    if (tag.fieldNumber === 1 && tag.wireType === 2) {
      strings.push(reader.readBytes().toString('utf8'));
    } else {
      reader.skipField(tag.wireType);
    }
  }
  return strings;
}

const RELEVANT_TAG_KEYS = new Set([
  'place',
  'amenity',
  'shop',
  'tourism',
  'healthcare',
  'office',
  'public_transport',
  'railway',
  'aeroway',
  'industrial',
  'leisure',
  'highway',
  'addr:street',
  'addr:full',
]);

function inferCategoryFromTags(tags: Record<string, string>): PoiCategory | null {
  const amenity = (tags.amenity || '').toLowerCase();
  const healthcare = (tags.healthcare || '').toLowerCase();
  const aeroway = (tags.aeroway || '').toLowerCase();
  const railway = (tags.railway || '').toLowerCase();
  const pt = (tags.public_transport || '').toLowerCase();
  const shop = (tags.shop || '').toLowerCase();
  const office = (tags.office || '').toLowerCase();
  const industrial = (tags.industrial || '').toLowerCase();
  const place = (tags.place || '').toLowerCase();
  const tourism = (tags.tourism || '').toLowerCase();
  const highway = (tags.highway || '').toLowerCase();

  if (amenity === 'fuel' || amenity === 'charging_station') return 'spbu';
  if (
    amenity === 'hospital' ||
    amenity === 'clinic' ||
    amenity === 'doctors' ||
    amenity === 'pharmacy' ||
    healthcare.length > 0
  ) {
    return 'rumah_sakit';
  }
  if (aeroway === 'aerodrome' || aeroway === 'terminal') return 'bandara';
  if (amenity === 'ferry_terminal' || tags.harbour === 'yes' || industrial === 'port') return 'pelabuhan';
  if (
    railway === 'station' ||
    railway === 'halt' ||
    railway === 'subway_entrance' ||
    pt === 'station' ||
    amenity === 'bus_station' ||
    highway === 'bus_stop'
  ) {
    return 'stasiun';
  }
  if (industrial === 'warehouse' || tags.building === 'warehouse' || tags.building === 'industrial') {
    return 'gudang';
  }
  if (
    shop.length > 0 ||
    amenity === 'marketplace' ||
    amenity === 'restaurant' ||
    amenity === 'cafe' ||
    amenity === 'bank' ||
    amenity === 'atm' ||
    tourism === 'hotel' ||
    tourism === 'attraction' ||
    tourism === 'museum'
  ) {
    return 'ritel';
  }
  if (
    office.length > 0 ||
    place.length > 0 ||
    amenity === 'townhall' ||
    amenity === 'courthouse' ||
    amenity === 'police' ||
    amenity === 'school' ||
    amenity === 'university' ||
    amenity === 'college' ||
    amenity === 'place_of_worship' ||
    amenity === 'post_office' ||
    Boolean(tags['addr:street']) ||
    Boolean(tags['addr:full']) ||
    (highway.length > 0 && Boolean(tags.name))
  ) {
    return 'kantor';
  }

  return null;
}

function toEntryFromNode(
  id: bigint,
  lat: number,
  lng: number,
  tags: Record<string, string>
): IndexedEntry | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  const hasRelevantTag = Object.keys(tags).some((k) => RELEVANT_TAG_KEYS.has(k));
  const rawName = (tags.name || tags['name:id'] || tags['addr:full'] || tags['addr:street'] || '').trim();
  if (!rawName || !hasRelevantTag) return null;

  const category = inferCategoryFromTags(tags);
  if (!category) return null;

  const district = (
    tags['addr:suburb'] ||
    tags['addr:district'] ||
    tags['is_in:district'] ||
    tags.place ||
    tags.amenity ||
    tags.highway ||
    'Indonesia'
  ).trim();

  const city = (
    tags['addr:city'] ||
    tags['addr:county'] ||
    tags['addr:regency'] ||
    tags['addr:province'] ||
    tags['is_in:city'] ||
    tags['is_in:province'] ||
    'Indonesia'
  ).trim();

  const streetParts = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ').trim();
  const address =
    (tags['addr:full'] || streetParts || [rawName, district !== 'Indonesia' ? district : '', city !== 'Indonesia' ? city : ''].filter(Boolean).join(', ')).trim() ||
    `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  return {
    id: `osm_n${id.toString()}`,
    name: rawName,
    address,
    district,
    city,
    category,
    lng: Number(lng.toFixed(6)),
    lat: Number(lat.toFixed(6)),
    postalCode: (tags['addr:postcode'] || '').trim(),
  };
}

function parsePrimitiveBlock(buf: Buffer, onEntry: (entry: IndexedEntry) => void): void {
  const reader = new ProtoReader(buf);
  let stringTable: string[] = [];
  const groups: Buffer[] = [];
  let granularity = 100;
  let latOffset = 0n;
  let lonOffset = 0n;

  while (!reader.eof) {
    const tag = reader.readTag();
    if (!tag) break;
    if (tag.fieldNumber === 1 && tag.wireType === 2) {
      stringTable = parseStringTable(reader.readBytes());
    } else if (tag.fieldNumber === 2 && tag.wireType === 2) {
      groups.push(reader.readBytes());
    } else if (tag.fieldNumber === 17 && tag.wireType === 0) {
      granularity = reader.readVarintNumber();
    } else if (tag.fieldNumber === 19 && tag.wireType === 0) {
      latOffset = decodeZigZag(reader.readVarintBigInt());
    } else if (tag.fieldNumber === 20 && tag.wireType === 0) {
      lonOffset = decodeZigZag(reader.readVarintBigInt());
    } else {
      reader.skipField(tag.wireType);
    }
  }

  if (stringTable.length === 0 || groups.length === 0) return;

  const granBig = BigInt(granularity);

  for (const groupBuf of groups) {
    const gr = new ProtoReader(groupBuf);
    while (!gr.eof) {
      const gtag = gr.readTag();
      if (!gtag) break;

      if (gtag.fieldNumber === 1 && gtag.wireType === 2) {
        // Regular Node
        const nr = new ProtoReader(gr.readBytes());
        let id = 0n;
        let latRaw = 0n;
        let lonRaw = 0n;
        const keys: number[] = [];
        const vals: number[] = [];

        while (!nr.eof) {
          const ntag = nr.readTag();
          if (!ntag) break;
          if (ntag.fieldNumber === 1 && ntag.wireType === 0) {
            id = decodeZigZag(nr.readVarintBigInt());
          } else if (ntag.fieldNumber === 2) {
            if (ntag.wireType === 2) {
              const pr = new ProtoReader(nr.readBytes());
              while (!pr.eof) keys.push(pr.readVarintNumber());
            } else {
              keys.push(nr.readVarintNumber());
            }
          } else if (ntag.fieldNumber === 3) {
            if (ntag.wireType === 2) {
              const pr = new ProtoReader(nr.readBytes());
              while (!pr.eof) vals.push(pr.readVarintNumber());
            } else {
              vals.push(nr.readVarintNumber());
            }
          } else if (ntag.fieldNumber === 8 && ntag.wireType === 0) {
            latRaw = decodeZigZag(nr.readVarintBigInt());
          } else if (ntag.fieldNumber === 9 && ntag.wireType === 0) {
            lonRaw = decodeZigZag(nr.readVarintBigInt());
          } else {
            nr.skipField(ntag.wireType);
          }
        }

        if (keys.length > 0 && keys.length === vals.length) {
          const tags: Record<string, string> = {};
          for (let i = 0; i < keys.length; i++) {
            const k = stringTable[keys[i]];
            const v = stringTable[vals[i]];
            if (k !== undefined && v !== undefined) tags[k] = v;
          }
          const lat = Number(latOffset + granBig * latRaw) * 1e-9;
          const lng = Number(lonOffset + granBig * lonRaw) * 1e-9;
          const entry = toEntryFromNode(id, lat, lng, tags);
          if (entry) onEntry(entry);
        }
      } else if (gtag.fieldNumber === 2 && gtag.wireType === 2) {
        // DenseNodes
        const dr = new ProtoReader(gr.readBytes());
        const ids: bigint[] = [];
        const lats: bigint[] = [];
        const lons: bigint[] = [];
        const keysVals: number[] = [];

        while (!dr.eof) {
          const dtag = dr.readTag();
          if (!dtag) break;
          if (dtag.fieldNumber === 1 && dtag.wireType === 2) {
            const pr = new ProtoReader(dr.readBytes());
            let acc = 0n;
            while (!pr.eof) {
              acc += decodeZigZag(pr.readVarintBigInt());
              ids.push(acc);
            }
          } else if (dtag.fieldNumber === 8 && dtag.wireType === 2) {
            const pr = new ProtoReader(dr.readBytes());
            let acc = 0n;
            while (!pr.eof) {
              acc += decodeZigZag(pr.readVarintBigInt());
              lats.push(acc);
            }
          } else if (dtag.fieldNumber === 9 && dtag.wireType === 2) {
            const pr = new ProtoReader(dr.readBytes());
            let acc = 0n;
            while (!pr.eof) {
              acc += decodeZigZag(pr.readVarintBigInt());
              lons.push(acc);
            }
          } else if (dtag.fieldNumber === 10 && dtag.wireType === 2) {
            const pr = new ProtoReader(dr.readBytes());
            while (!pr.eof) keysVals.push(pr.readVarintNumber());
          } else {
            dr.skipField(dtag.wireType);
          }
        }

        if (keysVals.length === 0) continue;
        let kvIdx = 0;
        const count = Math.min(ids.length, lats.length, lons.length);
        for (let i = 0; i < count && kvIdx < keysVals.length; i++) {
          let tags: Record<string, string> | null = null;
          while (kvIdx < keysVals.length) {
            const kIdx = keysVals[kvIdx++];
            if (kIdx === 0) break;
            if (kvIdx >= keysVals.length) break;
            const vIdx = keysVals[kvIdx++];
            const k = stringTable[kIdx];
            const v = stringTable[vIdx];
            if (k !== undefined && v !== undefined) {
              if (!tags) tags = {};
              tags[k] = v;
            }
          }
          if (!tags) continue;
          const lat = Number(latOffset + granBig * lats[i]) * 1e-9;
          const lng = Number(lonOffset + granBig * lons[i]) * 1e-9;
          const entry = toEntryFromNode(ids[i], lat, lng, tags);
          if (entry) onEntry(entry);
        }
      } else {
        gr.skipField(gtag.wireType);
      }
    }
  }
}

export class OsmPbfIndexService {
  private manifest: OsmPbfManifest | null = null;
  private building = false;
  private progressBlobs = 0;
  private lastError: string | null = null;
  private cellCache = new Map<string, PoiItem[]>();
  private searchCache: PoiItem[] | null = null;
  private customDataDirs: string[] | null = null;
  private customIndexDir: string | null = null;

  configureForTests(opts: { dataDirs?: string[]; indexDir?: string } | null): void {
    this.customDataDirs = opts?.dataDirs ?? null;
    this.customIndexDir = opts?.indexDir ?? null;
    this.manifest = null;
    this.cellCache.clear();
    this.searchCache = null;
    this.lastError = null;
    this.building = false;
    this.progressBlobs = 0;
  }

  private getSearchDirs(): string[] {
    if (this.customDataDirs) return this.customDataDirs;
    const dirs: string[] = [];
    if (process.env.OSM_PBF_PATH) {
      dirs.push(path.dirname(path.resolve(process.env.OSM_PBF_PATH)));
    }
    if (process.env.PMTILES_DIR) {
      dirs.push(path.resolve(process.env.PMTILES_DIR));
    }
    dirs.push(path.resolve(process.cwd(), 'data'));
    dirs.push('/data');
    return Array.from(new Set(dirs));
  }

  resolveOsmPbfPath(): string | null {
    if (this.customDataDirs) {
      for (const dir of this.customDataDirs) {
        const direct = path.resolve(dir, 'indonesia.osm.pbf');
        if (isInsideDir(direct, dir) && fs.existsSync(direct) && fs.statSync(direct).isFile()) {
          return direct;
        }
        if (fs.existsSync(dir)) {
          const found = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.osm.pbf'));
          if (found) {
            const p = path.resolve(dir, found);
            if (isInsideDir(p, dir) && fs.statSync(p).isFile()) return p;
          }
        }
      }
      return null;
    }

    const explicit = (process.env.OSM_PBF_PATH || '').trim();
    if (explicit) {
      const resolved = path.resolve(explicit);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        return resolved;
      }
    }

    for (const dir of this.getSearchDirs()) {
      const indonesiaPath = path.resolve(dir, 'indonesia.osm.pbf');
      if (isInsideDir(indonesiaPath, dir) && fs.existsSync(indonesiaPath) && fs.statSync(indonesiaPath).isFile()) {
        return indonesiaPath;
      }
    }

    for (const dir of this.getSearchDirs()) {
      if (!fs.existsSync(dir)) continue;
      try {
        const found = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.osm.pbf'));
        if (found) {
          const candidate = path.resolve(dir, found);
          if (isInsideDir(candidate, dir) && fs.statSync(candidate).isFile()) return candidate;
        }
      } catch {
        // Ignore unreadable dir
      }
    }

    return null;
  }

  resolveIndexDir(): string {
    if (this.customIndexDir) return path.resolve(this.customIndexDir);
    if (process.env.OSM_INDEX_DIR?.trim()) return path.resolve(process.env.OSM_INDEX_DIR.trim());
    const pbfPath = this.resolveOsmPbfPath();
    if (pbfPath) return path.resolve(path.dirname(pbfPath), '.andalasgeo-osm-index');
    const localData = path.resolve(process.cwd(), 'data');
    if (fs.existsSync(localData)) return path.resolve(localData, '.andalasgeo-osm-index');
    return path.resolve('/data', '.andalasgeo-osm-index');
  }

  private getManifestPath(indexDir = this.resolveIndexDir()): string {
    return path.resolve(indexDir, 'manifest.json');
  }

  private loadManifest(): OsmPbfManifest | null {
    if (this.manifest) return this.manifest;
    const manifestPath = this.getManifestPath();
    if (!fs.existsSync(manifestPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as OsmPbfManifest;
      if (parsed && typeof parsed.indexedCount === 'number' && typeof parsed.sourcePath === 'string') {
        this.manifest = parsed;
        return parsed;
      }
    } catch {
      return null;
    }
    return null;
  }

  getStatus(): OsmPbfStatus {
    const pbfPath = this.resolveOsmPbfPath();
    const indexDir = this.resolveIndexDir();
    const manifest = this.loadManifest();
    let sizeBytes = 0;
    let mtimeMs = 0;

    if (pbfPath) {
      try {
        const stat = fs.statSync(pbfPath);
        sizeBytes = stat.size;
        mtimeMs = stat.mtimeMs;
      } catch {
        sizeBytes = 0;
      }
    }

    const stale = Boolean(
      pbfPath &&
        manifest &&
        (manifest.sourcePath !== pbfPath ||
          manifest.sourceSizeBytes !== sizeBytes ||
          Math.abs(manifest.sourceMtimeMs - mtimeMs) > 1000)
    );

    return {
      path: pbfPath,
      available: Boolean(pbfPath),
      sizeBytes,
      indexDir,
      indexed: Boolean(manifest && manifest.indexedCount > 0),
      indexedCount: manifest?.indexedCount ?? 0,
      gridCells: manifest?.gridCells ?? 0,
      building: this.building,
      progressBlobs: this.progressBlobs,
      builtAt: manifest?.builtAt ?? null,
      lastError: this.lastError,
      stale,
    };
  }

  async ensureAutoIndexed(): Promise<boolean> {
    const status = this.getStatus();
    if (!status.available || status.building) return false;
    if (status.indexed && !status.stale) return false;
    try {
      await this.rebuildIndex();
      return true;
    } catch {
      return false;
    }
  }

  async rebuildIndex(overridePbfPath?: string): Promise<OsmPbfManifest> {
    if (this.building) {
      throw new Error('Proses build indeks OSM PBF sedang berjalan.');
    }

    const sourcePath = overridePbfPath ? path.resolve(overridePbfPath) : this.resolveOsmPbfPath();
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      throw new Error('File indonesia.osm.pbf tidak ditemukan di folder data server.');
    }

    const indexDir = this.resolveIndexDir();
    const stagingDir = path.resolve(indexDir, '.staging');
    const stagingCellsDir = path.resolve(stagingDir, 'cells');
    const finalCellsDir = path.resolve(indexDir, 'cells');

    this.building = true;
    this.progressBlobs = 0;
    this.lastError = null;

    const fh = await fs.promises.open(sourcePath, 'r');
    const cellBuffers = new Map<string, string[]>();
    const searchBuffer: string[] = [];
    let indexedCount = 0;
    let totalCells = 0;
    let searchStream: fs.WriteStream | null = null;

    const flushCellBuffers = async () => {
      for (const [key, lines] of cellBuffers.entries()) {
        if (lines.length === 0) continue;
        const cellPath = path.resolve(stagingCellsDir, `${key}.ndjson`);
        if (!isInsideDir(cellPath, stagingCellsDir)) continue;
        await fs.promises.appendFile(cellPath, lines.join('\n') + '\n', 'utf-8');
        lines.length = 0;
      }
    };

    try {
      const stat = await fh.stat();
      fs.rmSync(stagingDir, { recursive: true, force: true });
      fs.mkdirSync(stagingCellsDir, { recursive: true });

      const stagingSearchPath = path.resolve(stagingDir, 'search-index.ndjson');
      searchStream = fs.createWriteStream(stagingSearchPath, { encoding: 'utf-8' });

      const cellKeySet = new Set<string>();
      const lenBuf = Buffer.alloc(4);
      let offset = 0;
      let pendingLines = 0;

      while (offset < stat.size) {
        const lenRead = await fh.read(lenBuf, 0, 4, offset);
        if (lenRead.bytesRead < 4) break;
        offset += 4;

        const headerLen = lenBuf.readUInt32BE(0);
        if (headerLen <= 0 || headerLen > MAX_BLOB_HEADER_BYTES) {
          throw new Error(`Header blob PBF tidak valid (len=${headerLen})`);
        }

        const headerBuf = Buffer.alloc(headerLen);
        const hdrRead = await fh.read(headerBuf, 0, headerLen, offset);
        if (hdrRead.bytesRead < headerLen) break;
        offset += headerLen;

        const header = parseBlobHeader(headerBuf);
        if (header.datasize < 0 || header.datasize > MAX_COMPRESSED_BLOB_BYTES) {
          throw new Error(`Ukuran blob PBF tidak valid (datasize=${header.datasize})`);
        }

        if (header.type !== 'OSMData') {
          offset += header.datasize;
          continue;
        }

        const blobBuf = Buffer.alloc(header.datasize);
        const blobRead = await fh.read(blobBuf, 0, header.datasize, offset);
        if (blobRead.bytesRead < header.datasize) break;
        offset += header.datasize;

        const rawBlock = parseBlobData(blobBuf);
        if (rawBlock) {
          parsePrimitiveBlock(rawBlock, (entry) => {
            const line = JSON.stringify(entry);
            const { latCell, lngCell } = cellCoord(entry.lat, entry.lng);
            const key = cellKey(latCell, lngCell);
            cellKeySet.add(key);

            let arr = cellBuffers.get(key);
            if (!arr) {
              arr = [];
              cellBuffers.set(key, arr);
            }
            arr.push(line);
            searchBuffer.push(line);
            indexedCount += 1;
            pendingLines += 1;
          });
        }

        this.progressBlobs += 1;

        if (pendingLines >= 2500) {
          await flushCellBuffers();
          searchStream.write(searchBuffer.join('\n') + '\n');
          searchBuffer.length = 0;
          pendingLines = 0;
        }

        if (this.progressBlobs % 16 === 0) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }

      if (pendingLines > 0) {
        await flushCellBuffers();
      }
      if (searchBuffer.length > 0) {
        searchStream.write(searchBuffer.join('\n') + '\n');
        searchBuffer.length = 0;
      }

      await new Promise<void>((resolve, reject) => {
        searchStream!.end(() => resolve());
        searchStream!.on('error', reject);
      });
      searchStream = null;

      totalCells = cellKeySet.size;
      const manifest: OsmPbfManifest = {
        version: 1,
        sourcePath,
        sourceSizeBytes: stat.size,
        sourceMtimeMs: stat.mtimeMs,
        indexedCount,
        gridCells: totalCells,
        builtAt: new Date().toISOString(),
      };

      fs.writeFileSync(path.resolve(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');

      // Swap staging into final atomically per artifact
      fs.mkdirSync(indexDir, { recursive: true });
      fs.rmSync(finalCellsDir, { recursive: true, force: true });
      fs.renameSync(stagingCellsDir, finalCellsDir);
      fs.renameSync(stagingSearchPath, path.resolve(indexDir, 'search-index.ndjson'));
      fs.renameSync(path.resolve(stagingDir, 'manifest.json'), path.resolve(indexDir, 'manifest.json'));
      fs.rmSync(stagingDir, { recursive: true, force: true });

      this.manifest = manifest;
      this.cellCache.clear();
      this.searchCache = null;
      return manifest;
    } catch (err) {
      if (searchStream) {
        searchStream.destroy();
      }
      fs.rmSync(stagingDir, { recursive: true, force: true });
      this.lastError = err instanceof Error ? err.message : 'Gagal membangun indeks OSM PBF.';
      throw err;
    } finally {
      this.building = false;
      await fh.close().catch(() => {});
    }
  }

  private readCell(latCell: number, lngCell: number): PoiItem[] {
    const key = cellKey(latCell, lngCell);
    const cached = this.cellCache.get(key);
    if (cached) return cached;

    const indexDir = this.resolveIndexDir();
    const cellsDir = path.resolve(indexDir, 'cells');
    const cellPath = path.resolve(cellsDir, `${key}.ndjson`);
    if (!isInsideDir(cellPath, cellsDir) || !fs.existsSync(cellPath)) {
      return [];
    }

    const items: PoiItem[] = [];
    try {
      const content = fs.readFileSync(cellPath, 'utf-8');
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        const parsed = JSON.parse(line) as IndexedEntry;
        items.push({ ...parsed, source: 'osm-pbf' });
      }
    } catch {
      return [];
    }

    if (this.cellCache.size > 160) {
      const firstKey = this.cellCache.keys().next().value;
      if (firstKey) this.cellCache.delete(firstKey);
    }
    this.cellCache.set(key, items);
    return items;
  }

  reverseGeocode(lng: number, lat: number, maxDistanceMeters = 15000): { poi: PoiItem; distanceMeters: number } | null {
    const manifest = this.loadManifest();
    if (!manifest || manifest.indexedCount === 0) return null;

    const { latCell, lngCell } = cellCoord(lat, lng);
    const radiusCells = Math.max(1, Math.min(2, Math.ceil(maxDistanceMeters / 25000)));
    let best: PoiItem | null = null;
    let bestDist = Infinity;

    for (let dLat = -radiusCells; dLat <= radiusCells; dLat++) {
      for (let dLng = -radiusCells; dLng <= radiusCells; dLng++) {
        const bucket = this.readCell(latCell + dLat, lngCell + dLng);
        for (const poi of bucket) {
          const d = haversineMeters({ lng, lat }, { lng: poi.lng, lat: poi.lat });
          if (d < bestDist) {
            bestDist = d;
            best = poi;
          }
        }
      }
    }

    if (!best || bestDist > maxDistanceMeters) return null;
    return { poi: best, distanceMeters: Math.round(bestDist) };
  }

  private async loadOrScanSearch(
    opts: {
      query?: string;
      category?: PoiCategory;
      city?: string;
      lng?: number;
      lat?: number;
      radiusMeters?: number;
      limit: number;
    }
  ): Promise<PoiItem[]> {
    const manifest = this.loadManifest();
    if (!manifest || manifest.indexedCount === 0) return [];

    const hasOrigin =
      typeof opts.lng === 'number' &&
      typeof opts.lat === 'number' &&
      Number.isFinite(opts.lng) &&
      Number.isFinite(opts.lat);

    const q = (opts.query || '').trim().toLowerCase();
    const city = (opts.city || '').trim().toLowerCase();

    // Fast path: spatial bucket search when radius + origin are given
    if (hasOrigin && typeof opts.radiusMeters === 'number' && opts.radiusMeters > 0) {
      const { latCell, lngCell } = cellCoord(opts.lat!, opts.lng!);
      const cellSpan = Math.min(8, Math.ceil(opts.radiusMeters / 25000));
      const matched: PoiItem[] = [];
      for (let dLat = -cellSpan; dLat <= cellSpan; dLat++) {
        for (let dLng = -cellSpan; dLng <= cellSpan; dLng++) {
          const bucket = this.readCell(latCell + dLat, lngCell + dLng);
          for (const poi of bucket) {
            if (opts.category && poi.category !== opts.category) continue;
            if (city && !poi.city.toLowerCase().includes(city)) continue;
            if (
              q &&
              !poi.name.toLowerCase().includes(q) &&
              !poi.address.toLowerCase().includes(q) &&
              !poi.district.toLowerCase().includes(q) &&
              !poi.city.toLowerCase().includes(q)
            ) {
              continue;
            }
            const d = Math.round(
              haversineMeters({ lng: opts.lng!, lat: opts.lat! }, { lng: poi.lng, lat: poi.lat })
            );
            if (d <= opts.radiusMeters) {
              matched.push({ ...poi, distanceMeters: d });
            }
          }
        }
      }
      matched.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
      return matched.slice(0, opts.limit);
    }

    const scoreMatch = (poi: PoiItem): number => {
      if (opts.category && poi.category !== opts.category) return 0;
      if (city && !poi.city.toLowerCase().includes(city)) return 0;
      if (!q) return 10;
      const nameL = poi.name.toLowerCase();
      const addrL = poi.address.toLowerCase();
      const distL = poi.district.toLowerCase();
      const cityL = poi.city.toLowerCase();
      const catL = poi.category.toLowerCase();
      let score = 0;
      if (nameL.startsWith(q)) score += 100;
      else if (nameL.includes(q)) score += 60;
      if (distL.includes(q)) score += 35;
      if (cityL.includes(q)) score += 30;
      if (addrL.includes(q)) score += 25;
      if (catL.includes(q)) score += 20;
      if (poi.postalCode && poi.postalCode.includes(q)) score += 15;
      return score;
    };

    const indexPath = path.resolve(this.resolveIndexDir(), 'search-index.ndjson');
    if (!fs.existsSync(indexPath)) return [];

    // Use in-memory cache only for moderate indexes
    if (manifest.indexedCount <= MAX_SEARCH_CACHE_RECORDS) {
      if (!this.searchCache) {
        const items: PoiItem[] = [];
        const content = fs.readFileSync(indexPath, 'utf-8');
        for (const line of content.split('\n')) {
          if (!line.trim()) continue;
          items.push({ ...(JSON.parse(line) as IndexedEntry), source: 'osm-pbf' });
        }
        this.searchCache = items;
      }

      const scored: Array<{ poi: PoiItem; score: number }> = [];
      for (const poi of this.searchCache) {
        const score = scoreMatch(poi);
        if (score <= 0) continue;
        if (hasOrigin) {
          const d = Math.round(
            haversineMeters({ lng: opts.lng!, lat: opts.lat! }, { lng: poi.lng, lat: poi.lat })
          );
          scored.push({ poi: { ...poi, distanceMeters: d }, score });
        } else {
          scored.push({ poi, score });
        }
      }
      scored.sort((a, b) =>
        hasOrigin
          ? b.score - a.score || (a.poi.distanceMeters ?? 0) - (b.poi.distanceMeters ?? 0)
          : b.score - a.score
      );
      return scored.slice(0, opts.limit).map((s) => s.poi);
    }

    // Streaming NDJSON scan for huge national PBF indexes
    const scored: Array<{ poi: PoiItem; score: number }> = [];
    const rl = readline.createInterface({
      input: fs.createReadStream(indexPath, { encoding: 'utf-8' }),
      crlfDelay: Infinity,
    });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let poi: PoiItem;
      try {
        poi = { ...(JSON.parse(line) as IndexedEntry), source: 'osm-pbf' };
      } catch {
        continue;
      }
      const score = scoreMatch(poi);
      if (score <= 0) continue;
      if (hasOrigin) {
        poi.distanceMeters = Math.round(
          haversineMeters({ lng: opts.lng!, lat: opts.lat! }, { lng: poi.lng, lat: poi.lat })
        );
      }
      scored.push({ poi, score });
      if (!q && scored.length >= opts.limit * 2) break;
      if (scored.length > 5000) {
        scored.sort((a, b) => b.score - a.score);
        scored.length = 500;
      }
    }
    scored.sort((a, b) =>
      hasOrigin
        ? b.score - a.score || (a.poi.distanceMeters ?? 0) - (b.poi.distanceMeters ?? 0)
        : b.score - a.score
    );
    return scored.slice(0, opts.limit).map((s) => s.poi);
  }

  async search(opts: {
    query?: string;
    category?: PoiCategory;
    city?: string;
    lng?: number;
    lat?: number;
    radiusMeters?: number;
    limit?: number;
  }): Promise<PoiItem[]> {
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 100));
    return this.loadOrScanSearch({ ...opts, limit });
  }
}

export const osmPbfIndex = new OsmPbfIndexService();
