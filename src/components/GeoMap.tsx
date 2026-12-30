import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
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
  showOsmRaster?: boolean;
  onMapClick?: (lng: number, lat: number) => void;
  focusCoord?: { lng: number; lat: number; zoom?: number } | null;
}

// Register PMTiles protocol once globally
let pmtilesProtocolRegistered = false;
function ensurePmtilesProtocol() {
  if (!pmtilesProtocolRegistered) {
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    pmtilesProtocolRegistered = true;
  }
}

// Accurate simplified Jabodetabek coastline & urban basin polygons so the map looks genuinely cartographic offline
const JAKARTA_BAY_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Teluk Jakarta' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.45, -5.85],
          [107.25, -5.85],
          [107.25, -6.09],
          [107.02, -6.085],
          [106.95, -6.10],
          [106.885, -6.095],
          [106.815, -6.105],
          [106.745, -6.092],
          [106.66, -6.065],
          [106.56, -6.02],
          [106.45, -5.98],
          [106.45, -5.85],
        ]],
      },
    },
  ],
};

const URBAN_ZONES_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'DKI Jakarta' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [106.69, -6.09],
          [106.97, -6.095],
          [106.97, -6.37],
          [106.76, -6.34],
          [106.69, -6.21],
          [106.69, -6.09],
        ]],
      },
    },
  ],
};

const CITY_LABELS_GEOJSON: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'JAKARTA PUSAT' }, geometry: { type: 'Point', coordinates: [106.835, -6.182] } },
    { type: 'Feature', properties: { name: 'JAKARTA SELATAN' }, geometry: { type: 'Point', coordinates: [106.812, -6.265] } },
    { type: 'Feature', properties: { name: 'JAKARTA BARAT' }, geometry: { type: 'Point', coordinates: [106.752, -6.165] } },
    { type: 'Feature', properties: { name: 'JAKARTA UTARA' }, geometry: { type: 'Point', coordinates: [106.882, -6.125] } },
    { type: 'Feature', properties: { name: 'JAKARTA TIMUR' }, geometry: { type: 'Point', coordinates: [106.905, -6.235] } },
    { type: 'Feature', properties: { name: 'TANGERANG' }, geometry: { type: 'Point', coordinates: [106.628, -6.178] } },
    { type: 'Feature', properties: { name: 'TANGERANG SELATAN' }, geometry: { type: 'Point', coordinates: [106.705, -6.298] } },
    { type: 'Feature', properties: { name: 'BEKASI' }, geometry: { type: 'Point', coordinates: [107.01, -6.235] } },
    { type: 'Feature', properties: { name: 'CIKARANG' }, geometry: { type: 'Point', coordinates: [107.125, -6.292] } },
    { type: 'Feature', properties: { name: 'DEPOK' }, geometry: { type: 'Point', coordinates: [106.825, -6.405] } },
    { type: 'Feature', properties: { name: 'BOGOR' }, geometry: { type: 'Point', coordinates: [106.812, -6.585] } },
    { type: 'Feature', properties: { name: 'TELUK JAKARTA' }, geometry: { type: 'Point', coordinates: [106.82, -6.02] } },
  ],
};

