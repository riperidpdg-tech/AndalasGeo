#!/usr/bin/env bash
set -euo pipefail

# Konversi indonesia.osm.pbf -> indonesia.pmtiles menggunakan Planetiler
# Prasyarat: Docker atau Java 21+ dengan RAM minimal 8 GB

DATA_DIR="${1:-./data}"
PBF_FILE="${DATA_DIR}/indonesia.osm.pbf"
OUT_FILE="${DATA_DIR}/indonesia.pmtiles"

mkdir -p "${DATA_DIR}"

if [ ! -f "${PBF_FILE}" ]; then
  echo "File ${PBF_FILE} belum ditemukan."
  echo "Unduh terlebih dahulu dari Geofabrik:"
  echo "  curl -L -o ${PBF_FILE} https://download.geofabrik.de/asia/indonesia-latest.osm.pbf"
  exit 1
fi

echo "Memulai konversi ${PBF_FILE} -> ${OUT_FILE} ..."
docker run --rm \
  -e JAVA_TOOL_OPTIONS="-Xmx6g" \
  -v "$(pwd)/${DATA_DIR}:/data" \
  ghcr.io/onthegomap/planetiler:latest \
  --osm-path=/data/indonesia.osm.pbf \
  --output=/data/indonesia.pmtiles \
  --force

echo "Selesai! File vektor tersedia di ${OUT_FILE}"
