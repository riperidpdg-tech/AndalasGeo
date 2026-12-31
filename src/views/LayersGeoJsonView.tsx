import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, HardDriveUpload, Map as MapIcon, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { GeoMap } from '../components/GeoMap';
import { api, UploadProgressInfo, UploadTaskHandle } from '../lib/api';
import { CATEGORY_LABELS, formatDistanceKm } from '../lib/format';
import { MapStyleTheme } from '../lib/pmtilesStyles';
import {
  BasemapConfig,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  PoiCategory,
  PoiItem,
  UploadedDatasetRecord,
} from '../shared/types';

interface LayersGeoJsonViewProps {
  networkEdges: GeoJsonFeatureCollection | null;
  networkNodes: GraphNode[];
  customLayers: CustomLayer[];
  basemapConfig: BasemapConfig;
  localPmtilesFile?: File | null;
  showOsmRaster: boolean;
  onOpenBasemapModal?: () => void;
  onEnableOsm?: () => void;
  rememberedPmtilesName?: string | null;
  onRestoreRememberedPmtiles?: () => void;
  mapStyleTheme?: MapStyleTheme;
  onActivateServerPmtiles?: (tileUrl: string, filename: string) => Promise<void>;
  onRefreshLayers: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

const SAMPLE_IMPORT_GEOJSON = JSON.stringify(
  {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Toko Mitra Kemang', tier: 'A' },
        geometry: { type: 'Point', coordinates: [106.814, -6.261] },
      },
      {
        type: 'Feature',
        properties: { name: 'Toko Mitra Tebet', tier: 'A' },
        geometry: { type: 'Point', coordinates: [106.851, -6.229] },
      },
      {
        type: 'Feature',
        properties: { name: 'Koridor Distribusi Selatan' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [106.814, -6.261],
            [106.851, -6.229],
          ],
        },
      },
    ],
  },
  null,
  2
);

