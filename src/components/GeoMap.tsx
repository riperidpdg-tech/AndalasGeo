import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FileSource, PMTiles, Protocol, TileType } from 'pmtiles';
import {
  BasemapConfig,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  PoiItem,
  VehicleRouteResult,
} from '../shared/types';

export interface MapMarkerItem {
  id: string;
  lng: number;
  lat: number;
  label: string;
  sublabel?: string;
  color: string;
  badgeText?: string;
}

interface GeoMapProps {
  networkEdges?: GeoJsonFeatureCollection | null;
  networkNodes?: GraphNode[];
  routeCoordinates?: [number, number][];
  fleetRoutes?: VehicleRouteResult[];
  customLayers?: CustomLayer[];
  pois?: PoiItem[];
  showPois?: boolean;
  markers?: MapMarkerItem[];
  basemapConfig?: BasemapConfig;
  localPmtilesFile?: File | null;
  showOsmRaster?: boolean;
  onMapClick?: (lng: number, lat: number) => void;
  focusCoord?: { lng: number; lat: number; zoom?: number } | null;
  onOpenBasemapModal?: () => void;
  onEnableOsm?: () => void;
  rememberedPmtilesName?: string | null;
  onRestoreRememberedPmtiles?: () => void;
}

// Configure MapLibre GL v6 Web Worker URL explicitly for Vite dev & prod bundles
let workerConfigured = false;
function ensureMapLibreWorker() {
  if (!workerConfigured) {
    maplibregl.setWorkerUrl(workerUrl);
    workerConfigured = true;
  }
}

// Register single global PMTiles protocol instance with metadata enabled
let pmtilesProtocol: Protocol | null = null;
function ensurePmtilesProtocol(): Protocol {
  if (!pmtilesProtocol) {
    pmtilesProtocol = new Protocol({ metadata: true });
    maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile);
  }
  return pmtilesProtocol;
}

function resolvePmtilesAbsoluteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) {
    return `${window.location.origin}${trimmed}`;
  }
  return `${window.location.origin}/${trimmed}`;
}

// Accurate simplified Jabodetabek coastline, regions, and major rivers for instant offline cartography
const JAKARTA_BAY_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Teluk Jakarta' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.30, -5.70],
          [107.45, -5.70],
          [107.45, -6.04],
          [107.18, -6.02],
          [107.04, -6.07],
          [106.96, -6.09],
          [106.89, -6.092],
          [106.83, -6.105],
          [106.78, -6.098],
          [106.72, -6.086],
          [106.64, -6.05],
          [106.54, -6.01],
          [106.42, -5.97],
          [106.30, -5.95],
          [106.30, -5.70],
        ]],
      },
    },
  ],
};

const REGION_ZONES_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'DKI Jakarta', fill: '#E8EEF4' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.688, -6.09],
          [106.972, -6.094],
          [106.972, -6.22],
          [106.935, -6.32],
          [106.895, -6.372],
          [106.81, -6.355],
          [106.755, -6.315],
          [106.715, -6.21],
          [106.688, -6.09],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Tangerang & Tangsel', fill: '#EEF2F6' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.53, -6.04],
          [106.69, -6.09],
          [106.715, -6.21],
          [106.755, -6.315],
          [106.71, -6.38],
          [106.56, -6.36],
          [106.53, -6.04],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Bekasi & Cikarang', fill: '#EEF2F6' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.972, -6.094],
          [107.22, -6.06],
          [107.24, -6.37],
          [106.94, -6.37],
          [106.935, -6.32],
          [106.972, -6.22],
          [106.972, -6.094],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Depok & Bogor', fill: '#ECFDF5' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.71, -6.38],
          [106.755, -6.315],
          [106.81, -6.355],
          [106.895, -6.372],
          [106.95, -6.37],
          [106.96, -6.68],
          [106.69, -6.68],
          [106.71, -6.38],
        ]],
      },
    },
  ],
};

const RIVERS_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Kali Ciliwung' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [106.805, -6.63],
          [106.809, -6.54],
          [106.826, -6.44],
          [106.835, -6.34],
          [106.854, -6.25],
          [106.849, -6.19],
          [106.825, -6.135],
          [106.812, -6.102],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Sungai Cisadane' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [106.735, -6.62],
          [106.685, -6.42],
          [106.655, -6.30],
          [106.63, -6.18],
          [106.615, -6.04],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Kali Bekasi' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [106.96, -6.42],
          [106.985, -6.30],
          [106.995, -6.22],
          [107.015, -6.13],
          [107.028, -6.075],
        ],
      },
    },
  ],
};

