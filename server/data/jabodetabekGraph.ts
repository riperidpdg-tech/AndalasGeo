import {
  CustomLayer,
  GraphEdge,
  GraphNode,
  LogisticsPreset,
  PoiItem,
  RoadClass,
} from '../../src/shared/types.js';
import { haversineMeters } from '../services/geoMath.js';

export const JABODETABEK_NODES: GraphNode[] = [
  // Jakarta Pusat
  { id: 'monas', name: 'Kawasan Monas / Gambir', district: 'Gambir', city: 'Jakarta Pusat', lng: 106.8272, lat: -6.1754, hubType: 'stasiun' },
  { id: 'thamrin', name: 'Bundaran HI / MH Thamrin', district: 'Menteng', city: 'Jakarta Pusat', lng: 106.8230, lat: -6.1944, hubType: 'kantor' },
  { id: 'senayan', name: 'Simpang Semanggi / Senayan', district: 'Tanah Abang', city: 'Jakarta Pusat', lng: 106.8136, lat: -6.2215, hubType: 'kantor' },
  { id: 'kemayoran', name: 'Kemayoran / PRJ', district: 'Kemayoran', city: 'Jakarta Pusat', lng: 106.8465, lat: -6.1536, hubType: 'kantor' },
  { id: 'senen', name: 'Pasar Senen Hub', district: 'Senen', city: 'Jakarta Pusat', lng: 106.8442, lat: -6.1762, hubType: 'stasiun' },
  { id: 'cempaka', name: 'Cempaka Putih', district: 'Cempaka Putih', city: 'Jakarta Pusat', lng: 106.8722, lat: -6.1731, hubType: 'rumah_sakit' },

  // Jakarta Utara
  { id: 'priok', name: 'Pelabuhan Tanjung Priok', district: 'Tanjung Priok', city: 'Jakarta Utara', lng: 106.8832, lat: -6.1045, hubType: 'pelabuhan' },
  { id: 'kelapagading', name: 'Kelapa Gading Boulevard', district: 'Kelapa Gading', city: 'Jakarta Utara', lng: 106.9062, lat: -6.1585, hubType: 'ritel' },
  { id: 'sunter', name: 'Sunter Agung', district: 'Tanjung Priok', city: 'Jakarta Utara', lng: 106.8673, lat: -6.1398, hubType: 'gudang' },
  { id: 'pluit', name: 'Pluit / Muara Karang', district: 'Penjaringan', city: 'Jakarta Utara', lng: 106.7912, lat: -6.1205, hubType: 'ritel' },
  { id: 'pik', name: 'Pantai Indah Kapuk', district: 'Penjaringan', city: 'Jakarta Utara', lng: 106.7418, lat: -6.1095, hubType: 'ritel' },
  { id: 'marunda', name: 'Kawasan Berikat Marunda', district: 'Cilincing', city: 'Jakarta Utara', lng: 106.9562, lat: -6.1128, hubType: 'gudang' },

  // Jakarta Barat
  { id: 'grogol', name: 'Simpang Grogol', district: 'Grogol Petamburan', city: 'Jakarta Barat', lng: 106.7885, lat: -6.1670, hubType: 'ritel' },
  { id: 'tomang', name: 'Gerbang Tomang', district: 'Palmerah', city: 'Jakarta Barat', lng: 106.7942, lat: -6.1835, hubType: 'kantor' },
  { id: 'slipi', name: 'Slipi Kemanggisan', district: 'Palmerah', city: 'Jakarta Barat', lng: 106.7985, lat: -6.2012, hubType: 'kantor' },
  { id: 'kebonjeruk', name: 'Kebon Jeruk', district: 'Kebon Jeruk', city: 'Jakarta Barat', lng: 106.7681, lat: -6.1912, hubType: 'rumah_sakit' },
  { id: 'purikembangan', name: 'Puri Indah / Kembangan', district: 'Kembangan', city: 'Jakarta Barat', lng: 106.7365, lat: -6.1872, hubType: 'ritel' },
  { id: 'cengkareng', name: 'Cengkareng Barat', district: 'Cengkareng', city: 'Jakarta Barat', lng: 106.7275, lat: -6.1482, hubType: 'gudang' },
  { id: 'kalideres', name: 'Terminal Kalideres', district: 'Kalideres', city: 'Jakarta Barat', lng: 106.7052, lat: -6.1538, hubType: 'stasiun' },

  // Jakarta Selatan
  { id: 'scbd', name: 'SCBD Sudirman', district: 'Kebayoran Baru', city: 'Jakarta Selatan', lng: 106.8091, lat: -6.2255, hubType: 'kantor' },
  { id: 'kuningan', name: 'Mega Kuningan', district: 'Setiabudi', city: 'Jakarta Selatan', lng: 106.8275, lat: -6.2286, hubType: 'kantor' },
  { id: 'blokm', name: 'Blok M / Melawai', district: 'Kebayoran Baru', city: 'Jakarta Selatan', lng: 106.7986, lat: -6.2442, hubType: 'ritel' },
  { id: 'kebayoran', name: 'Kebayoran Lama', district: 'Kebayoran Lama', city: 'Jakarta Selatan', lng: 106.7795, lat: -6.2412, hubType: 'stasiun' },
  { id: 'pondokindah', name: 'Pondok Indah', district: 'Kebayoran Lama', city: 'Jakarta Selatan', lng: 106.7834, lat: -6.2652, hubType: 'ritel' },
  { id: 'lebakbulus', name: 'MRT Lebak Bulus', district: 'Cilandak', city: 'Jakarta Selatan', lng: 106.7745, lat: -6.2892, hubType: 'stasiun' },
  { id: 'simatupang', name: 'TB Simatupang / Fatmawati', district: 'Cilandak', city: 'Jakarta Selatan', lng: 106.8045, lat: -6.2921, hubType: 'kantor' },
  { id: 'pasarminggu', name: 'Pasar Minggu', district: 'Pasar Minggu', city: 'Jakarta Selatan', lng: 106.8446, lat: -6.2842, hubType: 'stasiun' },
  { id: 'pancoran', name: 'Pancoran / Tebet', district: 'Pancoran', city: 'Jakarta Selatan', lng: 106.8425, lat: -6.2432, hubType: 'kantor' },

  // Jakarta Timur
  { id: 'cawang', name: 'Simpang Cawang UKI', district: 'Kramat Jati', city: 'Jakarta Timur', lng: 106.8725, lat: -6.2505, hubType: 'kantor' },
  { id: 'halim', name: 'Bandara Halim Perdanakusuma', district: 'Makasar', city: 'Jakarta Timur', lng: 106.8902, lat: -6.2665, hubType: 'bandara' },
  { id: 'pulogadung', name: 'KIP Pulo Gadung', district: 'Pulo Gadung', city: 'Jakarta Timur', lng: 106.9122, lat: -6.1912, hubType: 'gudang' },
  { id: 'rawamangun', name: 'Rawamangun', district: 'Pulo Gadung', city: 'Jakarta Timur', lng: 106.8855, lat: -6.1955, hubType: 'rumah_sakit' },
  { id: 'cakung', name: 'DC Cakung Logistics Park', district: 'Cakung', city: 'Jakarta Timur', lng: 106.9535, lat: -6.1825, hubType: 'gudang' },
  { id: 'jatinegara', name: 'Stasiun Jatinegara', district: 'Jatinegara', city: 'Jakarta Timur', lng: 106.8705, lat: -6.2152, hubType: 'stasiun' },
  { id: 'tmii', name: 'TMII / Kampung Rambutan', district: 'Cipayung', city: 'Jakarta Timur', lng: 106.8852, lat: -6.3082, hubType: 'stasiun' },
  { id: 'cibubur', name: 'Cibubur Junction', district: 'Ciracas', city: 'Jakarta Timur', lng: 106.8925, lat: -6.3712, hubType: 'ritel' },

  // Tangerang & Tangsel
  { id: 'soetta', name: 'Bandara Soekarno-Hatta Cargo', district: 'Benda', city: 'Tangerang', lng: 106.6558, lat: -6.1256, hubType: 'bandara' },
  { id: 'tangerang', name: 'Tangerang Kota / Cikokol', district: 'Tangerang', city: 'Tangerang', lng: 106.6319, lat: -6.1825, hubType: 'kantor' },
  { id: 'karawaci', name: 'Lippo Karawaci', district: 'Kelapa Dua', city: 'Tangerang', lng: 106.6095, lat: -6.2245, hubType: 'ritel' },
  { id: 'alamsutera', name: 'Alam Sutera', district: 'Pinang', city: 'Tangerang Selatan', lng: 106.6555, lat: -6.2245, hubType: 'ritel' },
  { id: 'bsd', name: 'BSD City / Serpong', district: 'Serpong', city: 'Tangerang Selatan', lng: 106.6635, lat: -6.2985, hubType: 'kantor' },
  { id: 'bintaro', name: 'Bintaro Jaya Sektor 7', district: 'Pondok Aren', city: 'Tangerang Selatan', lng: 106.7265, lat: -6.2775, hubType: 'ritel' },
  { id: 'ciputat', name: 'Ciputat / Pamulang', district: 'Ciputat', city: 'Tangerang Selatan', lng: 106.7485, lat: -6.3145, hubType: 'ritel' },

  // Depok & Bogor
  { id: 'depok', name: 'Margonda Raya / Depok', district: 'Beji', city: 'Depok', lng: 106.8325, lat: -6.3725, hubType: 'stasiun' },
  { id: 'cimanggis', name: 'Cimanggis / Tol Cijago', district: 'Cimanggis', city: 'Depok', lng: 106.8855, lat: -6.3982, hubType: 'gudang' },
  { id: 'cibinong', name: 'Cibinong Industrial Hub', district: 'Cibinong', city: 'Bogor', lng: 106.8542, lat: -6.4852, hubType: 'gudang' },
  { id: 'sentul', name: 'Sentul City / Selatan', district: 'Babakan Madang', city: 'Bogor', lng: 106.8575, lat: -6.5655, hubType: 'kantor' },
  { id: 'bogor', name: 'Kota Bogor / Baranangsiang', district: 'Bogor Timur', city: 'Bogor', lng: 106.8125, lat: -6.6012, hubType: 'stasiun' },

  // Bekasi
  { id: 'harapanindah', name: 'Harapan Indah Bekasi', district: 'Medan Satria', city: 'Bekasi', lng: 106.9762, lat: -6.1852, hubType: 'ritel' },
  { id: 'bekasibarat', name: 'Bekasi Barat / Summarecon', district: 'Bekasi Barat', city: 'Bekasi', lng: 106.9942, lat: -6.2385, hubType: 'ritel' },
  { id: 'bekasitimur', name: 'Bekasi Timur / Bulak Kapal', district: 'Bekasi Timur', city: 'Bekasi', lng: 107.0245, lat: -6.2562, hubType: 'gudang' },
  { id: 'cikarang', name: 'Kawasan Industri Jababeka Cikarang', district: 'Cikarang Utara', city: 'Bekasi', lng: 107.1485, lat: -6.2865, hubType: 'gudang' },
  { id: 'mm2100', name: 'Kawasan Industri MM2100', district: 'Cikarang Barat', city: 'Bekasi', lng: 107.0925, lat: -6.2985, hubType: 'gudang' },
];

