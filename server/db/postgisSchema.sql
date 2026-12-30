-- AndalasGeo Production PostGIS Schema
-- Run against PostgreSQL 16+ with PostGIS 3.4+ enabled

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS pois (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('gudang', 'pelabuhan', 'bandara', 'ritel', 'spbu', 'rumah_sakit', 'stasiun', 'kantor')
  ),
  postal_code TEXT,
  geom geometry(Point, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pois_geom_gist ON pois USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pois_name_trgm ON pois USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_pois_category ON pois (category);
CREATE INDEX IF NOT EXISTS idx_pois_city ON pois (city);

CREATE TABLE IF NOT EXISTS custom_layers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color CHAR(7) NOT NULL DEFAULT '#0F766E',
  geometry_type TEXT NOT NULL,
  feature_count INTEGER NOT NULL DEFAULT 0,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'import',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_layer_features (
  id BIGSERIAL PRIMARY KEY,
  layer_id TEXT NOT NULL REFERENCES custom_layers(id) ON DELETE CASCADE,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(Geometry, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_layer_features_geom_gist ON custom_layer_features USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_layer_features_layer_id ON custom_layer_features (layer_id);

-- Example parameterized PostGIS radius search query:
-- SELECT id, name, address, district, city, category, postal_code,
--        ST_X(geom) AS lng, ST_Y(geom) AS lat,
--        ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_meters
-- FROM pois
-- WHERE ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
-- ORDER BY distance_meters ASC
-- LIMIT $4;