export const LayersGeoJsonView: React.FC<LayersGeoJsonViewProps> = ({
  networkEdges,
  networkNodes,
  customLayers,
  basemapConfig,
  localPmtilesFile,
  showOsmRaster,
  onOpenBasemapModal,
  onEnableOsm,
  rememberedPmtilesName,
  onRestoreRememberedPmtiles,
  mapStyleTheme,
  onActivateServerPmtiles,
  onRefreshLayers,
  onNotify,
}) => {
  const [pois, setPois] = useState<PoiItem[]>([]);
  const [poiDriver, setPoiDriver] = useState('memory-spatial');
  const [poiQuery, setPoiQuery] = useState('');
  const [poiCategory, setPoiCategory] = useState<PoiCategory | ''>('');
  const [poiCity, setPoiCity] = useState('');
  const [radiusKm, setRadiusKm] = useState(0);
  const [focusCoord, setFocusCoord] = useState<{ lng: number; lat: number; zoom?: number } | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [layerName, setLayerName] = useState('Titik Pelanggan Baru');
  const [layerColor, setLayerColor] = useState('#0369A1');
  const [geojsonText, setGeojsonText] = useState(SAMPLE_IMPORT_GEOJSON);
  const [importing, setImporting] = useState(false);

  // Streaming upload (500 MB) state
  const [maxUploadMb, setMaxUploadMb] = useState(500);
  const [serverDatasets, setServerDatasets] = useState<UploadedDatasetRecord[]>([]);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);
  const uploadTaskRef = useRef<UploadTaskHandle | null>(null);
  const streamInputRef = useRef<HTMLInputElement>(null);

  const loadUploads = useCallback(async () => {
    try {
      const res = await api.listUploads();
      setMaxUploadMb(res.maxUploadMb);
      setServerDatasets(res.datasets);
    } catch {
      // Ignore if unavailable
    }
  }, []);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  const loadPois = useCallback(async () => {
    try {
      const res = await api.searchPois({
        q: poiQuery || undefined,
        category: poiCategory || undefined,
        city: poiCity || undefined,
        lng: radiusKm > 0 ? 106.8272 : undefined,
        lat: radiusKm > 0 ? -6.1754 : undefined,
        radius: radiusKm > 0 ? radiusKm * 1000 : undefined,
      });
      setPois(res.results);
      setPoiDriver(res.driver);
    } catch {
      setPois([]);
    }
  }, [poiQuery, poiCategory, poiCity, radiusKm]);

  useEffect(() => {
    const t = setTimeout(loadPois, 150);
    return () => clearTimeout(t);
  }, [loadPois]);

  const handleToggleLayer = async (layer: CustomLayer) => {
    try {
      await api.toggleLayer(layer.id, !layer.visible);
      await onRefreshLayers();
    } catch {
      onNotify('Gagal mengubah visibilitas layer', 'error');
    }
  };

  const handleDeleteLayer = async (layer: CustomLayer) => {
    try {
      await api.deleteLayer(layer.id);
      await onRefreshLayers();
      onNotify(`Layer "${layer.name}" dihapus`);
    } catch {
      onNotify('Gagal menghapus layer', 'error');
    }
  };

  const handleExportLayer = async (layer: CustomLayer) => {
    try {
      await api.exportLayerBlob(layer.id, layer.name);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengekspor layer', 'error');
    }
  };

  const handleStreamingFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (streamInputRef.current) streamInputRef.current.value = '';

    const maxBytes = maxUploadMb * 1024 * 1024;
    if (file.size > maxBytes) {
      onNotify(`Ukuran file ${formatBytes(file.size)} melebihi batas ${maxUploadMb} MB.`, 'error');
      return;
    }

    const lowered = file.name.toLowerCase();
    if (
      !lowered.endsWith('.geojson') &&
      !lowered.endsWith('.json') &&
      !lowered.endsWith('.pmtiles') &&
      !lowered.endsWith('.osm.pbf')
    ) {
      onNotify('Format tidak didukung. Gunakan .geojson, .json, .pmtiles, atau .osm.pbf.', 'error');
      return;
    }

    setUploadingFileName(file.name);
    setUploadProgress({ loadedBytes: 0, totalBytes: file.size, percent: 0, bytesPerSecond: 0 });

    const task = api.uploadDataset(file, {
      onProgress: (info) => setUploadProgress(info),
    });
    uploadTaskRef.current = task;

    try {
      const { dataset } = await task.promise;
      await loadUploads();
      if (dataset.importedLayerId) {
        await onRefreshLayers();
        onNotify(
          `Dataset ${dataset.filename} berhasil diunggah & diimpor (${dataset.importedFeatureCount} fitur)`
        );
      } else {
        onNotify(`Dataset ${dataset.filename} (${formatBytes(dataset.sizeBytes)}) tersimpan di server`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengunggah file', 'error');
    } finally {
      uploadTaskRef.current = null;
      setUploadingFileName(null);
      setUploadProgress(null);
    }
  };

  const handleCancelUpload = () => {
    uploadTaskRef.current?.abort();
  };

  const handleDeleteDataset = async (filename: string) => {
    try {
      await api.deleteUpload(filename);
      setConfirmDeleteFile(null);
      await loadUploads();
      onNotify(`Dataset "${filename}" dihapus dari server`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus dataset', 'error');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Redirect large GeoJSON files (> 1.5 MB) to the streaming 500 MB server uploader
    if (file.size > 1_500_000) {
      void handleStreamingFileSelected(e);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setGeojsonText(String(reader.result || ''));
      setLayerName(file.name.replace(/\.(geo)?json$/i, ''));
      setImportOpen(true);
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async () => {
    setImporting(true);
    try {
      const parsed = JSON.parse(geojsonText) as GeoJsonFeatureCollection;
      await api.importLayer({
        name: layerName,
        color: layerColor,
        data: parsed,
      });
      await onRefreshLayers();
      setImportOpen(false);
      onNotify(`Layer "${layerName}" berhasil diimpor`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Format GeoJSON tidak valid', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1600px] mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Streaming Upload, Custom Layers & POI Search */}
        <div className="lg:col-span-5 space-y-5">
          {/* Streaming 500 MB Dataset Upload */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#0F172A]">Upload Dataset Produksi</h2>
                <p className="text-xs text-[#64748B] mt-0.5 font-mono tabular-nums">
                  Maks {maxUploadMb} MB · .geojson, .pmtiles, .osm.pbf
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-md hover:bg-[#115E59] cursor-pointer whitespace-nowrap shrink-0">
                <HardDriveUpload className="w-3.5 h-3.5" />
                Pilih File
                <input
                  ref={streamInputRef}
                  type="file"
                  accept=".geojson,.json,.pmtiles,.pbf"
                  onChange={handleStreamingFileSelected}
                  disabled={Boolean(uploadingFileName)}
                  className="hidden"
                />
              </label>
            </div>

            {uploadProgress && uploadingFileName && (
              <div className="px-4 py-3 bg-[#F0FDFA] border-b border-[#CCFBF1] space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#0F172A] truncate">{uploadingFileName}</span>
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DC2626] hover:underline shrink-0"
                  >
                    <X className="w-3 h-3" />
                    Batal
                  </button>
                </div>
                <div className="w-full h-2 bg-[#CCFBF1] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0F766E] transition-all duration-150"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#475569]">
                  <span>
                    {formatBytes(uploadProgress.loadedBytes)} / {formatBytes(uploadProgress.totalBytes)}
                  </span>
                  <span>
                    {uploadProgress.percent}% · {formatBytes(uploadProgress.bytesPerSecond)}/dtk
                  </span>
                </div>
              </div>
            )}

            <div className="divide-y divide-[#F1F5F9] max-h-44 overflow-y-auto">
              {serverDatasets.length === 0 ? (
                <div className="px-4 py-3.5 text-xs text-[#64748B]">
                  Belum ada arsip dataset di folder server. Unggah file GeoJSON, PMTiles, atau OSM PBF hingga {maxUploadMb} MB.
                </div>
              ) : (
                serverDatasets.map((ds) => (
                  <div key={ds.filename} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-medium text-[#0F172A] truncate">
                        {ds.filename}
                      </div>
                      <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                        {ds.type} · {formatBytes(ds.sizeBytes)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {ds.type === 'pmtiles' && ds.tileUrl && onActivateServerPmtiles && (
                        <button
                          type="button"
                          onClick={() => void onActivateServerPmtiles(ds.tileUrl!, ds.filename)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0F766E] bg-[#F0FDFA] rounded hover:bg-[#CCFBF1]"
                          title="Aktifkan sebagai basemap"
                        >
                          <MapIcon className="w-3 h-3" />
                          Pakai
                        </button>
                      )}
                      {confirmDeleteFile === ds.filename ? (
                        <div className="inline-flex items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => void handleDeleteDataset(ds.filename)}
                            className="font-semibold text-[#DC2626] hover:underline"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFile(null)}
                            className="text-[#64748B]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFile(ds.filename)}
                          className="p-1.5 text-[#64748B] hover:text-[#DC2626] rounded hover:bg-[#FEF2F2]"
                          title="Hapus dataset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Custom GeoJSON Layers */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Custom Layer GeoJSON</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {customLayers.length} layer aktif · Driver: {poiDriver}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#F1F5F9] text-[#0F172A] rounded-md hover:bg-[#E2E8F0] cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  File
                  <input type="file" accept=".geojson,.json" onChange={handleFileUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => setImportOpen((o) => !o)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-md hover:bg-[#115E59] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Import
                </button>
              </div>
            </div>

            {importOpen && (
              <div className="p-4 bg-[#F8FAFC] border-b border-[#E2E8F0] space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">Nama Layer</label>
                    <input
                      type="text"
                      value={layerName}
                      onChange={(e) => setLayerName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">Warna</label>
                    <input
                      type="color"
                      value={layerColor}
                      onChange={(e) => setLayerColor(e.target.value)}
                      className="w-full h-[30px] p-0.5 bg-white border border-[#E2E8F0] rounded-md cursor-pointer"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Payload GeoJSON FeatureCollection</label>
                  <textarea
                    rows={6}
                    value={geojsonText}
                    onChange={(e) => setGeojsonText(e.target.value)}
                    className="w-full px-2.5 py-2 text-[11px] font-mono bg-white border border-[#E2E8F0] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setImportOpen(false)}
                    className="px-3 py-1.5 text-xs text-[#475569] hover:text-[#0F172A]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleImportSubmit}
                    disabled={importing}
                    className="px-3 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-md hover:bg-[#115E59]"
                  >
                    {importing ? 'Menyimpan...' : 'Simpan Layer'}
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-[#F1F5F9]">
              {customLayers.map((layer) => (
                <div key={layer.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: layer.color }} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F172A] truncate">{layer.name}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {layer.geometryType} · {layer.featureCount} fitur · {layer.source}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleLayer(layer)}
                      className="p-1.5 text-[#475569] hover:text-[#0F766E] rounded hover:bg-[#F1F5F9]"
                      title={layer.visible ? 'Sembunyikan' : 'Tampilkan'}
                    >
                      {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportLayer(layer)}
                      className="p-1.5 text-[#475569] hover:text-[#0F766E] rounded hover:bg-[#F1F5F9]"
                      title="Unduh GeoJSON"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLayer(layer)}
                      className="p-1.5 text-[#64748B] hover:text-[#DC2626] rounded hover:bg-[#FEF2F2]"
                      title="Hapus layer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* PostGIS POI Search */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Pencarian POI (PostGIS Ready)</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Filter kategori, kota, atau radius ST_DWithin dari pusat Monas
                </p>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={poiQuery}
                  onChange={(e) => setPoiQuery(e.target.value)}
                  placeholder="Cari nama gudang, mall, rumah sakit..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={poiCategory}
                  onChange={(e) => setPoiCategory(e.target.value as PoiCategory | '')}
                  className="px-2 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md"
                >
                  <option value="">Semua kategori</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={poiCity}
                  onChange={(e) => setPoiCity(e.target.value)}
                  className="px-2 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md"
                >
                  <option value="">Semua kota</option>
                  <option value="Jakarta Pusat">Jakarta Pusat</option>
                  <option value="Jakarta Selatan">Jakarta Selatan</option>
                  <option value="Jakarta Barat">Jakarta Barat</option>
                  <option value="Jakarta Timur">Jakarta Timur</option>
                  <option value="Jakarta Utara">Jakarta Utara</option>
                  <option value="Tangerang">Tangerang</option>
                  <option value="Bekasi">Bekasi</option>
                  <option value="Depok">Depok</option>
                  <option value="Bogor">Bogor</option>
                </select>
                <select
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  className="px-2 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md font-mono"
                >
                  <option value={0}>Radius: Bebas</option>
                  <option value={5}>≤ 5 km</option>
                  <option value={10}>≤ 10 km</option>
                  <option value={20}>≤ 20 km</option>
                  <option value={35}>≤ 35 km</option>
                </select>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9]">
              {pois.length === 0 ? (
                <div className="p-4 text-xs text-[#64748B]">Tidak ada POI yang cocok dengan filter.</div>
              ) : (
                pois.map((poi) => (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => setFocusCoord({ lng: poi.lng, lat: poi.lat, zoom: 13 })}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#F8FAFC] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0F172A] truncate">{poi.name}</div>
                      <div className="text-[11px] text-[#64748B] truncate">
                        {CATEGORY_LABELS[poi.category] || poi.category} · {poi.city}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
                      {poi.distanceMeters !== undefined
                        ? formatDistanceKm(poi.distanceMeters)
                        : poi.postalCode}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right: Map Preview */}
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden min-h-[560px]">
          <GeoMap
            networkEdges={networkEdges}
            networkNodes={networkNodes}
            customLayers={customLayers}
            pois={pois}
            showPois
            basemapConfig={basemapConfig}
            localPmtilesFile={localPmtilesFile}
            showOsmRaster={showOsmRaster}
            onOpenBasemapModal={onOpenBasemapModal}
            onEnableOsm={onEnableOsm}
            rememberedPmtilesName={rememberedPmtilesName}
            onRestoreRememberedPmtiles={onRestoreRememberedPmtiles}
            mapStyleTheme={mapStyleTheme}
            showSeedLayers={true}
            focusCoord={focusCoord}
          />
        </div>
      </div>
    </div>
  );
};