const NODE_BY_ID = new Map<string, GraphNode>(JABODETABEK_NODES.map((n) => [n.id, n]));

function makeEdge(
  from: string,
  to: string,
  roadName: string,
  roadClass: RoadClass,
  opts?: {
    tollOnly?: boolean;
    congestion?: number;
    detourFactor?: number;
  }
): GraphEdge {
  const a = NODE_BY_ID.get(from);
  const b = NODE_BY_ID.get(to);
  if (!a || !b) {
    throw new Error(`Invalid graph edge node reference: ${from} -> ${to}`);
  }
  const detour = opts?.detourFactor ?? (roadClass === 'tol' ? 1.1 : 1.22);
  const distanceMeters = Math.round(haversineMeters(a, b) * detour);
  const congestion = opts?.congestion ?? 1;

  const baseSpeeds: Record<RoadClass, [number, number, number]> = {
    tol: [78, 0, 56], // car, motorcycle (disallowed on toll), truck
    arteri: [34, 42, 26],
    kolektor: [26, 35, 20],
    lokal: [20, 28, 16],
    feri: [24, 24, 24],
  };
  const [car, moto, truck] = baseSpeeds[roadClass];

  return {
    from,
    to,
    roadName,
    roadClass,
    distanceMeters,
    speedCarKmh: Math.max(12, Math.round(car / congestion)),
    speedMotoKmh: roadClass === 'tol' ? 0 : Math.max(14, Math.round(moto / (1 + (congestion - 1) * 0.45))),
    speedTruckKmh: Math.max(10, Math.round(truck / congestion)),
    tollOnly: opts?.tollOnly ?? roadClass === 'tol',
    congestionFactor: congestion,
  };
}

