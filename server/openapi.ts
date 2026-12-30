export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'AndalasGeo API',
    version: '1.0.0',
    description:
      'REST API untuk mesin routing, matrix jarak/durasi, optimasi rute multi-armada (VRP/TSP), forward/reverse geocoding, address autocomplete, POI search PostGIS, manajemen custom GeoJSON layer, dan monitoring Prometheus pada jaringan Jabodetabek/Indonesia.',
    contact: {
      name: 'Tim Platform AndalasGeo',
    },
  },
  servers: [
    { url: '/api/v1', description: 'Server Aktif (Mode Demo / Produksi)' },
  ],
  tags: [
    { name: 'Routing', description: 'Kalkulasi rute tercepat A* dengan profil kendaraan' },
    { name: 'Matrix & Optimasi', description: 'Matriks N×M jarak/waktu dan solver VRP 2-opt' },
    { name: 'Geocode & POI', description: 'Forward/reverse geocode, autocomplete, dan radius POI' },
    { name: 'Layer GeoJSON', description: 'Import, toggle, ekspor, dan hapus custom layer' },
    { name: 'Observability', description: 'Analitik, monitoring real-time, event bus, Prometheus' },
  ],
  paths: {
    '/route': {
      post: {
        tags: ['Routing'],
        summary: 'Hitung rute tercepat antar waypoint',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                waypoints: [
                  { lng: 106.8272, lat: -6.1754 },
                  { lng: 106.9535, lat: -6.1825 },
                ],
                profile: 'car',
                avoidTolls: false,
              },
            },
          },
        },
        responses: {
          '200': { description: 'Rute berhasil dihitung beserta geometri LineString dan instruksi belokan' },
          '400': { description: 'Payload koordinat atau profil tidak valid' },
        },
      },
    },
    '/matrix': {
      post: {
        tags: ['Matrix & Optimasi'],
        summary: 'Hitung matriks jarak (meter) dan durasi (detik) N×M',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                labels: ['Tanjung Priok', 'Monas', 'SCBD', 'DC Cakung'],
                locations: [
                  { lng: 106.8832, lat: -6.1045 },
                  { lng: 106.8272, lat: -6.1754 },
                  { lng: 106.8091, lat: -6.2255 },
                  { lng: 106.9535, lat: -6.1825 },
                ],
                profile: 'truck',
              },
            },
          },
        },
        responses: { '200': { description: 'Matriks jarak dan durasi berhasil dihitung' } },
      },
    },
    '/optimize': {
      post: {
        tags: ['Matrix & Optimasi'],
        summary: 'Optimasi urutan pengiriman multi-armada (Angular Sweep + NN + 2-opt)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                depot: { id: 'dep', label: 'DC Cakung', lng: 106.9535, lat: -6.1825 },
                stops: [
                  { id: 's1', label: 'Thamrin', lng: 106.823, lat: -6.1944, demandKg: 140 },
                  { id: 's2', label: 'SCBD', lng: 106.8091, lat: -6.2255, demandKg: 180 },
                  { id: 's3', label: 'Kelapa Gading', lng: 106.9062, lat: -6.1585, demandKg: 130 },
                ],
                vehicles: 2,
                profile: 'car',
                roundTrip: true,
              },
            },
          },
        },
        responses: { '200': { description: 'Rute optimal per armada dan persentase penghematan jarak' } },
      },
    },
    '/autocomplete': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Autocomplete alamat & POI Jabodetabek',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'sudirman' },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer' }, example: 6 },
        ],
        responses: { '200': { description: 'Daftar saran alamat terurut berdasarkan relevansi' } },
      },
    },
    '/geocode': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Forward geocode teks alamat menjadi koordinat WGS84',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'Tanjung Priok' },
        ],
        responses: {
          '200': { description: 'Koordinat dan metadata lokasi ditemukan' },
          '404': { description: 'Alamat tidak ditemukan' },
        },
      },
    },
    '/reverse': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Reverse geocode koordinat lat/lng ke alamat terdekat',
        parameters: [
          { name: 'lng', in: 'query', required: true, schema: { type: 'number' }, example: 106.8272 },
          { name: 'lat', in: 'query', required: true, schema: { type: 'number' }, example: -6.1754 },
        ],
        responses: { '200': { description: 'Informasi alamat & POI terdekat' } },
      },
    },
    '/pois': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Pencarian POI berdasarkan kategori, kota, atau radius (PostGIS ST_DWithin parity)',
        parameters: [
          { name: 'q', in: 'query', required: false, schema: { type: 'string' }, example: 'gudang' },
          { name: 'category', in: 'query', required: false, schema: { type: 'string' }, example: 'gudang' },
          { name: 'city', in: 'query', required: false, schema: { type: 'string' }, example: 'Bekasi' },
          { name: 'lng', in: 'query', required: false, schema: { type: 'number' } },
          { name: 'lat', in: 'query', required: false, schema: { type: 'number' } },
          { name: 'radius', in: 'query', required: false, schema: { type: 'number' }, example: 10000 },
        ],
        responses: { '200': { description: 'Daftar POI yang sesuai filter' } },
      },
    },
    '/layers': {
      get: {
        tags: ['Layer GeoJSON'],
        summary: 'Daftar seluruh custom GeoJSON layer',
        responses: { '200': { description: 'Array custom layer' } },
      },
    },
    '/layers/import': {
      post: {
        tags: ['Layer GeoJSON'],
        summary: 'Import custom layer dalam format GeoJSON FeatureCollection',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                name: 'Titik Pelanggan Baru',
                description: 'Impor batch harian',
                color: '#0369A1',
                data: {
                  type: 'FeatureCollection',
                  features: [
                    {
                      type: 'Feature',
                      properties: { name: 'Toko A' },
                      geometry: { type: 'Point', coordinates: [106.845, -6.208] },
                    },
                  ],
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Layer berhasil disimpan dan divalidasi' } },
      },
    },
    '/analytics': {
      get: {
        tags: ['Observability'],
        summary: 'Ringkasan analitik penggunaan routing, optimasi, dan distribusi POI',
        responses: { '200': { description: 'Snapshot analitik JSON' } },
      },
    },
    '/metrics/snapshot': {
      get: {
        tags: ['Observability'],
        summary: 'Snapshot metrik real-time CPU, memori, latensi, dan cache',
        responses: { '200': { description: 'Snapshot monitoring JSON' } },
      },
    },
    '/events': {
      get: {
        tags: ['Observability'],
        summary: 'Log event-driven terbaru dari seluruh microservice',
        responses: { '200': { description: 'Array event terbaru' } },
      },
    },
    '/config/basemap': {
      get: {
        tags: ['Observability'],
        summary: 'Konfigurasi aktif sumber basemap PMTiles dan dataset indonesia.osm.pbf',
        responses: { '200': { description: 'Objek konfigurasi basemap' } },
      },
    },
  },
};
