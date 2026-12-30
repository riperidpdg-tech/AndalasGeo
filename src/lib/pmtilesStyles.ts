import type * as maplibregl from 'maplibre-gl';

export type MapStyleTheme = 'osm-bright' | 'andalas-light';

export const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

interface ThemePalette {
  background: string;
  earth: string;
  wood: string;
  grass: string;
  wetland: string;
  sand: string;
  farmland: string;
  residential: string;
  commercial: string;
  industrial: string;
  retail: string;
  hospitalLand: string;
  schoolLand: string;
  cemetery: string;
  park: string;
  water: string;
  waterway: string;
  waterLabel: string;
  aerowayFill: string;
  aerowayLine: string;
  buildingFill: string;
  buildingLine: string;
  ferry: string;
  rail: string;
  roadCasingMinor: string;
  roadMinor: string;
  roadCasingSecondary: string;
  roadSecondary: string;
  roadCasingPrimary: string;
  roadPrimary: string;
  roadCasingTrunk: string;
  roadTrunk: string;
  roadCasingMotorway: string;
  roadMotorway: string;
  boundaryCountry: string;
  boundaryProvince: string;
  boundaryLocal: string;
  labelProvince: string;
  labelCity: string;
  labelTown: string;
  labelSuburb: string;
  labelRoad: string;
  labelHalo: string;
}

export const THEME_PALETTES: Record<MapStyleTheme, ThemePalette> = {
  'osm-bright': {
    background: '#f8f4f0',
    earth: '#f8f4f0',
    wood: '#c8e0b0',
    grass: '#d8e8c8',
    wetland: '#d2e4d8',
    sand: '#f4e8c4',
    farmland: '#e8ecd4',
    residential: '#edeae6',
    commercial: '#f2e5e5',
    industrial: '#e8e5ed',
    retail: '#f4e1e1',
    hospitalLand: '#fbdada',
    schoolLand: '#f5f0d8',
    cemetery: '#d8e4ce',
    park: '#d8e8c8',
    water: '#a0c8f0',
    waterway: '#a0c8f0',
    waterLabel: '#4a7eb0',
    aerowayFill: '#e5e0db',
    aerowayLine: '#c8c4be',
    buildingFill: '#dfdbd6',
    buildingLine: '#cfcac4',
    ferry: '#78a8d8',
    rail: '#b5afa6',
    roadCasingMinor: '#d6d2cb',
    roadMinor: '#ffffff',
    roadCasingSecondary: '#c8c4bc',
    roadSecondary: '#f7fabf',
    roadCasingPrimary: '#c7a872',
    roadPrimary: '#fcd6a4',
    roadCasingTrunk: '#d48a4e',
    roadTrunk: '#f9b29c',
    roadCasingMotorway: '#c96b6b',
    roadMotorway: '#e892a2',
    boundaryCountry: '#8d7ca8',
    boundaryProvince: '#a89bb8',
    boundaryLocal: '#c2b9cf',
    labelProvince: '#5b536b',
    labelCity: '#1f2937',
    labelTown: '#334155',
    labelSuburb: '#64748b',
    labelRoad: '#334155',
    labelHalo: '#ffffff',
  },
  'andalas-light': {
    background: '#f1f5f9',
    earth: '#f1f5f9',
    wood: '#d1fae5',
    grass: '#e6f4ea',
    wetland: '#dbeafe',
    sand: '#fef3c7',
    farmland: '#eef4e8',
    residential: '#e8edf2',
    commercial: '#eceff4',
    industrial: '#e2e8f0',
    retail: '#f1e9ec',
    hospitalLand: '#fee2e2',
    schoolLand: '#f4f1df',
    cemetery: '#dcece2',
    park: '#d1fae5',
    water: '#bfdbfe',
    waterway: '#93c5fd',
    waterLabel: '#2563eb',
    aerowayFill: '#e2e8f0',
    aerowayLine: '#cbd5e1',
    buildingFill: '#cbd5e1',
    buildingLine: '#b8c4d4',
    ferry: '#60a5fa',
    rail: '#94a3b8',
    roadCasingMinor: '#cbd5e1',
    roadMinor: '#ffffff',
    roadCasingSecondary: '#b8c4d4',
    roadSecondary: '#f8fafc',
    roadCasingPrimary: '#94a3b8',
    roadPrimary: '#e2e8f0',
    roadCasingTrunk: '#d97706',
    roadTrunk: '#fcd34d',
    roadCasingMotorway: '#b45309',
    roadMotorway: '#f59e0b',
    boundaryCountry: '#64748b',
    boundaryProvince: '#94a3b8',
    boundaryLocal: '#cbd5e1',
    labelProvince: '#475569',
    labelCity: '#0f172a',
    labelTown: '#334155',
    labelSuburb: '#64748b',
    labelRoad: '#334155',
    labelHalo: '#ffffff',
  },
};