export const JABODETABEK_EDGES: GraphEdge[] = [
  // Core Jakarta Pusat Arterials
  makeEdge('monas', 'thamrin', 'Jl. MH Thamrin', 'arteri', { congestion: 1.3 }),
  makeEdge('thamrin', 'senayan', 'Jl. Jend. Sudirman', 'arteri', { congestion: 1.35 }),
  makeEdge('senayan', 'scbd', 'Jl. Jend. Sudirman SCBD', 'arteri', { congestion: 1.3 }),
  makeEdge('scbd', 'blokm', 'Jl. Sisingamangaraja', 'arteri', { congestion: 1.2 }),
  makeEdge('scbd', 'kuningan', 'Jl. Gatot Subroto', 'arteri', { congestion: 1.35 }),
  makeEdge('thamrin', 'kuningan', 'Jl. HR Rasuna Said', 'arteri', { congestion: 1.28 }),
  makeEdge('monas', 'senen', 'Jl. Kwitang / Senen Raya', 'arteri', { congestion: 1.25 }),
  makeEdge('monas', 'kemayoran', 'Jl. Gunung Sahari', 'arteri', { congestion: 1.2 }),
  makeEdge('kemayoran', 'senen', 'Jl. Letjen Suprapto', 'arteri', { congestion: 1.15 }),
  makeEdge('senen', 'cempaka', 'Jl. Letjen Suprapto Timur', 'arteri', { congestion: 1.15 }),
  makeEdge('senen', 'jatinegara', 'Jl. Salemba / Matraman', 'arteri', { congestion: 1.22 }),

  // North & Port Corridors
  makeEdge('kemayoran', 'sunter', 'Jl. HBR Motik', 'arteri', { congestion: 1.1 }),
  makeEdge('sunter', 'priok', 'Jl. Yos Sudarso', 'arteri', { congestion: 1.25 }),
  makeEdge('sunter', 'kelapagading', 'Jl. Boulevard Barat', 'arteri', { congestion: 1.2 }),
  makeEdge('cempaka', 'kelapagading', 'Jl. Perintis Kemerdekaan', 'arteri', { congestion: 1.2 }),
  makeEdge('kelapagading', 'pulogadung', 'Jl. Pegangsaan Dua', 'arteri', { congestion: 1.15 }),
  makeEdge('priok', 'marunda', 'Jl. Cilincing / Tol Akses Priok', 'arteri', { congestion: 1.15 }),
  makeEdge('priok', 'pluit', 'Tol Pelabuhan / Jl. RE Martadinata', 'arteri', { congestion: 1.2 }),
  makeEdge('priok', 'pluit', 'Tol Ir. Wiyoto Wiyono - Pelabuhan', 'tol', { congestion: 1.12 }),
  makeEdge('pluit', 'pik', 'Jl. Pantai Indah Utara', 'arteri', { congestion: 1.1 }),
  makeEdge('pik', 'soetta', 'Tol Prof. Dr. Sedyatmo', 'tol', { congestion: 1.1 }),
  makeEdge('pluit', 'grogol', 'Jl. Latumeten', 'arteri', { congestion: 1.2 }),
  makeEdge('pluit', 'cengkareng', 'Tol Bandara - Ring Road', 'tol', { congestion: 1.12 }),

  // West Jakarta Corridors
  makeEdge('monas', 'tomang', 'Jl. Kyai Caringin / Tomang', 'arteri', { congestion: 1.2 }),
  makeEdge('grogol', 'tomang', 'Jl. S. Parman', 'arteri', { congestion: 1.25 }),
  makeEdge('tomang', 'slipi', 'Jl. S. Parman Selatan', 'arteri', { congestion: 1.25 }),
  makeEdge('slipi', 'senayan', 'Jl. Gatot Subroto Barat', 'arteri', { congestion: 1.3 }),
  makeEdge('grogol', 'cengkareng', 'Jl. Daan Mogot', 'arteri', { congestion: 1.28 }),
  makeEdge('cengkareng', 'kalideres', 'Jl. Daan Mogot Barat', 'arteri', { congestion: 1.2 }),
  makeEdge('cengkareng', 'soetta', 'Jl. Husein Sastranegara', 'arteri', { congestion: 1.1 }),
  makeEdge('tomang', 'kebonjeruk', 'Jl. Panjang / Kebon Jeruk', 'arteri', { congestion: 1.2 }),
  makeEdge('tomang', 'kebonjeruk', 'Tol Jakarta - Tangerang', 'tol', { congestion: 1.1 }),
  makeEdge('kebonjeruk', 'purikembangan', 'Tol Jakarta - Tangerang Barat', 'tol', { congestion: 1.08 }),
  makeEdge('kebonjeruk', 'purikembangan', 'Jl. Meruya Ilir', 'arteri', { congestion: 1.15 }),
  makeEdge('purikembangan', 'cengkareng', 'Tol JORR W1', 'tol', { congestion: 1.08 }),
  makeEdge('purikembangan', 'tangerang', 'Tol Jakarta - Tangerang KM18', 'tol', { congestion: 1.12 }),
  makeEdge('kalideres', 'tangerang', 'Jl. Daan Mogot - Tangerang', 'arteri', { congestion: 1.2 }),

  // South Jakarta Corridors
  makeEdge('slipi', 'kebayoran', 'Jl. Arteri Permata Hijau', 'arteri', { congestion: 1.2 }),
  makeEdge('kebonjeruk', 'kebayoran', 'Jl. Panjang Selatan', 'arteri', { congestion: 1.25 }),
  makeEdge('blokm', 'kebayoran', 'Jl. Kyai Maja', 'arteri', { congestion: 1.2 }),
  makeEdge('blokm', 'pondokindah', 'Jl. Metro Pondok Indah', 'arteri', { congestion: 1.25 }),
  makeEdge('kebayoran', 'pondokindah', 'Jl. Sultan Iskandar Muda', 'arteri', { congestion: 1.22 }),
  makeEdge('pondokindah', 'lebakbulus', 'Jl. RA Kartini', 'arteri', { congestion: 1.2 }),
  makeEdge('lebakbulus', 'simatupang', 'Jl. TB Simatupang Barat', 'arteri', { congestion: 1.25 }),
  makeEdge('lebakbulus', 'simatupang', 'Tol JORR S1', 'tol', { congestion: 1.15 }),
  makeEdge('simatupang', 'pasarminggu', 'Jl. TB Simatupang Timur', 'arteri', { congestion: 1.25 }),
  makeEdge('simatupang', 'pasarminggu', 'Tol JORR S2', 'tol', { congestion: 1.15 }),
  makeEdge('kuningan', 'pancoran', 'Jl. Gatot Subroto Timur', 'arteri', { congestion: 1.32 }),
  makeEdge('senayan', 'pancoran', 'Tol Dalam Kota Semanggi - Pancoran', 'tol', { congestion: 1.2 }),
  makeEdge('pancoran', 'pasarminggu', 'Jl. Raya Pasar Minggu', 'arteri', { congestion: 1.28 }),
  makeEdge('pancoran', 'cawang', 'Jl. MT Haryono', 'arteri', { congestion: 1.35 }),
  makeEdge('pancoran', 'cawang', 'Tol Dalam Kota Pancoran - Cawang', 'tol', { congestion: 1.18 }),
  makeEdge('pasarminggu', 'tmii', 'Tol JORR S3', 'tol', { congestion: 1.1 }),
  makeEdge('pasarminggu', 'depok', 'Jl. Lenteng Agung Raya', 'arteri', { congestion: 1.22 }),
  makeEdge('pondokindah', 'bintaro', 'Jl. RC Veteran / Bintaro', 'arteri', { congestion: 1.15 }),
  makeEdge('lebakbulus', 'ciputat', 'Jl. Ir. H. Juanda Ciputat', 'arteri', { congestion: 1.25 }),
  makeEdge('purikembangan', 'bintaro', 'Tol JORR W2', 'tol', { congestion: 1.05 }),
  makeEdge('bintaro', 'lebakbulus', 'Tol JORR S0', 'tol', { congestion: 1.08 }),

  // East Jakarta Corridors
  makeEdge('cempaka', 'rawamangun', 'Jl. Jenderal Ahmad Yani', 'arteri', { congestion: 1.2 }),
  makeEdge('cempaka', 'sunter', 'Tol Wiyoto Wiyono Cempaka', 'tol', { congestion: 1.12 }),
  makeEdge('rawamangun', 'pulogadung', 'Jl. Pemuda / Pulo Gadung', 'arteri', { congestion: 1.18 }),
  makeEdge('rawamangun', 'jatinegara', 'Jl. Bekasi Timur Raya', 'arteri', { congestion: 1.18 }),
  makeEdge('jatinegara', 'cawang', 'Jl. DI Panjaitan', 'arteri', { congestion: 1.2 }),
  makeEdge('jatinegara', 'cawang', 'Tol Wiyoto Wiyono Selatan', 'tol', { congestion: 1.12 }),
  makeEdge('rawamangun', 'cawang', 'Tol Wiyoto Wiyono Timur', 'tol', { congestion: 1.12 }),
  makeEdge('cawang', 'halim', 'Jl. Raya Halim Perdanakusuma', 'arteri', { congestion: 1.15 }),
  makeEdge('cawang', 'tmii', 'Tol Jagorawi Cawang - TMII', 'tol', { congestion: 1.08 }),
  makeEdge('halim', 'tmii', 'Jl. Raya Pondok Gede', 'arteri', { congestion: 1.2 }),
  makeEdge('tmii', 'cibubur', 'Tol Jagorawi TMII - Cibubur', 'tol', { congestion: 1.06 }),
  makeEdge('tmii', 'cibubur', 'Jl. Raya Bogor - Cibubur', 'arteri', { congestion: 1.2 }),
  makeEdge('pulogadung', 'cakung', 'Jl. Raya Bekasi Cakung', 'arteri', { congestion: 1.25 }),
  makeEdge('cakung', 'marunda', 'Tol Akses Marunda - Cilincing', 'tol', { congestion: 1.05 }),
  makeEdge('cakung', 'harapanindah', 'Jl. Raya Bekasi Timur', 'arteri', { congestion: 1.18 }),
  makeEdge('cakung', 'bekasibarat', 'Tol JORR E2 - Bintara', 'tol', { congestion: 1.08 }),
  makeEdge('tmii', 'cakung', 'Tol JORR E1 - Cikunir', 'tol', { congestion: 1.08 }),

  // Tangerang & Tangerang Selatan
  makeEdge('tangerang', 'alamsutera', 'Jl. MH Thamrin Tangerang', 'arteri', { congestion: 1.15 }),
  makeEdge('tangerang', 'karawaci', 'Jl. Imam Bonjol / Karawaci', 'arteri', { congestion: 1.18 }),
  makeEdge('alamsutera', 'karawaci', 'Tol Jakarta - Tangerang KM25', 'tol', { congestion: 1.05 }),
  makeEdge('alamsutera', 'bsd', 'Jl. Raya Serpong', 'arteri', { congestion: 1.18 }),
  makeEdge('karawaci', 'bsd', 'Jl. Boulevard Gading Serpong', 'arteri', { congestion: 1.12 }),
  makeEdge('bsd', 'bintaro', 'Tol Pondok Aren - Serpong', 'tol', { congestion: 1.04 }),
  makeEdge('bsd', 'ciputat', 'Jl. Ciater / Pamulang', 'arteri', { congestion: 1.18 }),
  makeEdge('bintaro', 'ciputat', 'Jl. WR Supratman', 'arteri', { congestion: 1.15 }),
  makeEdge('soetta', 'tangerang', 'Jl. Garuda / Pembangunan', 'arteri', { congestion: 1.12 }),
  makeEdge('soetta', 'purikembangan', 'Tol JORR 2 Benda - Kunciran', 'tol', { congestion: 1.04 }),
  makeEdge('alamsutera', 'purikembangan', 'Tol Kunciran - Puri', 'tol', { congestion: 1.06 }),

  // Depok & Bogor
  makeEdge('ciputat', 'depok', 'Jl. Sawangan / Margonda', 'arteri', { congestion: 1.22 }),
  makeEdge('depok', 'cimanggis', 'Tol Cijago Margonda - Cimanggis', 'tol', { congestion: 1.05 }),
  makeEdge('depok', 'cimanggis', 'Jl. Juanda Depok', 'arteri', { congestion: 1.18 }),
  makeEdge('cibubur', 'cimanggis', 'Tol Jagorawi Cibubur - Cimanggis', 'tol', { congestion: 1.04 }),
  makeEdge('cimanggis', 'cibinong', 'Tol Jagorawi - Citeureup', 'tol', { congestion: 1.04 }),
  makeEdge('depok', 'cibinong', 'Jl. Raya Bogor - Cibinong', 'arteri', { congestion: 1.22 }),
  makeEdge('cibinong', 'sentul', 'Tol Jagorawi - Sentul', 'tol', { congestion: 1.03 }),
  makeEdge('cibinong', 'sentul', 'Jl. Raya Jakarta - Bogor', 'arteri', { congestion: 1.15 }),
  makeEdge('sentul', 'bogor', 'Tol Jagorawi - Baranangsiang', 'tol', { congestion: 1.04 }),
  makeEdge('sentul', 'bogor', 'Jl. Pajajaran Bogor', 'arteri', { congestion: 1.12 }),

  // Bekasi & Industrial Belt
  makeEdge('halim', 'bekasibarat', 'Tol Jakarta - Cikampek Barat', 'tol', { congestion: 1.12 }),
  makeEdge('cawang', 'bekasibarat', 'Jl. Kalimalang Raya', 'arteri', { congestion: 1.22 }),
  makeEdge('harapanindah', 'bekasibarat', 'Jl. Jend. Sudirman Bekasi', 'arteri', { congestion: 1.18 }),
  makeEdge('bekasibarat', 'bekasitimur', 'Tol Jakarta - Cikampek KM16', 'tol', { congestion: 1.08 }),
  makeEdge('bekasibarat', 'bekasitimur', 'Jl. Ir. H. Juanda Bekasi', 'arteri', { congestion: 1.22 }),
  makeEdge('bekasitimur', 'mm2100', 'Tol Jakarta - Cikampek KM24', 'tol', { congestion: 1.06 }),
  makeEdge('bekasitimur', 'mm2100', 'Jl. Inspeksi Kalimalang Timur', 'arteri', { congestion: 1.18 }),
  makeEdge('mm2100', 'cikarang', 'Tol Jakarta - Cikampek KM30', 'tol', { congestion: 1.05 }),
  makeEdge('mm2100', 'cikarang', 'Jl. Teuku Umar Cikarang', 'arteri', { congestion: 1.15 }),
  makeEdge('marunda', 'harapanindah', 'Jl. Tarumajaya Bekasi', 'arteri', { congestion: 1.15 }),
];

