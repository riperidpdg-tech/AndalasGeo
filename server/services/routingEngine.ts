import crypto from 'node:crypto';
import {
  Coord,
  GraphEdge,
  GraphNode,
  MatrixResponse,
  OptimizationStop,
  OptimizeRequest,
  OptimizeResponse,
  RouteResponse,
  RouteStep,
  VehicleProfile,
  VehicleRouteResult,
} from '../../src/shared/types.js';
import { JABODETABEK_EDGES, JABODETABEK_NODES } from '../data/jabodetabekGraph.js';
import {
  bearingDiff,
  computeBearing,
  computeRouteCostIdr,
  formatTurnInstruction,
  haversineMeters,
} from './geoMath.js';

interface AdjacencyItem {
  to: string;
  edge: GraphEdge;
}

interface PathSegment {
  fromNode: GraphNode;
  toNode: GraphNode;
  edge: GraphEdge;
  distanceMeters: number;
  durationSeconds: number;
}

const VEHICLE_ROUTE_COLORS = ['#0F766E', '#0369A1', '#B45309', '#6D28D9', '#BE123C', '#15803D'];

export class RoutingEngine {
  private nodes: GraphNode[];
  private nodeMap: Map<string, GraphNode>;
  private adjacency: Map<string, AdjacencyItem[]>;

  constructor(nodes: GraphNode[] = JABODETABEK_NODES, edges: GraphEdge[] = JABODETABEK_EDGES) {
    this.nodes = nodes;
    this.nodeMap = new Map(nodes.map((n) => [n.id, n]));
    this.adjacency = new Map();

    for (const node of nodes) {
      this.adjacency.set(node.id, []);
    }

    for (const edge of edges) {
      this.adjacency.get(edge.from)?.push({ to: edge.to, edge });
      if (!edge.oneWay) {
        this.adjacency.get(edge.to)?.push({ to: edge.from, edge });
      }
    }
  }

  getNodes(): GraphNode[] {
    return this.nodes;
  }