export interface BuiltPmtilesStyle {
  layers: maplibregl.LayerSpecification[];
  layerIds: string[];
  addedBaseCount: number;
}

export function buildPmtilesLayers(
  sourceId: string,
  vectorLayerIds: string[],
  theme: MapStyleTheme
): BuiltPmtilesStyle {
  const p = THEME_PALETTES[theme];
  const names = new Set(vectorLayerIds);
  const layers: maplibregl.LayerSpecification[] = [];
  let addedBaseCount = 0;

  const push = (layer: maplibregl.LayerSpecification) => {
    layers.push(layer);
  };

  // 1. Earth / Land base
  if (names.has('earth')) {
    push({
      id: 'pmtiles-earth',
      type: 'fill',
      source: sourceId,
      'source-layer': 'earth',
      paint: { 'fill-color': p.earth },
    });
    addedBaseCount += 1;
  }

  // 2. Landcover
  if (names.has('landcover')) {
    push({
      id: 'pmtiles-landcover',
      type: 'fill',
      source: sourceId,
      'source-layer': 'landcover',
      paint: {
        'fill-color': [
          'match',
          ['get', 'class'],
          'wood', p.wood,
          'grass', p.grass,
          'wetland', p.wetland,
          'sand', p.sand,
          'farmland', p.farmland,
          p.earth,
        ],
        'fill-opacity': 0.85,
      },
    });
    addedBaseCount += 1;
  }

  // 3. Landuse
  if (names.has('landuse')) {
    push({
      id: 'pmtiles-landuse',
      type: 'fill',
      source: sourceId,
      'source-layer': 'landuse',
      paint: {
        'fill-color': [
          'match',
          ['get', 'class'],
          'residential', p.residential,
          'commercial', p.commercial,
          'industrial', p.industrial,
          'retail', p.retail,
          'hospital', p.hospitalLand,
          ['school', 'university', 'college'], p.schoolLand,
          'cemetery', p.cemetery,
          ['pitch', 'stadium', 'recreation_ground'], p.park,
          p.residential,
        ],
        'fill-opacity': 0.78,
      },
    });
    addedBaseCount += 1;
  }

  // 4. Parks & Natural areas
  if (names.has('park') || names.has('natural')) {
    push({
      id: 'pmtiles-park',
      type: 'fill',
      source: sourceId,
      'source-layer': names.has('park') ? 'park' : 'natural',
      paint: { 'fill-color': p.park, 'fill-opacity': 0.85 },
    });
    addedBaseCount += 1;
  }

  // 5. Water & Waterways
  if (names.has('water')) {
    push({
      id: 'pmtiles-water',
      type: 'fill',
      source: sourceId,
      'source-layer': 'water',
      paint: { 'fill-color': p.water, 'fill-opacity': 1 },
    });
    addedBaseCount += 1;
  }

  if (names.has('waterway')) {
    push({
      id: 'pmtiles-waterway',
      type: 'line',
      source: sourceId,
      'source-layer': 'waterway',
      paint: {
        'line-color': p.waterway,
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6, 0.5,
          10, 1.4,
          14, 2.8,
        ],
      },
    });
    addedBaseCount += 1;
  }

  // 6. Aeroway (airports)
  if (names.has('aeroway')) {
    push({
      id: 'pmtiles-aeroway-fill',
      type: 'fill',
      source: sourceId,
      'source-layer': 'aeroway',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': p.aerowayFill },
    });
    push({
      id: 'pmtiles-aeroway-line',
      type: 'line',
      source: sourceId,
      'source-layer': 'aeroway',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': p.aerowayLine, 'line-width': 3 },
    });
    addedBaseCount += 1;
  }

  // 7. Buildings
  const buildingLayer = names.has('buildings')
    ? 'buildings'
    : names.has('building')
      ? 'building'
      : null;
  if (buildingLayer) {
    push({
      id: 'pmtiles-buildings',
      type: 'fill',
      source: sourceId,
      'source-layer': buildingLayer,
      minzoom: 12,
      paint: {
        'fill-color': p.buildingFill,
        'fill-outline-color': p.buildingLine,
        'fill-opacity': 0.85,
      },
    });
    addedBaseCount += 1;
  }

  // 8. Transportation (OpenMapTiles OSM Bright hierarchy — ferry & rail separated cleanly!)
  const roadLayer = names.has('roads')
    ? 'roads'
    : names.has('transportation')
      ? 'transportation'
      : null;

  if (roadLayer) {
    const isOmt = roadLayer === 'transportation';
    if (isOmt) {
      // Ferry lines (subtle dashed blue — no white lines shooting across the Java Sea!)
      push({
        id: 'pmtiles-ferry',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['==', ['get', 'class'], 'ferry'],
        paint: {
          'line-color': p.ferry,
          'line-width': 1,
          'line-dasharray': [3, 3],
          'line-opacity': 0.75,
        },
      });

      // Rail & transit
      push({
        id: 'pmtiles-rail',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
        minzoom: 9,
        paint: {
          'line-color': p.rail,
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.7, 14, 1.8],
          'line-dasharray': [2, 2],
        },
      });

      // Minor & residential casing + fill
      push({
        id: 'pmtiles-roads-minor-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track', 'street', 'street_limited', 'living_street']]],
        minzoom: 11,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadCasingMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 13, 2.2, 16, 6.5],
        },
      });
      push({
        id: 'pmtiles-roads-minor',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track', 'street', 'street_limited', 'living_street']]],
        minzoom: 11,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 13, 1.4, 16, 4.8],
        },
      });

      // Secondary / tertiary casing + fill
      push({
        id: 'pmtiles-roads-secondary-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
        minzoom: 8,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadCasingSecondary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.9, 12, 3.2, 15, 7.5],
        },
      });
      push({
        id: 'pmtiles-roads-secondary',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
        minzoom: 8,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadSecondary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 12, 2.1, 15, 5.5],
        },
      });

      // Primary casing + fill
      push({
        id: 'pmtiles-roads-primary-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'primary_link']]],
        minzoom: 6,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadCasingPrimary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.1, 10, 2.8, 14, 7.2],
        },
      });
      push({
        id: 'pmtiles-roads-primary',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'primary_link']]],
        minzoom: 6,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadPrimary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 10, 1.8, 14, 5.2],
        },
      });

      // Trunk casing + fill
      push({
        id: 'pmtiles-roads-trunk-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'trunk_link']]],
        minzoom: 5,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadCasingTrunk,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 10, 3.2, 14, 8.0],
        },
      });
      push({
        id: 'pmtiles-roads-trunk',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['trunk', 'trunk_link']]],
        minzoom: 5,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadTrunk,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 10, 2.1, 14, 5.8],
        },
      });

      // Motorway (Jalan Tol) casing + fill
      push({
        id: 'pmtiles-roads-motorway-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'motorway_link']]],
        minzoom: 4,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadCasingMotorway,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.4, 8, 2.8, 12, 5.6, 15, 10],
        },
      });
      push({
        id: 'pmtiles-roads-motorway',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'motorway_link']]],
        minzoom: 4,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': p.roadMotorway,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 1.9, 12, 4.0, 15, 7.6],
        },
      });
    } else {
      // Protomaps schema fallback
      push({
        id: 'pmtiles-roads-casing',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        paint: { 'line-color': p.roadCasingSecondary, 'line-width': 2.0, 'line-opacity': 0.75 },
      });
      push({
        id: 'pmtiles-roads-minor',
        type: 'line',
        source: sourceId,
        'source-layer': roadLayer,
        paint: { 'line-color': p.roadMinor, 'line-width': 1.2 },
      });
    }
    addedBaseCount += 1;
  }

  // 9. Administrative boundaries (negara, provinsi, kabupaten/kota)
  const boundaryLayer = names.has('boundaries')
    ? 'boundaries'
    : names.has('boundary')
      ? 'boundary'
      : null;
  if (boundaryLayer) {
    push({
      id: 'pmtiles-boundary-local',
      type: 'line',
      source: sourceId,
      'source-layer': boundaryLayer,
      filter: ['>=', ['to-number', ['coalesce', ['get', 'admin_level'], 6]], 5],
      minzoom: 8,
      paint: {
        'line-color': p.boundaryLocal,
        'line-width': 0.9,
        'line-dasharray': [2, 2],
      },
    });
    push({
      id: 'pmtiles-boundary-province',
      type: 'line',
      source: sourceId,
      'source-layer': boundaryLayer,
      filter: ['==', ['to-number', ['get', 'admin_level']], 4],
      paint: {
        'line-color': p.boundaryProvince,
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.0, 10, 1.8],
        'line-dasharray': [4, 2],
      },
    });
    push({
      id: 'pmtiles-boundary-country',
      type: 'line',
      source: sourceId,
      'source-layer': boundaryLayer,
      filter: ['<=', ['to-number', ['coalesce', ['get', 'admin_level'], 2]], 2],
      paint: {
        'line-color': p.boundaryCountry,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 8, 2.2],
      },
    });
    addedBaseCount += 1;
  }

  // 10. Water names (laut, selat, teluk, sungai)
  if (names.has('water_name')) {
    push({
      id: 'pmtiles-water-name',
      type: 'symbol',
      source: sourceId,
      'source-layer': 'water_name',
      minzoom: 5,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10, 12, 13],
        'text-letter-spacing': 0.12,
      },
      paint: {
        'text-color': p.waterLabel,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.2,
      },
    });
  }

  // 11. Road Names (nama jalan)
  if (names.has('transportation_name')) {
    push({
      id: 'pmtiles-road-name-major',
      type: 'symbol',
      source: sourceId,
      'source-layer': 'transportation_name',
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      minzoom: 10,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 260,
        'text-field': ['coalesce', ['get', 'name'], ['get', 'ref']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 10, 9.5, 14, 12],
        'text-max-angle': 30,
      },
      paint: {
        'text-color': p.labelRoad,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.6,
      },
    });
    push({
      id: 'pmtiles-road-name-minor',
      type: 'symbol',
      source: sourceId,
      'source-layer': 'transportation_name',
      filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'ferry', 'rail']]]],
      minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 220,
        'text-field': ['coalesce', ['get', 'name'], ['get', 'ref']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9.5, 16, 11.5],
        'text-max-angle': 30,
      },
      paint: {
        'text-color': p.labelRoad,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.5,
      },
    });
  }

  // 12. Aerodrome labels (bandara)
  if (names.has('aerodrome_label')) {
    push({
      id: 'pmtiles-aerodrome-label',
      type: 'symbol',
      source: sourceId,
      'source-layer': 'aerodrome_label',
      minzoom: 9,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Bold'],
        'text-size': 10.5,
        'text-max-width': 9,
      },
      paint: {
        'text-color': '#1e40af',
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.5,
      },
    });
  }

  // 13. Public Places / POIs (SPBU, Rumah Sakit, Klinik, Bandara, Stasiun, Sekolah, Bank, Mall, dll.)
  const poiLayer = names.has('poi') ? 'poi' : names.has('pois') ? 'pois' : null;
  if (poiLayer) {
    const importantClasses = [
      'hospital',
      'clinic',
      'pharmacy',
      'doctors',
      'fuel',
      'railway',
      'bus',
      'station',
      'airport',
      'aerodrome',
      'school',
      'college',
      'university',
      'bank',
      'atm',
      'hotel',
      'lodging',
      'grocery',
      'supermarket',
      'shop',
      'marketplace',
      'place_of_worship',
      'police',
      'fire_station',
      'town_hall',
      'library',
      'stadium',
      'park',
      'fast_food',
      'restaurant',
      'cafe',
    ];

    push({
      id: 'pmtiles-poi-dot',
      type: 'circle',
      source: sourceId,
      'source-layer': poiLayer,
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', importantClasses]],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 15, 3.8],
        'circle-color': [
          'match',
          ['get', 'class'],
          ['hospital', 'clinic', 'pharmacy', 'doctors'], '#dc2626',
          'fuel', '#ea580c',
          ['railway', 'bus', 'station', 'airport', 'aerodrome'], '#0369a1',
          ['school', 'college', 'university'], '#7c3aed',
          ['bank', 'atm'], '#0f766e',
          ['hotel', 'lodging'], '#db2777',
          ['grocery', 'supermarket', 'shop', 'marketplace'], '#0284c7',
          ['police', 'fire_station', 'town_hall'], '#1d4ed8',
          'park', '#15803d',
          ['fast_food', 'restaurant', 'cafe'], '#b45309',
          '#475569',
        ],
        'circle-stroke-width': 1.2,
        'circle-stroke-color': '#ffffff',
      },
    });

    push({
      id: 'pmtiles-poi-dot-all',
      type: 'circle',
      source: sourceId,
      'source-layer': poiLayer,
      minzoom: 15,
      filter: ['!', ['in', ['get', 'class'], ['literal', importantClasses]]],
      paint: {
        'circle-radius': 3,
        'circle-color': '#64748b',
        'circle-stroke-width': 1,
        'circle-stroke-color': '#ffffff',
      },
    });

    const labelPriorityClasses = [
      'hospital', 'clinic', 'pharmacy', 'fuel', 'railway', 'bus',
      'station', 'airport', 'aerodrome', 'school', 'college', 'university',
      'bank', 'hotel', 'supermarket', 'marketplace', 'place_of_worship',
      'police', 'town_hall', 'fire_station', 'stadium', 'park',
    ];

    push({
      id: 'pmtiles-poi-label',
      type: 'symbol',
      source: sourceId,
      'source-layer': poiLayer,
      minzoom: 13,
      filter: ['in', ['get', 'class'], ['literal', labelPriorityClasses]],
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9.5, 16, 11],
        'text-offset': [0, 0.85],
        'text-anchor': 'top',
        'text-max-width': 9,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'class'],
          ['hospital', 'clinic', 'pharmacy', 'doctors'], '#b91c1c',
          'fuel', '#c2410c',
          ['railway', 'bus', 'station', 'airport', 'aerodrome'], '#075985',
          ['school', 'college', 'university'], '#6d28d9',
          ['bank', 'atm'], '#0f766e',
          ['hotel', 'lodging'], '#be185d',
          ['police', 'fire_station', 'town_hall'], '#1e40af',
          'park', '#166534',
          '#334155',
        ],
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.5,
      },
    });

    push({
      id: 'pmtiles-poi-label-all',
      type: 'symbol',
      source: sourceId,
      'source-layer': poiLayer,
      minzoom: 15,
      filter: ['!', ['in', ['get', 'class'], ['literal', labelPriorityClasses]]],
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 10,
        'text-offset': [0, 0.8],
        'text-anchor': 'top',
        'text-max-width': 8,
      },
      paint: {
        'text-color': '#475569',
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.4,
      },
    });
  }

  // 14. Place labels (Provinsi, Kota/Kabupaten, Kecamatan, Kelurahan)
  const placeLayer = names.has('place') ? 'place' : names.has('places') ? 'places' : null;
  if (placeLayer) {
    // Suburb / village / neighbourhood
    push({
      id: 'pmtiles-place-suburb',
      type: 'symbol',
      source: sourceId,
      'source-layer': placeLayer,
      filter: ['in', ['get', 'class'], ['literal', ['suburb', 'neighbourhood', 'village', 'quarter', 'hamlet']]],
      minzoom: 11,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9.5, 14, 11.5],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.05,
        'text-max-width': 8,
      },
      paint: {
        'text-color': p.labelSuburb,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.5,
      },
    });

    // Towns / Kabupaten
    push({
      id: 'pmtiles-place-town',
      type: 'symbol',
      source: sourceId,
      'source-layer': placeLayer,
      filter: ['==', ['get', 'class'], 'town'],
      minzoom: 7,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 12, 13],
        'text-max-width': 8,
      },
      paint: {
        'text-color': p.labelTown,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 1.8,
      },
    });

    // Major Cities
    push({
      id: 'pmtiles-place-city',
      type: 'symbol',
      source: sourceId,
      'source-layer': placeLayer,
      filter: ['==', ['get', 'class'], 'city'],
      minzoom: 5,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 15, 14, 18],
        'text-max-width': 8,
      },
      paint: {
        'text-color': p.labelCity,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 2.0,
      },
    });

    // Provinces / States (Nama Provinsi)
    push({
      id: 'pmtiles-place-province',
      type: 'symbol',
      source: sourceId,
      'source-layer': placeLayer,
      filter: ['in', ['get', 'class'], ['literal', ['state', 'province', 'region']]],
      minzoom: 4,
      maxzoom: 11,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 7, 13, 10, 15],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.14,
        'text-max-width': 10,
      },
      paint: {
        'text-color': p.labelProvince,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 2.0,
      },
    });

    // Countries
    push({
      id: 'pmtiles-place-country',
      type: 'symbol',
      source: sourceId,
      'source-layer': placeLayer,
      filter: ['==', ['get', 'class'], 'country'],
      maxzoom: 7,
      layout: {
        'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 6, 16],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.18,
      },
      paint: {
        'text-color': p.labelCity,
        'text-halo-color': p.labelHalo,
        'text-halo-width': 2.2,
      },
    });
  }

  // Generic fallback for unknown custom vector schemas
  if (addedBaseCount === 0 && vectorLayerIds.length > 0) {
    vectorLayerIds.slice(0, 3).forEach((vlName, idx) => {
      push({
        id: `pmtiles-generic-${idx}`,
        type: 'line',
        source: sourceId,
        'source-layer': vlName,
        paint: {
          'line-color': idx === 0 ? '#64748B' : '#94A3B8',
          'line-width': idx === 0 ? 1.2 : 0.8,
          'line-opacity': 0.75,
        },
      });
    });
  }

  return {
    layers,
    layerIds: layers.map((l) => l.id),
    addedBaseCount,
  };
}