export const SEED_POIS: PoiItem[] = [
  { id: 'poi-01', name: 'Pelabuhan Tanjung Priok Terminal 3', address: 'Jl. Raya Pelabuhan No. 9, Tanjung Priok', district: 'Tanjung Priok', city: 'Jakarta Utara', category: 'pelabuhan', lng: 106.8832, lat: -6.1045, postalCode: '14310' },
  { id: 'poi-02', name: 'Bandara Soekarno-Hatta Cargo Village', address: 'Area Kargo Terminal 4, Pajang', district: 'Benda', city: 'Tangerang', category: 'bandara', lng: 106.6558, lat: -6.1256, postalCode: '15126' },
  { id: 'poi-03', name: 'Bandara Halim Perdanakusuma', address: 'Jl. Halim Perdanakusuma', district: 'Makasar', city: 'Jakarta Timur', category: 'bandara', lng: 106.8902, lat: -6.2665, postalCode: '13610' },
  { id: 'poi-04', name: 'Hub Distribusi Cakung Logistics Park', address: 'Jl. Raya Cakung Cilincing KM 4', district: 'Cakung', city: 'Jakarta Timur', category: 'gudang', lng: 106.9535, lat: -6.1825, postalCode: '13910' },
  { id: 'poi-05', name: 'Kawasan Berikat Nusantara Marunda', address: 'Jl. Cakung Cilincing Raya, Marunda', district: 'Cilincing', city: 'Jakarta Utara', category: 'gudang', lng: 106.9562, lat: -6.1128, postalCode: '14150' },
  { id: 'poi-06', name: 'Kawasan Industri Pulo Gadung (JIEP)', address: 'Jl. Pulo Kambing II No. 1', district: 'Pulo Gadung', city: 'Jakarta Timur', category: 'gudang', lng: 106.9122, lat: -6.1912, postalCode: '13930' },
  { id: 'poi-07', name: 'Depot Sunter Jaya Otomotif', address: 'Jl. Yos Sudarso Kav. 85', district: 'Tanjung Priok', city: 'Jakarta Utara', category: 'gudang', lng: 106.8673, lat: -6.1398, postalCode: '14350' },
  { id: 'poi-08', name: 'Gudang Ritel MM2100 Cikarang Barat', address: 'Jl. Kalimantan Blok E', district: 'Cikarang Barat', city: 'Bekasi', category: 'gudang', lng: 107.0925, lat: -6.2985, postalCode: '17530' },
  { id: 'poi-09', name: 'Jababeka Logistics Center Cikarang', address: 'Jl. Jababeka Raya Blok F', district: 'Cikarang Utara', city: 'Bekasi', category: 'gudang', lng: 107.1485, lat: -6.2865, postalCode: '17530' },
  { id: 'poi-10', name: 'Stasiun Gambir & Monas', address: 'Jl. Medan Merdeka Timur No. 1', district: 'Gambir', city: 'Jakarta Pusat', category: 'stasiun', lng: 106.8272, lat: -6.1754, postalCode: '10110' },
  { id: 'poi-11', name: 'Plaza Indonesia & Bundaran HI', address: 'Jl. MH Thamrin No. 28-30', district: 'Menteng', city: 'Jakarta Pusat', category: 'ritel', lng: 106.8230, lat: -6.1944, postalCode: '10350' },
  { id: 'poi-12', name: 'Pacific Place SCBD', address: 'Jl. Jend. Sudirman Kav. 52-53', district: 'Kebayoran Baru', city: 'Jakarta Selatan', category: 'kantor', lng: 106.8091, lat: -6.2255, postalCode: '12190' },
  { id: 'poi-13', name: 'Menara Kuningan & Mega Kuningan', address: 'Jl. HR Rasuna Said Blok X-7', district: 'Setiabudi', city: 'Jakarta Selatan', category: 'kantor', lng: 106.8275, lat: -6.2286, postalCode: '12940' },
  { id: 'poi-14', name: 'Blok M Plaza & Terminal', address: 'Jl. Bulungan No. 76', district: 'Kebayoran Baru', city: 'Jakarta Selatan', category: 'ritel', lng: 106.7986, lat: -6.2442, postalCode: '12130' },
  { id: 'poi-15', name: 'Pondok Indah Mall 3', address: 'Jl. Metro Pondok Indah Kav. IV', district: 'Kebayoran Lama', city: 'Jakarta Selatan', category: 'ritel', lng: 106.7834, lat: -6.2652, postalCode: '12310' },
  { id: 'poi-16', name: 'Stasiun MRT Lebak Bulus', address: 'Jl. RA Kartini No. 1', district: 'Cilandak', city: 'Jakarta Selatan', category: 'stasiun', lng: 106.7745, lat: -6.2892, postalCode: '12440' },
  { id: 'poi-17', name: 'Menara TB Simatupang', address: 'Jl. TB Simatupang Kav. 10', district: 'Cilandak', city: 'Jakarta Selatan', category: 'kantor', lng: 106.8045, lat: -6.2921, postalCode: '12430' },
  { id: 'poi-18', name: 'Stasiun Pasar Minggu', address: 'Jl. Raya Pasar Minggu No. 1', district: 'Pasar Minggu', city: 'Jakarta Selatan', category: 'stasiun', lng: 106.8446, lat: -6.2842, postalCode: '12520' },
  { id: 'poi-19', name: 'Mall Kelapa Gading 3', address: 'Jl. Boulevard Raya Blok M', district: 'Kelapa Gading', city: 'Jakarta Utara', category: 'ritel', lng: 106.9062, lat: -6.1585, postalCode: '14240' },
  { id: 'poi-20', name: 'Central Park Mall Grogol', address: 'Jl. Letjen S. Parman Kav. 28', district: 'Grogol Petamburan', city: 'Jakarta Barat', category: 'ritel', lng: 106.7885, lat: -6.1670, postalCode: '11470' },
  { id: 'poi-21', name: 'Puri Indah Mall Kembangan', address: 'Jl. Puri Agung, Kembangan Selatan', district: 'Kembangan', city: 'Jakarta Barat', category: 'ritel', lng: 106.7365, lat: -6.1872, postalCode: '11610' },
  { id: 'poi-22', name: 'RS Siloam Kebon Jeruk', address: 'Jl. Perjuangan No. 8', district: 'Kebon Jeruk', city: 'Jakarta Barat', category: 'rumah_sakit', lng: 106.7681, lat: -6.1912, postalCode: '11530' },
  { id: 'poi-23', name: 'RSUP Persahabatan Rawamangun', address: 'Jl. Persahabatan Raya No. 1', district: 'Pulo Gadung', city: 'Jakarta Timur', category: 'rumah_sakit', lng: 106.8855, lat: -6.1955, postalCode: '13230' },
  { id: 'poi-24', name: 'RS Islam Cempaka Putih', address: 'Jl. Cempaka Putih Tengah I', district: 'Cempaka Putih', city: 'Jakarta Pusat', category: 'rumah_sakit', lng: 106.8722, lat: -6.1731, postalCode: '10510' },
  { id: 'poi-25', name: 'Terminal Kargo Cengkareng Barat', address: 'Jl. Daan Mogot KM 12', district: 'Cengkareng', city: 'Jakarta Barat', category: 'gudang', lng: 106.7275, lat: -6.1482, postalCode: '11730' },
  { id: 'poi-26', name: 'Summarecon Mall Bekasi', address: 'Jl. Boulevard Ahmad Yani Blok M', district: 'Bekasi Barat', city: 'Bekasi', category: 'ritel', lng: 106.9942, lat: -6.2385, postalCode: '17142' },
  { id: 'poi-27', name: 'Depot Harapan Indah Bekasi', address: 'Jl. Harapan Indah Boulevard', district: 'Medan Satria', city: 'Bekasi', category: 'gudang', lng: 106.9762, lat: -6.1852, postalCode: '17132' },
  { id: 'poi-28', name: 'SPBU Pertamina Bekasi Timur', address: 'Jl. Ir. H. Juanda No. 190', district: 'Bekasi Timur', city: 'Bekasi', category: 'spbu', lng: 107.0245, lat: -6.2562, postalCode: '17113' },
  { id: 'poi-29', name: 'ICE BSD City & Office Park', address: 'Jl. BSD Grand Boulevard Raya', district: 'Serpong', city: 'Tangerang Selatan', category: 'kantor', lng: 106.6635, lat: -6.2985, postalCode: '15339' },
  { id: 'poi-30', name: 'Bintaro Jaya Xchange Mall', address: 'Jl. Sektor VII Boulevard Bintaro', district: 'Pondok Aren', city: 'Tangerang Selatan', category: 'ritel', lng: 106.7265, lat: -6.2775, postalCode: '15227' },
  { id: 'poi-31', name: 'Mall @ Alam Sutera', address: 'Jl. Jalur Sutera Barat Kav. 16', district: 'Pinang', city: 'Tangerang Selatan', category: 'ritel', lng: 106.6555, lat: -6.2245, postalCode: '15143' },
  { id: 'poi-32', name: 'Supermal Karawaci', address: 'Jl. Boulevard Diponegoro No. 105', district: 'Kelapa Dua', city: 'Tangerang', category: 'ritel', lng: 106.6095, lat: -6.2245, postalCode: '15810' },
  { id: 'poi-33', name: 'Tangcity Business Center', address: 'Jl. Jend. Sudirman No. 1', district: 'Tangerang', city: 'Tangerang', category: 'kantor', lng: 106.6319, lat: -6.1825, postalCode: '15118' },
  { id: 'poi-34', name: 'Margo City Depok', address: 'Jl. Margonda Raya No. 358', district: 'Beji', city: 'Depok', category: 'ritel', lng: 106.8325, lat: -6.3725, postalCode: '16423' },
  { id: 'poi-35', name: 'Cibubur Junction Hub', address: 'Jl. Jambore No. 1', district: 'Ciracas', city: 'Jakarta Timur', category: 'ritel', lng: 106.8925, lat: -6.3712, postalCode: '13720' },
  { id: 'poi-36', name: 'Gudang Farmasi Cimanggis', address: 'Jl. Raya Bogor KM 31', district: 'Cimanggis', city: 'Depok', category: 'gudang', lng: 106.8855, lat: -6.3982, postalCode: '16452' },
  { id: 'poi-37', name: 'Kawasan Industri Cibinong', address: 'Jl. Mayor Oking Jayaatmaja', district: 'Cibinong', city: 'Bogor', category: 'gudang', lng: 106.8542, lat: -6.4852, postalCode: '16918' },
  { id: 'poi-38', name: 'Sentul International Convention Center', address: 'Jl. Jend. Sudirman No. 1 Sentul', district: 'Babakan Madang', city: 'Bogor', category: 'kantor', lng: 106.8575, lat: -6.5655, postalCode: '16810' },
  { id: 'poi-39', name: 'Botani Square & Terminal Baranangsiang', address: 'Jl. Raya Pajajaran No. 40', district: 'Bogor Timur', city: 'Bogor', category: 'stasiun', lng: 106.8125, lat: -6.6012, postalCode: '16127' },
  { id: 'poi-40', name: 'Stasiun Senen Pusat', address: 'Jl. Pasar Senen No. 14', district: 'Senen', city: 'Jakarta Pusat', category: 'stasiun', lng: 106.8442, lat: -6.1762, postalCode: '10410' },
  { id: 'poi-41', name: 'SPBU Pertamina Pluit', address: 'Jl. Pluit Selatan Raya No. 2', district: 'Penjaringan', city: 'Jakarta Utara', category: 'spbu', lng: 106.7912, lat: -6.1205, postalCode: '14450' },
  { id: 'poi-42', name: 'PIK Avenue Ritel Hub', address: 'Jl. Pantai Indah Kapuk Boulevard', district: 'Penjaringan', city: 'Jakarta Utara', category: 'ritel', lng: 106.7418, lat: -6.1095, postalCode: '14470' },
  { id: 'poi-43', name: 'SPBU Pertamina Slipi', address: 'Jl. Letjen S. Parman Kav. 66', district: 'Palmerah', city: 'Jakarta Barat', category: 'spbu', lng: 106.7985, lat: -6.2012, postalCode: '11410' },
  { id: 'poi-44', name: 'Stasiun Jatinegara', address: 'Jl. Bekasi Barat Raya', district: 'Jatinegara', city: 'Jakarta Timur', category: 'stasiun', lng: 106.8705, lat: -6.2152, postalCode: '13310' },
  { id: 'poi-45', name: 'SPBU Pertamina Pancoran', address: 'Jl. MT Haryono No. 18', district: 'Pancoran', city: 'Jakarta Selatan', category: 'spbu', lng: 106.8425, lat: -6.2432, postalCode: '12780' },
  { id: 'poi-46', name: 'SPBU Pertamina Ciputat', address: 'Jl. RE Martadinata No. 45', district: 'Ciputat', city: 'Tangerang Selatan', category: 'spbu', lng: 106.7485, lat: -6.3145, postalCode: '15411' },
  { id: 'poi-47', name: 'Terminal Kalideres Hub Barat', address: 'Jl. Daan Mogot KM 16', district: 'Kalideres', city: 'Jakarta Barat', category: 'stasiun', lng: 106.7052, lat: -6.1538, postalCode: '11840' },
  { id: 'poi-48', name: 'Terminal Kampung Rambutan', address: 'Jl. TB Simatupang Timur', district: 'Cipayung', city: 'Jakarta Timur', category: 'stasiun', lng: 106.8852, lat: -6.3082, postalCode: '13830' },
];

