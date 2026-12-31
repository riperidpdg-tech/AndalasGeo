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
  classes?: string[];
}

interface OsrmStep {
  name?: string;
  ref?: string;
  mode?: string;
  distance: number;
  duration: number;
  maneuver?: OsrmManeuver;
  classes?: string[];
  geometry?: {
    type?: string;
    coordinates?: [number, number][];
  };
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

const FERRY_CROSSING_NAME_RE =
  /\b(lintasan penyeberangan|penyeberangan feri|penyeberangan fery|jalur feri|rute feri|ferry crossing|ro-?ro crossing)\b/i;

const KNOWN_PORT_PAIR_RE =
  /\b(merak\s*[-–/]\s*bakauheni|bakauheni\s*[-–/]\s*merak|ketapang\s*[-–/]\s*gilimanuk|gilimanuk\s*[-–/]\s*ketapang|padangbai\s*[-–/]\s*lembar|lembar\s*[-–/]\s*padangbai|kayangan\s*[-–/]\s*poto\s*tano|poto\s*tano\s*[-–/]\s*kayangan|tanjung\s*api-?api\s*[-–/]\s*muntok|muntok\s*[-–/]\s*tanjung\s*api-?api|bajoe\s*[-–/]\s*kolaka|kolaka\s*[-–/]\s*bajoe|penajam\s*[-–/]\s*balikpapan|balikpapan\s*[-–/]\s*penajam|kariangau\s*[-–/]\s*penajam|sape\s*[-–/]\s*labuan\s*bajo|labuan\s*bajo\s*[-–/]\s*sape)\b/i;

export function isFerryStep(step: OsrmStep): boolean {
  const mode = step.mode?.trim().toLowerCase();
  if (mode === 'ferry') {
    return true;
  }
  const stepClasses = (step.classes || []).map((c) => c.toLowerCase());
  const maneuverClasses = (step.maneuver?.classes || []).map((c) => c.toLowerCase());
  if (stepClasses.includes('ferry') || maneuverClasses.includes('ferry')) {
    return true;
  }
  const label = `${step.name || ''} ${step.ref || ''}`.trim();
  if (!label) {
    return false;
  }
  if (FERRY_CROSSING_NAME_RE.test(label) || KNOWN_PORT_PAIR_RE.test(label)) {
    return true;
  }
  if (mode && mode !== 'driving' && /\b(feri|fery|ferry|penyeberangan|kapal|asdp|ro-?ro)\b/i.test(label)) {
    return true;
  }
  return false;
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

function formatIndonesianStep(
  step: OsrmStep,
  isFirst: boolean,
  isFerry: boolean,
  prevIsFerry: boolean
): string {
  const m = step.maneuver;
  const rawName = step.name?.trim() || step.ref?.trim() || '';
  const roadLabel = rawName || (isFerry ? 'lintasan feri' : 'jalan ini');
  const type = m?.type || '';

  if (isFerry) {
    if (!prevIsFerry) {
      if (type === 'arrive') {
        return rawName
          ? `Naik feri penyeberangan ${rawName} menuju tujuan`
          : 'Naik feri penyeberangan menuju tujuan';
      }
      return rawName
        ? `Naik feri penyeberangan ${rawName}`
        : 'Naik feri penyeberangan';
    }
    if (type === 'arrive') {
      return rawName
        ? `Selesaikan penyeberangan feri ${rawName} dan tiba di tujuan`
        : 'Selesaikan penyeberangan feri dan tiba di tujuan';
    }
    return rawName
      ? `Lanjutkan penyeberangan feri melalui ${rawName}`
      : 'Lanjutkan penyeberangan feri';
  }

  if (prevIsFerry) {
    if (type === 'arrive') {
      return `Turun dari feri dan tiba di tujuan melalui ${roadLabel}`;
    }
    return `Turun dari feri, lanjutkan perjalanan ke ${roadLabel}`;
  }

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

function inferRoadClass(step: OsrmStep, isFerry: boolean): RoadClass {
  if (isFerry) {
    return 'feri';
  }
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
  const ferryGeometries: Array<[number, number][]> = [];
  let tollSegments = 0;
  let ferrySegments = 0;
  let ferryRawDuration = 0;
  let prevIsFerry = false;

  for (const leg of route.legs || []) {
    const legSteps = leg.steps || [];
    for (let i = 0; i < legSteps.length; i++) {
      const s = legSteps[i];
      const ferry = isFerryStep(s);
      const roadClass = inferRoadClass(s, ferry);
      if (roadClass === 'tol') {
        tollSegments += 1;
      }
      if (ferry) {
        ferryRawDuration += s.duration || 0;
        if (!prevIsFerry) {
          ferrySegments += 1;
        }
        const coords = s.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          if (prevIsFerry && ferryGeometries.length > 0) {
            ferryGeometries[ferryGeometries.length - 1].push(...coords.slice(1));
          } else {
            ferryGeometries.push([...coords]);
          }
        } else {
          const start = s.maneuver?.location;
          const end = legSteps[i + 1]?.maneuver?.location;
          if (start && end && (start[0] !== end[0] || start[1] !== end[1])) {
            if (prevIsFerry && ferryGeometries.length > 0) {
              ferryGeometries[ferryGeometries.length - 1].push(end);
            } else {
              ferryGeometries.push([start, end]);
            }
          }
        }
      }

      steps.push({
        instruction: formatIndonesianStep(s, steps.length === 0, ferry, prevIsFerry),
        roadName:
          s.name?.trim() ||
          s.ref?.trim() ||
          (ferry ? 'Lintasan Feri Penyeberangan' : 'Jalan Lokal'),
        roadClass,
        mode: ferry ? 'ferry' : 'driving',
        distanceMeters: Math.round(s.distance || 0),
        durationSeconds: Math.round((s.duration || 0) * (ferry ? 1.0 : durationMultiplier)),
        bearing: Math.round(s.maneuver?.bearing_after ?? 0),
        location: s.maneuver?.location || [waypoints[0].lng, waypoints[0].lat],
      });
      prevIsFerry = ferry;
    }
  }

  const roundedDist = Math.round(route.distance);
  const drivingRawDur = Math.max(0, route.duration - ferryRawDuration);
  const roundedDur = Math.round(drivingRawDur * durationMultiplier + ferryRawDuration);

  return {
    id: `rt_${crypto.randomBytes(4).toString('hex')}`,
    profile,
    distanceMeters: roundedDist,
    durationSeconds: roundedDur,
    estimatedCostIdr: computeRouteCostIdr(roundedDist, tollSegments, profile),
    tollSegments,
    ferrySegments,
    ...(ferryGeometries.length > 0 ? { ferryGeometries } : {}),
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