const CITY_LABELS: Array<{ name: string; lng: number; lat: number; water?: boolean }> = [
  { name: 'Jakarta Pusat', lng: 106.832, lat: -6.182 },
  { name: 'Jakarta Selatan', lng: 106.808, lat: -6.265 },
  { name: 'Jakarta Barat', lng: 106.752, lat: -6.165 },
  { name: 'Jakarta Utara', lng: 106.885, lat: -6.122 },
  { name: 'Jakarta Timur', lng: 106.906, lat: -6.235 },
  { name: 'Tangerang', lng: 106.628, lat: -6.178 },
  { name: 'Tangsel', lng: 106.705, lat: -6.298 },
  { name: 'Bekasi', lng: 107.012, lat: -6.236 },
  { name: 'Cikarang', lng: 107.125, lat: -6.292 },
  { name: 'Depok', lng: 106.828, lat: -6.405 },
  { name: 'Bogor', lng: 106.812, lat: -6.585 },
  { name: 'Teluk Jakarta', lng: 106.82, lat: -6.045, water: true },
];

function buildBaseStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      regions: { type: 'geojson', data: REGION_ZONES_GEOJSON as never },
      water: { type: 'geojson', data: JAKARTA_BAY_GEOJSON as never },
      rivers: { type: 'geojson', data: RIVERS_GEOJSON as never },
    },
    layers: [
      {
        id: 'bg-land',
        type: 'background',
        paint: { 'background-color': '#F1F5F9' },
      },
      {
        id: 'regions-fill',
        type: 'fill',
        source: 'regions',
        paint: {
          'fill-color': ['coalesce', ['get', 'fill'], '#E8EEF4'],
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'regions-outline',
        type: 'line',
        source: 'regions',
        paint: {
          'line-color': '#CBD5E1',
          'line-width': 1,
          'line-dasharray': [3, 2],
        },
      },
      {
        id: 'rivers-line',
        type: 'line',
        source: 'rivers',
        paint: {
          'line-color': '#93C5FD',
          'line-width': 1.8,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'water',
        paint: { 'fill-color': '#DBEAFE', 'fill-opacity': 0.95 },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'water',
        paint: { 'line-color': '#60A5FA', 'line-width': 1.1 },
      },
    ],
  };
}

function buildMarkerElement(item: MapMarkerItem): HTMLElement {
  const el = document.createElement('div');
  el.className = 'flex items-center justify-center cursor-pointer select-none';
  el.style.width = '28px';
  el.style.height = '28px';
  el.style.borderRadius = '9999px';
  el.style.backgroundColor = item.color;
  el.style.border = '2.5px solid #FFFFFF';
  el.style.boxShadow = '0 2px 6px rgba(15,23,42,0.25)';
  el.style.color = '#FFFFFF';
  el.style.fontSize = '11px';
  el.style.fontWeight = '700';
  el.style.fontFamily = 'Plus Jakarta Sans, sans-serif';
  el.style.zIndex = '10';
  el.textContent = item.badgeText || '';
  el.title = item.label;
  return el;
}

function buildCityLabelElement(text: string, isWater?: boolean): HTMLElement {
  const el = document.createElement('div');
  el.style.pointerEvents = 'none';
  el.style.userSelect = 'none';
  el.style.fontSize = '10px';
  el.style.fontWeight = isWater ? '500' : '600';
  el.style.letterSpacing = '0.08em';
  el.style.textTransform = 'uppercase';
  el.style.color = isWater ? '#2563EB' : '#64748B';
  el.style.opacity = isWater ? '0.65' : '0.78';
  el.style.textShadow = '0 0 3px #FFFFFF, 0 0 4px #FFFFFF';
  el.style.fontFamily = 'Plus Jakarta Sans, sans-serif';
  el.textContent = text;
  return el;
}

const PMTILES_LAYER_IDS = [
  'pmtiles-raster',
  'pmtiles-earth',
  'pmtiles-landuse',
  'pmtiles-landcover',
  'pmtiles-park',
  'pmtiles-water',
  'pmtiles-waterway',
  'pmtiles-aeroway',
  'pmtiles-buildings',
  'pmtiles-roads-casing',
  'pmtiles-roads-minor',
  'pmtiles-roads-primary',
  'pmtiles-roads-major',
  'pmtiles-boundary',
  'pmtiles-generic-0',
  'pmtiles-generic-1',
  'pmtiles-generic-2',
];

const FALLBACK_BASE_LAYER_IDS = [
  'regions-fill',
  'regions-outline',
  'rivers-line',
  'water-fill',
  'water-outline',
];

const DEMO_GRAPH_LAYER_IDS = [
  'network-arteri-casing',
  'network-arteri',
  'network-tol',
  'network-nodes-layer',
];