export const SEED_LAYERS: CustomLayer[] = [
  {
    id: 'layer-zona-prioritas',
    name: 'Zona Distribusi Jabodetabek',
    description: 'Poligon area cakupan SLA pengiriman same-day logistik dalam kota.',
    color: '#0F766E',
    geometryType: 'Polygon',
    featureCount: 3,
    visible: true,
    createdAt: '2026-12-20T08:00:00.000Z',
    source: 'seed',
    data: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Zona Inti DKI Jakarta', sla: '2 jam', armada: 18 },
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [106.725, -6.11],
              [106.955, -6.11],
              [106.955, -6.295],
              [106.725, -6.295],
              [106.725, -6.11],
            ]],
          },
        },
        {
          type: 'Feature',
          properties: { name: 'Zona Industri Timur (Bekasi-Cikarang)', sla: '4 jam', armada: 12 },
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [106.955, -6.17],
              [107.175, -6.17],
              [107.175, -6.33],
              [106.955, -6.33],
              [106.955, -6.17],
            ]],
          },
        },
        {
          type: 'Feature',
          properties: { name: 'Zona Barat (Tangerang-BSD)', sla: '4 jam', armada: 10 },
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [106.59, -6.12],
              [106.735, -6.12],
              [106.735, -6.32],
              [106.59, -6.32],
              [106.59, -6.12],
            ]],
          },
        },
      ],
    },
  },
  {
    id: 'layer-hub-gudang',
    name: 'Hub Gudang & Pelabuhan',
    description: 'Titik simpul utama logistik dan kargo Jabodetabek.',
    color: '#0369A1',
    geometryType: 'Point',
    featureCount: 9,
    visible: true,
    createdAt: '2026-12-21T09:30:00.000Z',
    source: 'seed',
    data: {
      type: 'FeatureCollection',
      features: SEED_POIS.filter((p) =>
        ['pelabuhan', 'bandara', 'gudang'].includes(p.category)
      ).map((p) => ({
        type: 'Feature',
        properties: { id: p.id, name: p.name, category: p.category, city: p.city },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      })),
    },
  },
];

