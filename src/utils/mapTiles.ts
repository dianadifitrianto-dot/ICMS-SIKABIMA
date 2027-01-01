import L from 'leaflet';
import type { MapStyle } from '../types/attendance';

export interface TileLayerConfig {
  url: string;
  overlayUrl?: string;
  labelsUrl?: string;
  attribution: string;
  subdomains?: string;
  maxZoom: number;
  label: string;
  className?: string;
}

export const TILE_LAYERS: Record<MapStyle, TileLayerConfig> = {
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    subdomains: 'abc',
    maxZoom: 19,
    label: 'Jalan',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
    labelsUrl:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
    label: 'Satelit',
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 20,
    label: 'Gelap',
    className: 'sikabima-dark-tiles',
  },
};

export const MAP_STYLE_ORDER: MapStyle[] = ['street', 'satellite', 'dark'];

/**
 * Safely creates a Leaflet tile layer group for the requested style.
 * Crucially omits `subdomains` when a tile URL does not use `{s}` so Leaflet
 * never overwrites its default with `undefined` (which crashes `_getSubdomain`).
 * Also attaches a `tileerror` listener to gracefully fall back to street tiles
 * when a network/firewall blocks a specific tile provider.
 */
export function createBaseTileLayer(
  style: MapStyle,
  onTileFallback?: (failedStyle: MapStyle) => void
): L.LayerGroup {
  const cfg = TILE_LAYERS[style] || TILE_LAYERS.street;
  const group = L.layerGroup();

  const baseOptions: L.TileLayerOptions = {
    attribution: cfg.attribution,
    maxZoom: cfg.maxZoom,
  };
  if (cfg.subdomains && cfg.url.includes('{s}')) {
    baseOptions.subdomains = cfg.subdomains;
  }
  if (cfg.className) {
    baseOptions.className = cfg.className;
  }

  const baseLayer = L.tileLayer(cfg.url, baseOptions);

  let errorCount = 0;
  let loadedCount = 0;
  let didFallback = false;

  baseLayer.on('tileload', () => {
    loadedCount += 1;
  });

  baseLayer.on('tileerror', () => {
    errorCount += 1;
    // Only fall back if several tiles fail and none have succeeded yet
    if (!didFallback && style !== 'street' && errorCount >= 4 && loadedCount === 0) {
      didFallback = true;
      group.clearLayers();
      const fallbackCfg = TILE_LAYERS.street;
      L.tileLayer(fallbackCfg.url, {
        attribution: fallbackCfg.attribution,
        subdomains: fallbackCfg.subdomains,
        maxZoom: fallbackCfg.maxZoom,
      }).addTo(group);
      onTileFallback?.(style);
    }
  });

  baseLayer.addTo(group);

  if (cfg.overlayUrl) {
    L.tileLayer(cfg.overlayUrl, {
      maxZoom: cfg.maxZoom,
      opacity: 0.85,
      pane: 'tilePane',
    }).addTo(group);
  }

  if (cfg.labelsUrl) {
    L.tileLayer(cfg.labelsUrl, {
      maxZoom: cfg.maxZoom,
      opacity: 0.9,
      pane: 'tilePane',
    }).addTo(group);
  }

  return group;
}