  getNetworkGeoJson(): {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      geometry: { type: 'LineString'; coordinates: [number, number][] };
      properties: { roadName: string; roadClass: string; distanceMeters: number };
    }>;
  } {
    const features = JABODETABEK_EDGES.map((edge) => {
      const from = this.nodeMap.get(edge.from)!;
      const to = this.nodeMap.get(edge.to)!;
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ] as [number, number][],
        },
        properties: {
          roadName: edge.roadName,
          roadClass: edge.roadClass,
          distanceMeters: edge.distanceMeters,
        },
      };
    });
    return { type: 'FeatureCollection', features };
  }

  snapToNearestNode(coord: Coord): { node: GraphNode; snapDistanceMeters: number } {
    let bestNode = this.nodes[0];
    let bestDist = Infinity;
    for (const node of this.nodes) {
      const d = haversineMeters(coord, node);
      if (d < bestDist) {
        bestDist = d;
        bestNode = node;
      }
    }
    return { node: bestNode, snapDistanceMeters: Math.round(bestDist) };
  }

  private getEdgeSpeedKmh(edge: GraphEdge, profile: VehicleProfile, avoidTolls: boolean): number {
    if (avoidTolls && edge.roadClass === 'tol') {
      return 0;
    }
    if (profile === 'motorcycle') {
      return edge.tollOnly ? 0 : edge.speedMotoKmh;
    }
    if (profile === 'truck') {
      return edge.speedTruckKmh;
    }
    return edge.speedCarKmh;
  }

  private findShortestPathBetweenNodes(
    startId: string,
    endId: string,
    profile: VehicleProfile,
    avoidTolls: boolean
  ): PathSegment[] {
    if (startId === endId) {
      return [];
    }

    const goal = this.nodeMap.get(endId)!;
    const maxSpeedMps = (profile === 'motorcycle' ? 48 : profile === 'truck' ? 62 : 85) / 3.6;

    const gScore = new Map<string, number>();
    const fScore = new Map<string, number>();
    const cameFrom = new Map<string, { prevId: string; edge: GraphEdge; durationSec: number }>();
    const openSet = new Set<string>([startId]);
    const closedSet = new Set<string>();

    gScore.set(startId, 0);
    fScore.set(startId, haversineMeters(this.nodeMap.get(startId)!, goal) / maxSpeedMps);

    while (openSet.size > 0) {
      let current = '';
      let lowestF = Infinity;
      for (const id of openSet) {
        const f = fScore.get(id) ?? Infinity;
        if (f < lowestF) {
          lowestF = f;
          current = id;
        }
      }

      if (current === endId) {
        const segments: PathSegment[] = [];
        let cursor = endId;
        while (cameFrom.has(cursor)) {
          const info = cameFrom.get(cursor)!;
          segments.push({
            fromNode: this.nodeMap.get(info.prevId)!,
            toNode: this.nodeMap.get(cursor)!,
            edge: info.edge,
            distanceMeters: info.edge.distanceMeters,
            durationSeconds: info.durationSec,
          });
          cursor = info.prevId;
        }
        return segments.reverse();
      }

      openSet.delete(current);
      closedSet.add(current);

      const neighbors = this.adjacency.get(current) ?? [];
      for (const { to, edge } of neighbors) {
        if (closedSet.has(to)) continue;
        const speedKmh = this.getEdgeSpeedKmh(edge, profile, avoidTolls);
        if (speedKmh <= 0) continue;

        const durationSec = edge.distanceMeters / (speedKmh / 3.6);
        const tentativeG = (gScore.get(current) ?? Infinity) + durationSec;

        if (tentativeG < (gScore.get(to) ?? Infinity)) {
          cameFrom.set(to, { prevId: current, edge, durationSec });
          gScore.set(to, tentativeG);
          const h = haversineMeters(this.nodeMap.get(to)!, goal) / maxSpeedMps;
          fScore.set(to, tentativeG + h);
          openSet.add(to);
        }
      }
    }

    // Fallback: retry allowing tolls if graph is partitioned when avoiding tolls
    if (avoidTolls) {
      return this.findShortestPathBetweenNodes(startId, endId, profile, false);
    }
    return [];
  }

  private buildCurvedSubPoints(from: Coord, to: Coord, seed: string): [number, number][] {
    const hash = crypto.createHash('sha1').update(seed).digest()[0];
    const dist = haversineMeters(from, to);
    if (dist < 1800) {
      return [[to.lng, to.lat]];
    }
    const offsetMag = ((hash % 9) - 4) * 0.00075;
    const midLng = (from.lng + to.lng) / 2;
    const midLat = (from.lat + to.lat) / 2;
    const dx = to.lng - from.lng;
    const dy = to.lat - from.lat;
    const len = Math.hypot(dx, dy) || 1;
    const perpLng = -dy / len;
    const perpLat = dx / len;
    const controlLng = midLng + perpLng * offsetMag;
    const controlLat = midLat + perpLat * offsetMag;

    return [
      [Number(controlLng.toFixed(6)), Number(controlLat.toFixed(6))],
      [Number(to.lng.toFixed(6)), Number(to.lat.toFixed(6))],
    ];
  }

  calculateRoute(
    waypoints: Coord[],
    profile: VehicleProfile = 'car',
    avoidTolls = false
  ): Omit<RouteResponse, 'cacheHit' | 'computeTimeMs'> {
    const snapped = waypoints.map((wp) => {
      const s = this.snapToNearestNode(wp);
      return {
        input: wp,
        snapped: { lng: s.node.lng, lat: s.node.lat },
        node: s.node,
        nodeName: s.node.name,
        snapDistanceMeters: s.snapDistanceMeters,
      };
    });

    const coordinates: [number, number][] = [];
    const steps: RouteStep[] = [];
    let totalDistance = 0;
    let totalDuration = 0;
    let tollSegments = 0;
    let prevBearing: number | null = null;

    const pushCoord = (lng: number, lat: number) => {
      const rounded: [number, number] = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
      const last = coordinates[coordinates.length - 1];
      if (!last || last[0] !== rounded[0] || last[1] !== rounded[1]) {
        coordinates.push(rounded);
      }
    };

    const accessSpeedMps = (profile === 'motorcycle' ? 28 : profile === 'truck' ? 20 : 25) / 3.6;

    for (let i = 0; i < snapped.length - 1; i++) {
      const origin = snapped[i];
      const dest = snapped[i + 1];

      if (i === 0) {
        pushCoord(origin.input.lng, origin.input.lat);
      }

      if (origin.snapDistanceMeters > 80) {
        pushCoord(origin.node.lng, origin.node.lat);
        const dur = origin.snapDistanceMeters / accessSpeedMps;
        totalDistance += origin.snapDistanceMeters;
        totalDuration += dur;
        const brg = computeBearing(origin.input, origin.node);
        steps.push({
          instruction: `Menuju jaringan jalan utama (${origin.node.name})`,
          roadName: `Akses ${origin.node.district}`,
          roadClass: 'lokal',
          distanceMeters: origin.snapDistanceMeters,
          durationSeconds: Math.round(dur),
          bearing: Math.round(brg),
          location: [origin.node.lng, origin.node.lat],
        });
        prevBearing = brg;
      }

      const segments = this.findShortestPathBetweenNodes(
        origin.node.id,
        dest.node.id,
        profile,
        avoidTolls
      );

      for (const seg of segments) {
        const subPoints = this.buildCurvedSubPoints(
          seg.fromNode,
          seg.toNode,
          `${seg.fromNode.id}-${seg.toNode.id}-${seg.edge.roadName}`
        );
        for (const pt of subPoints) {
          pushCoord(pt[0], pt[1]);
        }

        const brg = computeBearing(seg.fromNode, seg.toNode);
        const diff = prevBearing === null ? 0 : bearingDiff(prevBearing, brg);
        const instruction = formatTurnInstruction(diff, seg.edge.roadName, steps.length === 0);

        totalDistance += seg.distanceMeters;
        totalDuration += seg.durationSeconds;
        if (seg.edge.roadClass === 'tol') {
          tollSegments += 1;
        }

        steps.push({
          instruction,
          roadName: seg.edge.roadName,
          roadClass: seg.edge.roadClass,
          distanceMeters: Math.round(seg.distanceMeters),
          durationSeconds: Math.round(seg.durationSeconds),
          bearing: Math.round(brg),
          location: [seg.fromNode.lng, seg.fromNode.lat],
        });
        prevBearing = brg;
      }

      if (dest.snapDistanceMeters > 80) {
        pushCoord(dest.input.lng, dest.input.lat);
        const dur = dest.snapDistanceMeters / accessSpeedMps;
        totalDistance += dest.snapDistanceMeters;
        totalDuration += dur;
        const brg = computeBearing(dest.node, dest.input);
        steps.push({
          instruction: `Tiba di titik tujuan sekitar ${dest.node.district}`,
          roadName: `Akses ${dest.node.district}`,
          roadClass: 'lokal',
          distanceMeters: dest.snapDistanceMeters,
          durationSeconds: Math.round(dur),
          bearing: Math.round(brg),
          location: [dest.input.lng, dest.input.lat],
        });
        prevBearing = brg;
      } else {
        pushCoord(dest.node.lng, dest.node.lat);
      }
    }

    const roundedDist = Math.round(totalDistance);
    const roundedDur = Math.round(totalDuration);

    return {
      id: `rt_${crypto.randomBytes(4).toString('hex')}`,
      profile,
      distanceMeters: roundedDist,
      durationSeconds: roundedDur,
      estimatedCostIdr: computeRouteCostIdr(roundedDist, tollSegments, profile),
      tollSegments,
      geometry: {
        type: 'LineString',
        coordinates,
      },
      steps,
      snappedWaypoints: snapped.map(({ input, snapped: s, nodeName, snapDistanceMeters }) => ({
        input,
        snapped: s,
        nodeName,
        snapDistanceMeters,
      })),
    };
  }

  calculateMatrix(
    locations: Coord[],
    labels: string[] | undefined,
    profile: VehicleProfile = 'car',
    avoidTolls = false
  ): Omit<MatrixResponse, 'cacheHit' | 'computeTimeMs'> {
    const n = locations.length;
    const distancesMeters: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
    const durationsSeconds: number[][] = Array.from({ length: n }, () => Array(n).fill(0));

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const route = this.calculateRoute([locations[i], locations[j]], profile, avoidTolls);
        distancesMeters[i][j] = route.distanceMeters;
        durationsSeconds[i][j] = route.durationSeconds;
      }
    }

    return {
      profile,
      labels: labels && labels.length === n ? labels : locations.map((_, idx) => `Titik ${idx + 1}`),
      locations,
      distancesMeters,
      durationsSeconds,
    };
  }

  private twoOptImprove(
    order: number[],
    distMatrix: number[][],
    roundTrip: boolean
  ): number[] {
    // order[0] is always depot index (0)
    if (order.length <= 3) return order;
    let improved = true;
    const route = [...order];

    const routeCost = (r: number[]): number => {
      let sum = 0;
      for (let i = 0; i < r.length - 1; i++) {
        sum += distMatrix[r[i]][r[i + 1]];
      }
      if (roundTrip && r.length > 1) {
        sum += distMatrix[r[r.length - 1]][r[0]];
      }
      return sum;
    };

    let bestCost = routeCost(route);
    let iterations = 0;
    while (improved && iterations < 60) {
      improved = false;
      iterations += 1;
      for (let i = 1; i < route.length - 1; i++) {
        for (let k = i + 1; k < route.length; k++) {
          const candidate = [
            ...route.slice(0, i),
            ...route.slice(i, k + 1).reverse(),
            ...route.slice(k + 1),
          ];
          const cost = routeCost(candidate);
          if (cost + 1 < bestCost) {
            route.splice(0, route.length, ...candidate);
            bestCost = cost;
            improved = true;
          }
        }
      }
    }
    return route;
  }

  optimizeFleet(req: OptimizeRequest): Omit<OptimizeResponse, 'cacheHit' | 'computeTimeMs'> {
    const roundTrip = req.roundTrip !== false;
    const vehicleCount = Math.max(1, Math.min(req.vehicles, Math.max(1, req.stops.length)));
    const allPoints: OptimizationStop[] = [req.depot, ...req.stops];
    const matrix = this.calculateMatrix(
      allPoints.map((p) => ({ lng: p.lng, lat: p.lat })),
      allPoints.map((p) => p.label),
      req.profile,
      req.avoidTolls ?? false
    );

    // Baseline: naive sequential assignment across vehicles without optimization
    let baselineDistance = 0;
    const naiveBuckets: number[][] = Array.from({ length: vehicleCount }, () => [0]);
    for (let s = 1; s < allPoints.length; s++) {
      naiveBuckets[(s - 1) % vehicleCount].push(s);
    }
    for (const bucket of naiveBuckets) {
      for (let i = 0; i < bucket.length - 1; i++) {
        baselineDistance += matrix.distancesMeters[bucket[i]][bucket[i + 1]];
      }
      if (roundTrip && bucket.length > 1) {
        baselineDistance += matrix.distancesMeters[bucket[bucket.length - 1]][0];
      }
    }

    // Angular sweep clustering around depot for balanced geographic vehicle sectors
    const stopIndices = Array.from({ length: req.stops.length }, (_, i) => i + 1);
    stopIndices.sort((a, b) => {
      const angA = Math.atan2(allPoints[a].lat - req.depot.lat, allPoints[a].lng - req.depot.lng);
      const angB = Math.atan2(allPoints[b].lat - req.depot.lat, allPoints[b].lng - req.depot.lng);
      return angA - angB;
    });

    const clusters: number[][] = Array.from({ length: vehicleCount }, () => []);
    const baseSize = Math.floor(stopIndices.length / vehicleCount);
    const remainder = stopIndices.length % vehicleCount;
    let cursor = 0;
    for (let v = 0; v < vehicleCount; v++) {
      const take = baseSize + (v < remainder ? 1 : 0);
      clusters[v] = stopIndices.slice(cursor, cursor + take);
      cursor += take;
    }

    const routes: VehicleRouteResult[] = [];
    let totalDistanceMeters = 0;
    let totalDurationSeconds = 0;

    for (let v = 0; v < clusters.length; v++) {
      const unvisited = new Set(clusters[v]);
      const nnOrder: number[] = [0];
      let current = 0;
      while (unvisited.size > 0) {
        let bestNext = -1;
        let bestDist = Infinity;
        for (const candidate of unvisited) {
          const d = matrix.distancesMeters[current][candidate];
          if (d < bestDist) {
            bestDist = d;
            bestNext = candidate;
          }
        }
        if (bestNext === -1) break;
        nnOrder.push(bestNext);
        unvisited.delete(bestNext);
        current = bestNext;
      }

      const improvedOrder = this.twoOptImprove(nnOrder, matrix.distancesMeters, roundTrip);
      const orderedStops = improvedOrder.map((idx) => allPoints[idx]);
      if (roundTrip && improvedOrder.length > 1) {
        orderedStops.push(req.depot);
      }

      const waypoints = orderedStops.map((s) => ({ lng: s.lng, lat: s.lat }));
      const routeResult =
        waypoints.length >= 2
          ? this.calculateRoute(waypoints, req.profile, req.avoidTolls ?? false)
          : {
              distanceMeters: 0,
              durationSeconds: 0,
              geometry: { type: 'LineString' as const, coordinates: [[req.depot.lng, req.depot.lat]] as [number, number][] },
            };

      const totalDemandKg = clusters[v].reduce((acc, idx) => acc + (allPoints[idx].demandKg ?? 0), 0);

      routes.push({
        vehicleId: `Armada-${v + 1}`,
        color: VEHICLE_ROUTE_COLORS[v % VEHICLE_ROUTE_COLORS.length],
        stops: orderedStops,
        distanceMeters: routeResult.distanceMeters,
        durationSeconds: routeResult.durationSeconds,
        totalDemandKg,
        geometry: routeResult.geometry,
      });

      totalDistanceMeters += routeResult.distanceMeters;
      totalDurationSeconds += routeResult.durationSeconds;
    }

    const savingsMeters = Math.max(0, baselineDistance - totalDistanceMeters);
    const savingsPercent =
      baselineDistance > 0 ? Math.round((savingsMeters / baselineDistance) * 1000) / 10 : 0;

    return {
      profile: req.profile,
      vehicles: vehicleCount,
      roundTrip,
      routes,
      totalDistanceMeters,
      totalDurationSeconds,
      baselineDistanceMeters: Math.round(baselineDistance),
      savingsMeters: Math.round(savingsMeters),
      savingsPercent,
      algorithm: 'Angular Sweep + Nearest-Neighbor + 2-opt',
      // Caller attaches cacheHit & computeTimeMs
    };
  }
}

export const routingEngine = new RoutingEngine();