export const LOGISTICS_PRESETS: LogisticsPreset[] = [
  {
    id: 'preset-ritel-jaksel',
    name: 'Distribusi Ritel Jakarta',
    description: 'Pengiriman dari DC Cakung ke pusat ritel Jakarta Pusat, Selatan, dan Barat.',
    profile: 'car',
    vehicles: 2,
    depot: { id: 'dep-1', label: 'DC Cakung Logistics Park', lng: 106.9535, lat: -6.1825, demandKg: 0 },
    stops: [
      { id: 'st-1', label: 'Plaza Indonesia Thamrin', lng: 106.8230, lat: -6.1944, demandKg: 140 },
      { id: 'st-2', label: 'Pacific Place SCBD', lng: 106.8091, lat: -6.2255, demandKg: 180 },
      { id: 'st-3', label: 'Blok M Plaza', lng: 106.7986, lat: -6.2442, demandKg: 110 },
      { id: 'st-4', label: 'Pondok Indah Mall 3', lng: 106.7834, lat: -6.2652, demandKg: 160 },
      { id: 'st-5', label: 'Central Park Grogol', lng: 106.7885, lat: -6.1670, demandKg: 150 },
      { id: 'st-6', label: 'Mall Kelapa Gading 3', lng: 106.9062, lat: -6.1585, demandKg: 130 },
    ],
  },
  {
    id: 'preset-port-industrial',
    name: 'Koridor Pelabuhan - Cikarang',
    description: 'Simulasi angkutan truk kontainer dari Tanjung Priok ke kawasan industri timur.',
    profile: 'truck',
    vehicles: 2,
    depot: { id: 'dep-2', label: 'Pelabuhan Tanjung Priok', lng: 106.8832, lat: -6.1045, demandKg: 0 },
    stops: [
      { id: 'st-11', label: 'KBN Marunda', lng: 106.9562, lat: -6.1128, demandKg: 1200 },
      { id: 'st-12', label: 'KIP Pulo Gadung', lng: 106.9122, lat: -6.1912, demandKg: 950 },
      { id: 'st-13', label: 'Harapan Indah Bekasi', lng: 106.9762, lat: -6.1852, demandKg: 800 },
      { id: 'st-14', label: 'Summarecon Bekasi', lng: 106.9942, lat: -6.2385, demandKg: 650 },
      { id: 'st-15', label: 'MM2100 Cikarang Barat', lng: 107.0925, lat: -6.2985, demandKg: 1500 },
      { id: 'st-16', label: 'Jababeka Cikarang Utara', lng: 107.1485, lat: -6.2865, demandKg: 1400 },
    ],
  },
  {
    id: 'preset-bodebek',
    name: 'Last-Mile Bodebek & Tangsel',
    description: 'Distribusi kurir cepat dari Bandara Halim menuju Depok, Bogor, dan BSD City.',
    profile: 'motorcycle',
    vehicles: 3,
    depot: { id: 'dep-3', label: 'Hub Halim Perdanakusuma', lng: 106.8902, lat: -6.2665, demandKg: 0 },
    stops: [
      { id: 'st-21', label: 'Margo City Depok', lng: 106.8325, lat: -6.3725, demandKg: 12 },
      { id: 'st-22', label: 'Cibubur Junction', lng: 106.8925, lat: -6.3712, demandKg: 9 },
      { id: 'st-23', label: 'Gudang Farmasi Cimanggis', lng: 106.8855, lat: -6.3982, demandKg: 15 },
      { id: 'st-24', label: 'Cibinong Industrial', lng: 106.8542, lat: -6.4852, demandKg: 18 },
      { id: 'st-25', label: 'Botani Square Bogor', lng: 106.8125, lat: -6.6012, demandKg: 11 },
      { id: 'st-26', label: 'Bintaro Jaya Xchange', lng: 106.7265, lat: -6.2775, demandKg: 10 },
      { id: 'st-27', label: 'ICE BSD City', lng: 106.6635, lat: -6.2985, demandKg: 14 },
    ],
  },
];
