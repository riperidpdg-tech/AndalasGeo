import crypto from 'node:crypto';
import {
  Coord,
  RoadClass,
  RouteResponse,
  RouteStep,
  VehicleProfile,
} from '../../src/shared/types.js';
import { computeRouteCostIdr } from './geoMath.js';

interface OsrmManeuver {
  type?: string;
  modifier?: string;
  bearing_after?: number;
  location?: [number, number];
}

interface OsrmStep {
  name?: string;
  ref?: string;
  distance: number;
  duration: number;
  maneuver?: OsrmManeuver;
  classes?: string[];
}

interface OsrmLeg {
  distance: number;
  duration: number;
  steps?: OsrmStep[];
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  legs: OsrmLeg[];
}

interface OsrmWaypoint {
  name?: string;
  location: [number, number];
  distance?: number;
}

interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRoute[];
  waypoints?: OsrmWaypoint[];
}

function formatIndonesianModifier(mod?: string): string {
  switch (mod) {
    case 'left':
      return 'Belok kiri';
    case 'right':
      return 'Belok kanan';
    case 'sharp left':
      return 'Belok tajam ke kiri';
    case 'sharp right':
      return 'Belok tajam ke kanan';
    case 'slight left':
      return 'Serong kiri';
    case 'slight right':
      return 'Serong kanan';
    case 'uturn':
      return 'Putar balik';
    case 'straight':
    default:
      return 'Lurus terus';
  }
}

function formatIndonesianStep(step: OsrmStep, isFirst: boolean): string {
  const m = step.maneuver;
  const roadLabel = step.name?.trim() || step.ref?.trim() || 'jalan ini';
  const type = m?.type || '';

  if (type === 'depart' || isFirst) {
    return `Mulai perjalanan melalui ${roadLabel}`;
  }
  if (type === 'arrive') {
    return `Tiba di tujuan melalui ${roadLabel}`;
  }
  if (type === 'roundabout' || type === 'rotary') {
    return `Masuk bundaran lalu menuju ${roadLabel}`;
  }
  if (type === 'merge') {
    return `Gabung ke jalur ${roadLabel}`;
  }
  if (type === 'on ramp' || type === 'off ramp') {
    return `Ambil jalur akses menuju ${roadLabel}`;
  }
  const action = formatIndonesianModifier(m?.modifier);
  return `${action} ke ${roadLabel}`;
}

function inferRoadClass(step: OsrmStep): RoadClass {
  const classes = step.classes || [];
  const name = `${step.name || ''} ${step.ref || ''}`.toLowerCase();
  if (classes.includes('motorway') || classes.includes('toll') || /\btol\b/.test(name)) {
    return 'tol';
  }
  if (/\b(raya|jend|jenderal|sudirman|thamrin|gatot|bypass|lintas|nasional)\b/.test(name)) {
    return 'arteri';
  }
  return 'kolektor';
}

function getProfileFactor(profile: VehicleProfile): { durationMultiplier: number } {
  if (profile === 'motorcycle') {
    return { durationMultiplier: 0.88 };
  }
  if (profile === 'truck') {
    return { durationMultiplier: 1.32 };
  }
  return { durationMultiplier: 1.0 };
}

async function queryOsrm(
  baseUrl: string,
  waypoints: Coord[],
  excludeMotorway: boolean,
  timeoutMs: number
): Promise<OsrmResponse> {
  const coords = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    steps: 'true',
    alternatives: 'false',
  });
  if (excludeMotorway) {
    params.set('exclude', 'motorway');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/route/v1/driving/${coords}?${params.toString()}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!resp.ok) {
    throw new Error(`OSRM HTTP ${resp.status}`);
  }
  return (await resp.json()) as OsrmResponse;
}

export async function fetchOsrmRoute(
  waypoints: Coord[],
  profile: VehicleProfile,
  avoidTolls: boolean
): Promise<Omit<RouteResponse, 'cacheHit' | 'computeTimeMs'>> {
  const baseUrl = (process.env.OSRM_URL || 'https://router.project-osrm.org').trim();
  const timeoutMs = 6000;

  let data: OsrmResponse;
  try {
    data = await queryOsrm(baseUrl, waypoints, avoidTolls, timeoutMs);
    if (data.code !== 'Ok' && avoidTolls) {
      data = await queryOsrm(baseUrl, waypoints, false, timeoutMs);
    }
  } catch (err) {
    if (avoidTolls) {
      data = await queryOsrm(baseUrl, waypoints, false, timeoutMs);
    } else {
      throw err;
    }
  }

  const route = data.routes?.[0];
  if (data.code !== 'Ok' || !route || !route.geometry?.coordinates?.length) {
    throw new Error(data.message || `OSRM tidak menemukan rute (${data.code})`);
  }

  const { durationMultiplier } = getProfileFactor(profile);
  const steps: RouteStep[] = [];
  let tollSegments = 0;

  for (const leg of route.legs || []) {
    for (const s of leg.steps || []) {
      const roadClass = inferRoadClass(s);
      if (roadClass === 'tol') {
        tollSegments += 1;
      }
      steps.push({
        instruction: formatIndonesianStep(s, steps.length === 0),
        roadName: s.name?.trim() || s.ref?.trim() || 'Jalan Lokal',
        roadClass,
        distanceMeters: Math.round(s.distance || 0),
        durationSeconds: Math.round((s.duration || 0) * durationMultiplier),
        bearing: Math.round(s.maneuver?.bearing_after ?? 0),
        location: s.maneuver?.location || [waypoints[0].lng, waypoints[0].lat],
      });
    }
  }

  const roundedDist = Math.round(route.distance);
  const roundedDur = Math.round(route.duration * durationMultiplier);

  return {
    id: `rt_${crypto.randomBytes(4).toString('hex')}`,
    profile,
    distanceMeters: roundedDist,
    durationSeconds: roundedDur,
    estimatedCostIdr: computeRouteCostIdr(roundedDist, tollSegments, profile),
    tollSegments,
    geometry: route.geometry,
    steps,
    snappedWaypoints: waypoints.map((wp, idx) => {
      const snapped = data.waypoints?.[idx];
      return {
        input: wp,
        snapped: snapped?.location
          ? { lng: snapped.location[0], lat: snapped.location[1] }
          : wp,
        nodeName: snapped?.name?.trim() || 'Jaringan Jalan OSM',
        snapDistanceMeters: Math.round(snapped?.distance ?? 0),
      };
    }),
    engine: 'osrm-road-graph',
  };
}