function buildCleanCartographicStyle(showOsmRaster: boolean): maplibregl.StyleSpecification {
  const sources: maplibregl.StyleSpecification['sources'] = {
    water: { type: 'geojson', data: JAKARTA_BAY_GEOJSON as never },
    urban: { type: 'geojson', data: URBAN_ZONES_GEOJSON as never },
    cityLabels: { type: 'geojson', data: CITY_LABELS_GEOJSON as never },
  };

  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'bg-land',
      type: 'background',
      paint: { 'background-color': '#F1F5F9' },
    },
    {
      id: 'urban-fill',
      type: 'fill',
      source: 'urban',
      paint: { 'fill-color': '#E8EEF5', 'fill-opacity': 0.7 },
    },
    {
      id: 'water-fill',
      type: 'fill',
      source: 'water',
      paint: { 'fill-color': '#DBEAFE', 'fill-opacity': 0.9 },
    },
    {
      id: 'water-outline',
      type: 'line',
      source: 'water',
      paint: { 'line-color': '#93C5FD', 'line-width': 1 },
    },
  ];

  if (showOsmRaster) {
    sources.osmRaster = {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    };
    layers.push({
      id: 'osm-raster-layer',
      type: 'raster',
      source: 'osmRaster',
      paint: {
        'raster-opacity': 0.88,
        'raster-saturation': -0.3,
        'raster-brightness-min': 0.08,
      },
    });
  }

  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources,
    layers,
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
  el.style.boxShadow = '0 2px 6px rgba(15,23,42,0.22)';
  el.style.color = '#FFFFFF';
  el.style.fontSize = '11px';
  el.style.fontWeight = '700';
  el.style.fontFamily = 'Plus Jakarta Sans, sans-serif';
  el.textContent = item.badgeText || '';
  el.title = item.label;
  return el;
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
  showOsmRaster = false,
  onMapClick,
  focusCoord,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRefs = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensurePmtilesProtocol();

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildCleanCartographicStyle(showOsmRaster),
      center: [106.845, -6.225],
      zoom: 10.6,
      minZoom: 8,
      maxZoom: 18,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      onMapClickRef.current?.(
        Number(e.lngLat.lng.toFixed(6)),
        Number(e.lngLat.lat.toFixed(6))
      );
    });

    map.on('load', () => {
      syncAllDataLayers(map);
    });

    mapRef.current = map;

    const resizeObs = new ResizeObserver(() => {
      map.resize();
    });
    resizeObs.observe(containerRef.current);

    return () => {
      resizeObs.disconnect();
      markerRefs.current.forEach((m) => m.remove());
      markerRefs.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle OSM raster overlay cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const hasSource = Boolean(map.getSource('osmRaster'));
      if (showOsmRaster && !hasSource) {
        map.addSource('osmRaster', {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors',
        });
        const firstDataLayer = map.getLayer('network-arteri') ? 'network-arteri' : undefined;
        map.addLayer(
          {
            id: 'osm-raster-layer',
            type: 'raster',
            source: 'osmRaster',
            paint: {
              'raster-opacity': 0.85,
              'raster-saturation': -0.35,
            },
          },
          firstDataLayer
        );
      } else if (!showOsmRaster && hasSource) {
        if (map.getLayer('osm-raster-layer')) map.removeLayer('osm-raster-layer');
        map.removeSource('osmRaster');
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once('load', apply);
  }, [showOsmRaster]);

  // Attach PMTiles source safely if configured
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !basemapConfig) return;
    const apply = () => {
      const existing = map.getSource('andalas-pmtiles');
      if (basemapConfig.mode === 'pmtiles' && basemapConfig.pmtilesUrl) {
        if (existing) {
          if (map.getLayer('pmtiles-roads')) map.removeLayer('pmtiles-roads');
          if (map.getLayer('pmtiles-water')) map.removeLayer('pmtiles-water');
          map.removeSource('andalas-pmtiles');
        }
        try {
          map.addSource('andalas-pmtiles', {
            type: 'vector',
            url: `pmtiles://${basemapConfig.pmtilesUrl}`,
          });
          map.addLayer({
            id: 'pmtiles-water',
            type: 'fill',
            source: 'andalas-pmtiles',
            'source-layer': 'water',
            paint: { 'fill-color': '#BFDBFE', 'fill-opacity': 0.5 },
          });
          map.addLayer({
            id: 'pmtiles-roads',
            type: 'line',
            source: 'andalas-pmtiles',
            'source-layer': 'roads',
            paint: { 'line-color': '#CBD5E1', 'line-width': 1 },
          });
        } catch {
          // Fallback cartographic basemap stays active
        }
      } else if (existing) {
        if (map.getLayer('pmtiles-roads')) map.removeLayer('pmtiles-roads');
        if (map.getLayer('pmtiles-water')) map.removeLayer('pmtiles-water');
        map.removeSource('andalas-pmtiles');
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once('load', apply);
  }, [basemapConfig]);

  const syncAllDataLayers = (map: MapLibreMap) => {
    if (!map.isStyleLoaded()) return;

    // 1. Road network edges
    const edgeData: GeoJsonFeatureCollection = networkEdges ?? { type: 'FeatureCollection', features: [] };
    if (map.getSource('network-edges')) {
      (map.getSource('network-edges') as maplibregl.GeoJSONSource).setData(edgeData as never);
    } else {
      map.addSource('network-edges', { type: 'geojson', data: edgeData as never });
      map.addLayer({
        id: 'network-arteri',
        type: 'line',
        source: 'network-edges',
        filter: ['!=', ['get', 'roadClass'], 'tol'],
        paint: {
          'line-color': '#FFFFFF',
          'line-width': 2.5,
          'line-opacity': 0.95,
        },
      });
      map.addLayer({
        id: 'network-arteri-casing',
        type: 'line',
        source: 'network-edges',
        filter: ['!=', ['get', 'roadClass'], 'tol'],
        paint: {
          'line-color': '#94A3B8',
          'line-width': 0.9,
          'line-opacity': 0.45,
        },
      });
      map.addLayer({
        id: 'network-tol',
        type: 'line',
        source: 'network-edges',
        filter: ['==', ['get', 'roadClass'], 'tol'],
        paint: {
          'line-color': '#F59E0B',
          'line-width': 2.2,
          'line-opacity': 0.72,
          'line-dasharray': [2, 1],
        },
      });
    }

    // 2. Network nodes subtle dots
    const nodesData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: (networkNodes ?? []).map((n) => ({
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
          'circle-color': '#64748B',
          'circle-opacity': 0.45,
          'circle-stroke-width': 1,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    // 3. City reference labels (rendered via DOM-free symbol-free approach fallback check)
    if (map.getSource('cityLabels') && !map.getLayer('city-labels-layer')) {
      try {
        map.addLayer({
          id: 'city-labels-layer',
          type: 'symbol',
          source: 'cityLabels',
          layout: {
            'text-field': ['get', 'name'],
            'text-size': 10,
            'text-letter-spacing': 0.12,
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#64748B',
            'text-halo-color': '#F8FAFC',
            'text-halo-width': 1.5,
          },
        });
      } catch {
        // Ignore font fetch failure in offline preview
      }
    }

    // 4. Custom GeoJSON layers
    const visibleLayers = (customLayers ?? []).filter((l) => l.visible);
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
          'fill-opacity': 0.1,
        },
      });
      map.addLayer({
        id: 'custom-polygons-outline',
        type: 'line',
        source: 'custom-layers',
        filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'LineString']]],
        paint: {
          'line-color': ['coalesce', ['get', '_layerColor'], '#0F766E'],
          'line-width': 1.6,
          'line-opacity': 0.65,
        },
      });
      map.addLayer({
        id: 'custom-points',
        type: 'circle',
        source: 'custom-layers',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 5,
          'circle-color': ['coalesce', ['get', '_layerColor'], '#0369A1'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
          'circle-opacity': 0.9,
        },
      });
    }

    // 5. POI overlay
    const poiData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: showPois
        ? (pois ?? []).map((p) => ({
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

    // 6. Active single route
    const routeData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features:
        routeCoordinates && routeCoordinates.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: routeCoordinates },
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
        paint: { 'line-color': '#FFFFFF', 'line-width': 8, 'line-opacity': 0.9 },
      });
      map.addLayer({
        id: 'active-route-line',
        type: 'line',
        source: 'active-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0F766E', 'line-width': 4.5, 'line-opacity': 0.98 },
      });
    }

    // 7. Multi-vehicle optimized fleet routes
    const fleetData: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: (fleetRoutes ?? []).map((fr) => ({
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
        paint: { 'line-color': '#FFFFFF', 'line-width': 7.5, 'line-opacity': 0.9 },
      });
      map.addLayer({
        id: 'fleet-routes-line',
        type: 'line',
        source: 'fleet-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#0369A1'],
          'line-width': 4,
          'line-opacity': 0.95,
        },
      });
    }
  };

  // Sync GeoJSON data sources whenever props update
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      syncAllDataLayers(map);
    } else {
      map.once('load', () => syncAllDataLayers(map));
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
    </div>
  );
};