function setFallbackVisibility(map: MapLibreMap, visible: boolean) {
  for (const id of [...FALLBACK_BASE_LAYER_IDS, ...DEMO_GRAPH_LAYER_IDS]) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    }
  }
}

function setCityLabelsVisibility(labels: Marker[], visible: boolean) {
  for (const m of labels) {
    m.getElement().style.display = visible ? '' : 'none';
  }
}

function removePmtilesLayers(map: MapLibreMap) {
  for (const id of PMTILES_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.removeLayer(id);
    }
  }
  if (map.getSource('andalas-pmtiles')) {
    map.removeSource('andalas-pmtiles');
  }
}

export const GeoMap: React.FC<GeoMapProps> = ({
  networkEdges,
  networkNodes,
  routeCoordinates,
  fleetRoutes,
  customLayers,
  pois,
  showPois = false,
  markers = [],
  basemapConfig,
  localPmtilesFile = null,
  showOsmRaster = false,
  onMapClick,
  focusCoord,
  onOpenBasemapModal,
  onEnableOsm,
  rememberedPmtilesName = null,
  onRestoreRememberedPmtiles,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReadyRef = useRef(false);
  const markerRefs = useRef<Marker[]>([]);
  const cityLabelRefs = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const isCustomPmtilesRef = useRef(false);
  isCustomPmtilesRef.current = Boolean(localPmtilesFile) || basemapConfig?.mode === 'pmtiles';

  const [pmtilesStatus, setPmtilesStatus] = useState<{
    state: 'idle' | 'loading' | 'active' | 'error';
    message?: string;
  }>({ state: 'idle' });

  const latestPropsRef = useRef({
    networkEdges,
    networkNodes,
    routeCoordinates,
    fleetRoutes,
    customLayers,
    pois,
    showPois,
  });
  latestPropsRef.current = {
    networkEdges,
    networkNodes,
    routeCoordinates,
    fleetRoutes,
    customLayers,
    pois,
    showPois,
  };

  const syncAllDataLayers = (map: MapLibreMap) => {
    if (!styleReadyRef.current) return;
    const {
      networkEdges: edges,
      networkNodes: nodes,
      routeCoordinates: routeCoords,
      fleetRoutes: fleets,
      customLayers: layers,
      pois: poiList,
      showPois: showPoiFlag,
    } = latestPropsRef.current;

    // 1. Road network edges
    const edgeData: GeoJsonFeatureCollection = edges ?? { type: 'FeatureCollection', features: [] };
    if (map.getSource('network-edges')) {
      (map.getSource('network-edges') as maplibregl.GeoJSONSource).setData(edgeData as never);
    } else {
      map.addSource('network-edges', { type: 'geojson', data: edgeData as never });
      map.addLayer({
        id: 'network-arteri-casing',
        type: 'line',
        source: 'network-edges',
        filter: ['!=', ['get', 'roadClass'], 'tol'],
        paint: { 'line-color': '#94A3B8', 'line-width': 3.2, 'line-opacity': 0.35 },
      });
      map.addLayer({
        id: 'network-arteri',
        type: 'line',
        source: 'network-edges',
        filter: ['!=', ['get', 'roadClass'], 'tol'],
        paint: { 'line-color': '#FFFFFF', 'line-width': 1.8, 'line-opacity': 0.95 },
      });
      map.addLayer({
        id: 'network-tol',
        type: 'line',
        source: 'network-edges',
        filter: ['==', ['get', 'roadClass'], 'tol'],
        paint: {
          'line-color': '#F59E0B',
          'line-width': 2.2,
          'line-opacity': 0.85,
          'line-dasharray': [2, 1],
        },
      });
    }

    // 2. Network nodes subtle dots
    const nodesData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: (nodes ?? []).map((n) => ({
        type: 'Feature',
        properties: { name: n.name, city: n.city },
        geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
      })),
    };
    if (map.getSource('network-nodes')) {
      (map.getSource('network-nodes') as maplibregl.GeoJSONSource).setData(nodesData as never);
    } else {
      map.addSource('network-nodes', { type: 'geojson', data: nodesData as never });
      map.addLayer({
        id: 'network-nodes-layer',
        type: 'circle',
        source: 'network-nodes',
        paint: {
          'circle-radius': 3,
          'circle-color': '#475569',
          'circle-opacity': 0.55,
          'circle-stroke-width': 1,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    // Keep demo Jabodetabek road graph hidden while custom PMTiles mode is active
    const showDemo = !isCustomPmtilesRef.current;
    for (const id of DEMO_GRAPH_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', showDemo ? 'visible' : 'none');
      }
    }

    // 3. Custom GeoJSON layers
    const visibleLayers = (layers ?? []).filter((l) => l.visible);
    const mergedFeatures = visibleLayers.flatMap((layer) =>
      layer.data.features.map((f) => ({
        ...f,
        properties: { ...f.properties, _layerColor: layer.color, _layerName: layer.name },
      }))
    );
    const customGeoJson: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: mergedFeatures,
    };
    if (map.getSource('custom-layers')) {
      (map.getSource('custom-layers') as maplibregl.GeoJSONSource).setData(customGeoJson as never);
    } else {
      map.addSource('custom-layers', { type: 'geojson', data: customGeoJson as never });
      map.addLayer({
        id: 'custom-polygons-fill',
        type: 'fill',
        source: 'custom-layers',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: {
          'fill-color': ['coalesce', ['get', '_layerColor'], '#0F766E'],
          'fill-opacity': 0.08,
        },
      });
      map.addLayer({
        id: 'custom-polygons-outline',
        type: 'line',
        source: 'custom-layers',
        filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'LineString']]],
        paint: {
          'line-color': ['coalesce', ['get', '_layerColor'], '#0F766E'],
          'line-width': 1.5,
          'line-opacity': 0.6,
        },
      });
      map.addLayer({
        id: 'custom-points',
        type: 'circle',
        source: 'custom-layers',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 4.5,
          'circle-color': ['coalesce', ['get', '_layerColor'], '#0369A1'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
          'circle-opacity': 0.9,
        },
      });
    }

    // 4. POI overlay
    const poiData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: showPoiFlag
        ? (poiList ?? []).map((p) => ({
            type: 'Feature',
            properties: { id: p.id, name: p.name, category: p.category, city: p.city },
            geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
          }))
        : [],
    };
    if (map.getSource('pois-overlay')) {
      (map.getSource('pois-overlay') as maplibregl.GeoJSONSource).setData(poiData as never);
    } else {
      map.addSource('pois-overlay', { type: 'geojson', data: poiData as never });
      map.addLayer({
        id: 'pois-overlay-layer',
        type: 'circle',
        source: 'pois-overlay',
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#0F766E',
          'circle-stroke-width': 1.8,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    // 5. Active single route
    const routeData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features:
        routeCoords && routeCoords.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: routeCoords },
              },
            ]
          : [],
    };
    if (map.getSource('active-route')) {
      (map.getSource('active-route') as maplibregl.GeoJSONSource).setData(routeData as never);
    } else {
      map.addSource('active-route', { type: 'geojson', data: routeData as never });
      map.addLayer({
        id: 'active-route-casing',
        type: 'line',
        source: 'active-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': 8, 'line-opacity': 0.95 },
      });
      map.addLayer({
        id: 'active-route-line',
        type: 'line',
        source: 'active-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0F766E', 'line-width': 4.5, 'line-opacity': 1 },
      });
    }

    // 6. Multi-vehicle optimized fleet routes
    const fleetData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: (fleets ?? []).map((fr) => ({
        type: 'Feature',
        properties: { vehicleId: fr.vehicleId, color: fr.color },
        geometry: fr.geometry,
      })),
    };
    if (map.getSource('fleet-routes')) {
      (map.getSource('fleet-routes') as maplibregl.GeoJSONSource).setData(fleetData as never);
    } else {
      map.addSource('fleet-routes', { type: 'geojson', data: fleetData as never });
      map.addLayer({
        id: 'fleet-routes-casing',
        type: 'line',
        source: 'fleet-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': 7.5, 'line-opacity': 0.95 },
      });
      map.addLayer({
        id: 'fleet-routes-line',
        type: 'line',
        source: 'fleet-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#0369A1'],
          'line-width': 4,
          'line-opacity': 0.98,
        },
      });
    }
  };

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensureMapLibreWorker();
    ensurePmtilesProtocol();

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildBaseStyle(),
      center: [106.845, -6.225],
      zoom: 10.6,
      minZoom: 5,
      maxZoom: 18,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');

    // Add offline-safe city labels directly as lightweight HTML overlays
    cityLabelRefs.current = CITY_LABELS.map((item) => {
      const el = buildCityLabelElement(item.name, item.water);
      if (isCustomPmtilesRef.current) {
        el.style.display = 'none';
      }
      return new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([item.lng, item.lat])
        .addTo(map);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      onMapClickRef.current?.(
        Number(e.lngLat.lng.toFixed(6)),
        Number(e.lngLat.lat.toFixed(6))
      );
    });

    map.on('error', (e: { sourceId?: string; error?: { message?: string } }) => {
      if (e?.sourceId === 'andalas-pmtiles') {
        const msg = e.error?.message || 'Gagal merender tile PMTiles';
        setFallbackVisibility(map, !isCustomPmtilesRef.current);
        setCityLabelsVisibility(cityLabelRefs.current, !isCustomPmtilesRef.current);
        setPmtilesStatus({
          state: 'error',
          message: `Tile PMTiles gagal dimuat: ${msg}.`,
        });
      }
    });

    const onReady = () => {
      if (styleReadyRef.current) return;
      styleReadyRef.current = true;
      syncAllDataLayers(map);
    };

    map.on('load', onReady);
    map.on('style.load', onReady);

    mapRef.current = map;

    const resizeObs = new ResizeObserver(() => {
      map.resize();
    });
    resizeObs.observe(containerRef.current);

    return () => {
      styleReadyRef.current = false;
      resizeObs.disconnect();
      markerRefs.current.forEach((m) => m.remove());
      markerRefs.current = [];
      cityLabelRefs.current.forEach((m) => m.remove());
      cityLabelRefs.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle OSM raster overlay cleanly below road/route data layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      if (!styleReadyRef.current) return;
      const hasSource = Boolean(map.getSource('osmRaster'));
      if (showOsmRaster && !hasSource) {
        map.addSource('osmRaster', {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors',
        });
        const beforeId = map.getLayer('network-arteri-casing')
          ? 'network-arteri-casing'
          : undefined;
        map.addLayer(
          {
            id: 'osm-raster-layer',
            type: 'raster',
            source: 'osmRaster',
            paint: {
              'raster-opacity': 0.9,
              'raster-saturation': -0.25,
            },
          },
          beforeId
        );
      } else if (!showOsmRaster && hasSource) {
        if (map.getLayer('osm-raster-layer')) map.removeLayer('osm-raster-layer');
        map.removeSource('osmRaster');
      }
    };

    if (styleReadyRef.current) apply();
    else map.once('style.load', apply);
  }, [showOsmRaster]);

  // Probe & mount PMTiles vector or raster archive (supports both URL & browser-local FileSource!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;

    const applyPmtiles = async () => {
      if (!styleReadyRef.current) return;
      removePmtilesLayers(map);

      const useLocalFile = Boolean(localPmtilesFile);
      const wantsPmtiles =
        useLocalFile ||
        basemapConfig?.mode === 'pmtiles';

      // Always hide built-in Jabodetabek vectors, labels, and demo road graph when custom PMTiles mode is selected
      setFallbackVisibility(map, !wantsPmtiles);
      setCityLabelsVisibility(cityLabelRefs.current, !wantsPmtiles);

      if (!wantsPmtiles) {
        setPmtilesStatus({ state: 'idle' });
        return;
      }

      if (!useLocalFile && !basemapConfig?.pmtilesUrl?.trim()) {
        setPmtilesStatus({
          state: 'error',
          message: 'URL PMTiles belum diisi. Masukkan URL atau pilih file .pmtiles lokal.',
        });
        return;
      }

      setPmtilesStatus({
        state: 'loading',
        message: useLocalFile
          ? `Membaca ${localPmtilesFile!.name}...`
          : 'Memeriksa arsip indonesia.pmtiles...',
      });

      const protocol = ensurePmtilesProtocol();
      const sourceUrl = useLocalFile
        ? localPmtilesFile!.name
        : resolvePmtilesAbsoluteUrl(basemapConfig!.pmtilesUrl);

      try {
        const archive = useLocalFile
          ? new PMTiles(new FileSource(localPmtilesFile!))
          : new PMTiles(sourceUrl);

        // Probe header first so invalid/missing files never stall MapLibre!
        const header = await archive.getHeader();
        const metadata = (await archive.getMetadata().catch(() => ({}))) as {
          vector_layers?: Array<{ id: string }>;
          name?: string;
        };

        if (cancelled || !styleReadyRef.current) return;

        // Register archive in protocol using exact key returned by archive.source.getKey()
        const archiveKey = archive.source.getKey();
        protocol.add(archive);

        const beforeId = map.getLayer('network-arteri-casing')
          ? 'network-arteri-casing'
          : undefined;

        const isVector =
          header.tileType === TileType.Mvt ||
          header.tileType === TileType.Mlt ||
          header.tileType === TileType.Unknown;

        const hasValidBounds =
          Number.isFinite(header.minLon) &&
          Number.isFinite(header.maxLon) &&
          Number.isFinite(header.minLat) &&
          Number.isFinite(header.maxLat) &&
          header.maxLon > header.minLon &&
          header.maxLat > header.minLat;

        const safeBounds: [number, number, number, number] | undefined = hasValidBounds
          ? [
              Math.max(-180, header.minLon),
              Math.max(-85, header.minLat),
              Math.min(180, header.maxLon),
              Math.min(85, header.maxLat),
            ]
          : undefined;

        if (!isVector) {
          // Raster PMTiles (PNG / JPEG / WebP / AVIF)
          map.addSource('andalas-pmtiles', {
            type: 'raster',
            url: `pmtiles://${archiveKey}`,
            tileSize: 256,
            minzoom: header.minZoom,
            maxzoom: header.maxZoom,
            ...(safeBounds ? { bounds: safeBounds } : {}),
          });
          map.addLayer(
            {
              id: 'pmtiles-raster',
              type: 'raster',
              source: 'andalas-pmtiles',
              paint: { 'raster-opacity': 1 },
            },
            beforeId
          );
          if (map.getZoom() < header.minZoom) {
            map.setZoom(header.minZoom);
          }
          setFallbackVisibility(map, false);
          setPmtilesStatus({
            state: 'active',
            message: `PMTiles Raster aktif (${useLocalFile ? localPmtilesFile!.name : 'URL'} · z${header.minZoom}–z${header.maxZoom})`,
          });
          return;
        }

        // Vector PMTiles (MVT / MLT)
        map.addSource('andalas-pmtiles', {
          type: 'vector',
          url: `pmtiles://${archiveKey}`,
          minzoom: header.minZoom,
          maxzoom: header.maxZoom,
          ...(safeBounds ? { bounds: safeBounds } : {}),
        });

        const vectorLayerIds = (metadata.vector_layers || []).map((vl) => vl.id);
        const layerNames = new Set(vectorLayerIds);
        let addedCount = 0;

        // Hide opaque offline regional polygons so real PMTiles vector geometry shines through
        setFallbackVisibility(map, false);

        if (layerNames.has('earth')) {
          map.addLayer(
            {
              id: 'pmtiles-earth',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': 'earth',
              paint: { 'fill-color': '#F8FAFC' },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('landcover')) {
          map.addLayer(
            {
              id: 'pmtiles-landcover',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': 'landcover',
              paint: {
                'fill-color': [
                  'match',
                  ['get', 'class'],
                  'wood', '#DCFCE7',
                  'grass', '#E6F4EA',
                  'wetland', '#DBEAFE',
                  'sand', '#FEF3C7',
                  '#EBF0F5',
                ],
                'fill-opacity': 0.7,
              },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('landuse')) {
          map.addLayer(
            {
              id: 'pmtiles-landuse',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': 'landuse',
              paint: {
                'fill-color': [
                  'match',
                  ['get', 'class'],
                  'residential', '#E8EDF2',
                  'commercial', '#ECEFF4',
                  'industrial', '#E2E8F0',
                  'cemetery', '#E2EFE6',
                  'hospital', '#FDECEC',
                  '#E8EEF4',
                ],
                'fill-opacity': 0.65,
              },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('park') || layerNames.has('natural')) {
          map.addLayer(
            {
              id: 'pmtiles-park',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': layerNames.has('park') ? 'park' : 'natural',
              paint: { 'fill-color': '#D1FAE5', 'fill-opacity': 0.75 },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('water')) {
          map.addLayer(
            {
              id: 'pmtiles-water',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': 'water',
              paint: { 'fill-color': '#BFDBFE', 'fill-opacity': 1 },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('waterway')) {
          map.addLayer(
            {
              id: 'pmtiles-waterway',
              type: 'line',
              source: 'andalas-pmtiles',
              'source-layer': 'waterway',
              paint: { 'line-color': '#93C5FD', 'line-width': 1.3 },
            },
            beforeId
          );
          addedCount += 1;
        }

        if (layerNames.has('aeroway')) {
          map.addLayer(
            {
              id: 'pmtiles-aeroway',
              type: 'line',
              source: 'andalas-pmtiles',
              'source-layer': 'aeroway',
              paint: { 'line-color': '#CBD5E1', 'line-width': 2.2 },
            },
            beforeId
          );
          addedCount += 1;
        }

        const buildingLayer = layerNames.has('buildings')
          ? 'buildings'
          : layerNames.has('building')
            ? 'building'
            : null;
        if (buildingLayer) {
          map.addLayer(
            {
              id: 'pmtiles-buildings',
              type: 'fill',
              source: 'andalas-pmtiles',
              'source-layer': buildingLayer,
              minzoom: 12,
              paint: { 'fill-color': '#CBD5E1', 'fill-opacity': 0.65 },
            },
            beforeId
          );
          addedCount += 1;
        }

        const roadLayer = layerNames.has('roads')
          ? 'roads'
          : layerNames.has('transportation')
            ? 'transportation'
            : null;
        if (roadLayer) {
          const isOmt = roadLayer === 'transportation';
          map.addLayer(
            {
              id: 'pmtiles-roads-casing',
              type: 'line',
              source: 'andalas-pmtiles',
              'source-layer': roadLayer,
              paint: {
                'line-color': '#94A3B8',
                'line-width': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  6, 0.5,
                  10, 1.4,
                  14, 3.6,
                ],
                'line-opacity': 0.48,
              },
            },
            beforeId
          );
          map.addLayer(
            {
              id: 'pmtiles-roads-minor',
              type: 'line',
              source: 'andalas-pmtiles',
              'source-layer': roadLayer,
              paint: {
                'line-color': '#FFFFFF',
                'line-width': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  8, 0.6,
                  12, 1.2,
                  14, 2.4,
                ],
                'line-opacity': 0.95,
              },
            },
            beforeId
          );
          if (isOmt) {
            map.addLayer(
              {
                id: 'pmtiles-roads-primary',
                type: 'line',
                source: 'andalas-pmtiles',
                'source-layer': roadLayer,
                filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'trunk']]],
                paint: {
                  'line-color': '#CBD5E1',
                  'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    6, 0.8,
                    11, 1.6,
                    14, 3.0,
                  ],
                  'line-opacity': 0.9,
                },
              },
              beforeId
            );
            map.addLayer(
              {
                id: 'pmtiles-roads-major',
                type: 'line',
                source: 'andalas-pmtiles',
                'source-layer': roadLayer,
                filter: ['==', ['get', 'class'], 'motorway'],
                paint: {
                  'line-color': '#F59E0B',
                  'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    5, 0.9,
                    10, 2.0,
                    14, 3.4,
                  ],
                  'line-opacity': 0.85,
                },
              },
              beforeId
            );
          } else {
            map.addLayer(
              {
                id: 'pmtiles-roads-major',
                type: 'line',
                source: 'andalas-pmtiles',
                'source-layer': roadLayer,
                minzoom: 6,
                paint: { 'line-color': '#64748B', 'line-width': 0.9, 'line-opacity': 0.7 },
              },
              beforeId
            );
          }
          addedCount += 1;
        }

        const boundaryLayer = layerNames.has('boundaries')
          ? 'boundaries'
          : layerNames.has('boundary')
            ? 'boundary'
            : null;
        if (boundaryLayer) {
          map.addLayer(
            {
              id: 'pmtiles-boundary',
              type: 'line',
              source: 'andalas-pmtiles',
              'source-layer': boundaryLayer,
              paint: {
                'line-color': '#94A3B8',
                'line-width': 0.9,
                'line-dasharray': [2, 2],
                'line-opacity': 0.7,
              },
            },
            beforeId
          );
          addedCount += 1;
        }

        // Generic fallback for custom vector schemas so something visible always renders
        if (addedCount === 0 && vectorLayerIds.length > 0) {
          vectorLayerIds.slice(0, 3).forEach((vlName, idx) => {
            map.addLayer(
              {
                id: `pmtiles-generic-${idx}`,
                type: 'line',
                source: 'andalas-pmtiles',
                'source-layer': vlName,
                paint: {
                  'line-color': idx === 0 ? '#64748B' : '#94A3B8',
                  'line-width': idx === 0 ? 1.2 : 0.8,
                  'line-opacity': 0.75,
                },
              },
              beforeId
            );
          });
        }

        // If archive bounds do not overlap Jabodetabek, smoothly pan to the archive center
        const overlapsJabodetabek =
          header.minLon <= 107.25 &&
          header.maxLon >= 106.45 &&
          header.minLat <= -5.95 &&
          header.maxLat >= -6.75;
        if (!overlapsJabodetabek && header.maxLon > header.minLon && header.maxLat > header.minLat) {
          map.fitBounds(
            [
              [header.minLon, header.minLat],
              [header.maxLon, header.maxLat],
            ],
            { padding: 32, duration: 500 }
          );
        }

        const layerSummary =
          vectorLayerIds.length > 0
            ? ` · ${vectorLayerIds.length} layer (${vectorLayerIds.slice(0, 4).join(', ')})`
            : '';

        setPmtilesStatus({
          state: 'active',
          message: `PMTiles aktif (${useLocalFile ? localPmtilesFile!.name : 'URL'} · z${header.minZoom}–z${header.maxZoom}${layerSummary})`,
        });
      } catch (err) {
        if (cancelled) return;
        // Keep built-in Jabodetabek vectors hidden while user is in custom PMTiles mode
        setFallbackVisibility(map, false);
        setCityLabelsVisibility(cityLabelRefs.current, false);
        const rawReason = err instanceof Error ? err.message : 'Arsip tidak dapat dibaca';
        const isWrongMagic = /wrong magic number/i.test(rawReason);
        const hint = isWrongMagic
          ? 'Server/file mengembalikan HTML atau bukan arsip biner PMTiles yang valid. Pastikan image Docker sudah di-rebuild.'
          : rawReason;
        setPmtilesStatus({
          state: 'error',
          message: useLocalFile
            ? `File PMTiles lokal tidak valid: ${hint}`
            : `PMTiles "${basemapConfig?.pmtilesUrl}" belum tersedia di server. ${hint}`,
        });
      }
    };

    if (styleReadyRef.current) {
      void applyPmtiles();
    } else {
      map.once('style.load', () => {
        void applyPmtiles();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [basemapConfig?.mode, basemapConfig?.pmtilesUrl, localPmtilesFile]);

  // Sync GeoJSON data sources whenever props update
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (styleReadyRef.current) {
      syncAllDataLayers(map);
    } else {
      map.once('style.load', () => syncAllDataLayers(map));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [networkEdges, networkNodes, routeCoordinates, fleetRoutes, customLayers, pois, showPois]);

  // Sync HTML markers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRefs.current.forEach((m) => m.remove());
    markerRefs.current = markers.map((item) => {
      const el = buildMarkerElement(item);
      const popup = new maplibregl.Popup({ offset: 18, closeButton: false }).setText(
        item.sublabel ? `${item.label} — ${item.sublabel}` : item.label
      );
      return new maplibregl.Marker({ element: el })
        .setLngLat([item.lng, item.lat])
        .setPopup(popup)
        .addTo(map);
    });
  }, [markers]);

  // Fly to focused coordinate
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCoord) return;
    map.flyTo({
      center: [focusCoord.lng, focusCoord.lat],
      zoom: focusCoord.zoom ?? 12.2,
      duration: 600,
    });
  }, [focusCoord]);

  return (
    <div className="relative w-full h-full min-h-[420px] bg-[#F1F5F9]">
      <div ref={containerRef} className="w-full h-full" />

      {pmtilesStatus.state === 'error' && (
        <div className="absolute top-3 left-3 max-w-md bg-white/95 border border-[#F59E0B]/50 rounded-lg shadow-sm px-3 py-2 text-xs text-[#0F172A] flex flex-col gap-2">
          <div className="leading-snug text-[#334155]">{pmtilesStatus.message}</div>
          <div className="flex flex-wrap items-center gap-2">
            {rememberedPmtilesName && onRestoreRememberedPmtiles && (
              <button
                type="button"
                onClick={onRestoreRememberedPmtiles}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#0369A1] text-white rounded hover:bg-[#075985] whitespace-nowrap"
              >
                Pulihkan {rememberedPmtilesName}
              </button>
            )}
            {onEnableOsm && !showOsmRaster && (
              <button
                type="button"
                onClick={onEnableOsm}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#0F766E] text-white rounded hover:bg-[#115E59] whitespace-nowrap"
              >
                Aktifkan OpenStreetMap
              </button>
            )}
            {onOpenBasemapModal && (
              <button
                type="button"
                onClick={onOpenBasemapModal}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#F1F5F9] text-[#0F172A] rounded hover:bg-[#E2E8F0] whitespace-nowrap"
              >
                Atur Sumber Peta
              </button>
            )}
          </div>
        </div>
      )}

      {pmtilesStatus.state === 'idle' && rememberedPmtilesName && onRestoreRememberedPmtiles && (
        <div className="absolute top-3 left-3 max-w-md bg-white/95 border border-[#CBD5E1] rounded-lg shadow-sm px-3 py-2 text-xs text-[#0F172A] flex items-center gap-2.5">
          <span className="text-[#334155] truncate">
            File lokal terakhir: <span className="font-mono font-medium">{rememberedPmtilesName}</span>
          </span>
          <button
            type="button"
            onClick={onRestoreRememberedPmtiles}
            className="px-2.5 py-1 text-[11px] font-medium bg-[#0F766E] text-white rounded hover:bg-[#115E59] whitespace-nowrap shrink-0"
          >
            Aktifkan lagi
          </button>
        </div>
      )}

      {pmtilesStatus.state === 'active' && (
        <div className="absolute top-3 left-3 bg-white/95 border border-[#E2E8F0] rounded-lg shadow-xs px-2.5 py-1.5 text-[11px] font-mono text-[#0F766E]">
          {pmtilesStatus.message}
        </div>
      )}
    </div>
  );
};
