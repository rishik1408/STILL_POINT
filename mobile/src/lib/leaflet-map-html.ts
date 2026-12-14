// ============================================================
// STILL POINT Leaflet WebView HTML Generator
// Replicates src/components/map/MapView.tsx markers, pulsing
// critical-issue indicators, ward polygons, and postMessage bridge.
// Uses CARTO Voyager tiles with EXPO_PUBLIC_CARTO_API_KEY and
// automatic Leaflet tileerror fallback to OpenStreetMap tiles.
// ============================================================

import { getCartoApiKey } from '@/lib/config';
import { BBMP_8_AUTHORITIES, getZoneVisualStyle } from '@/lib/bbmp-zones';
import { escapeHtml, sanitizeForInlineScriptJson } from '@/lib/security';
import {
  COLORS,
  DEFAULT_COORDINATES,
  MAP_DEFAULT_CENTER,
  MAP_DEFAULT_ZOOM,
  SEVERITY_CONFIG,
} from '@/theme/tokens';
import { Asset, Authority, Issue } from '@/types';

export const CARTO_VOYAGER_BASE_URL =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
export const OSM_FALLBACK_TILE_URL =
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attributions">CARTO</a>';
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Builds the CARTO basemap tile template URL, appending ?key=<apiKey> when provided.
 */
export function buildCartoTileUrl(cartoApiKey?: string): string {
  const trimmed = (cartoApiKey ?? getCartoApiKey()).trim();
  if (!trimmed) {
    return CARTO_VOYAGER_BASE_URL;
  }
  return `${CARTO_VOYAGER_BASE_URL}?key=${encodeURIComponent(trimmed)}`;
}

/**
 * Computes Web Mercator XYZ tile coordinates for a given lat/lng and zoom level.
 */
export function latLngToTileXY(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number; z: number } {
  const z = Math.max(0, Math.min(19, Math.round(zoom)));
  const latRad = (lat * Math.PI) / 180;
  const n = Math.pow(2, z);
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
    z,
  };
}

/**
 * Builds a single static CARTO (with ?key=) or OSM fallback tile URL for camera mini-map thumbnails.
 */
export function buildStaticMiniMapTileUrls(
  lat: number,
  lng: number,
  zoom = 16,
  cartoApiKey?: string
): { primaryUrl: string; fallbackUrl: string } {
  const { x, y, z } = latLngToTileXY(lat, lng, zoom);
  const trimmed = (cartoApiKey ?? getCartoApiKey()).trim();
  const base = `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`;
  return {
    primaryUrl: trimmed ? `${base}?key=${encodeURIComponent(trimmed)}` : base,
    fallbackUrl: `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  };
}

export interface SerializedMapPayload {
  assets: Array<{
    id: string;
    name: string;
    asset_type: string;
    condition_score: number;
    lat: number;
    lng: number;
  }>;
  issues: Array<{
    id: string;
    category: string;
    severity: number;
    status: string;
    lat: number;
    lng: number;
  }>;
  authorities: Array<{
    id: string;
    ward_name: string;
    department_name: string;
    short_name: string;
    stroke_color: string;
    fill_color: string;
    positions: [number, number][];
  }>;
}

export function serializeMapData(
  assets: Asset[],
  issues: Issue[],
  authorities: Authority[]
): SerializedMapPayload {
  const serializedAssets = assets
    .map((asset) => {
      const lat =
        asset.lat ?? (asset.geom as { coordinates?: number[] })?.coordinates?.[1];
      const lng =
        asset.lng ?? (asset.geom as { coordinates?: number[] })?.coordinates?.[0];
      if (typeof lat !== 'number' || typeof lng !== 'number') return null;
      return {
        id: escapeHtml(asset.id),
        name: escapeHtml(asset.name),
        asset_type: escapeHtml(asset.asset_type),
        condition_score: Number(asset.condition_score) || 0,
        lat,
        lng,
      };
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);

  const serializedIssues = issues.map((issue) => ({
    id: escapeHtml(issue.id),
    category: escapeHtml(issue.category),
    severity: Number(issue.severity) || 1,
    status: escapeHtml(issue.status),
    lat: issue.lat ?? issue.asset?.lat ?? DEFAULT_COORDINATES.lat,
    lng: issue.lng ?? issue.asset?.lng ?? DEFAULT_COORDINATES.lng,
  }));

  const activeAuthorities =
    authorities && authorities.length >= 8 ? authorities : BBMP_8_AUTHORITIES;

  const serializedAuthorities = activeAuthorities
    .map((auth) => {
      const poly = auth.ward_polygon as { coordinates?: number[][][] } | null;
      if (!poly?.coordinates?.[0]) return null;
      const positions: [number, number][] = poly.coordinates[0].map(([lng, lat]) => [
        lat,
        lng,
      ]);
      const style = getZoneVisualStyle(auth.id, auth.ward_name);
      return {
        id: escapeHtml(auth.id),
        ward_name: escapeHtml(auth.ward_name),
        department_name: escapeHtml(auth.department_name),
        short_name: escapeHtml(style.shortName),
        stroke_color: style.strokeColor,
        fill_color: style.fillColor,
        positions,
      };
    })
    .filter((a): a is NonNullable<typeof a> => a !== null);

  return {
    assets: serializedAssets,
    issues: serializedIssues,
    authorities: serializedAuthorities,
  };
}

/**
 * Generates a self-contained Leaflet HTML document with exact Stone & Sage
 * severity markers, pulsing critical rings, CARTO API-keyed tiles with
 * automatic OpenStreetMap fallback on tileerror, and postMessage pin click bridge.
 */
export function buildLeafletMapHtml(
  center: [number, number] = MAP_DEFAULT_CENTER,
  zoom: number = MAP_DEFAULT_ZOOM,
  cartoApiKey?: string
): string {
  const severityColorsJson = sanitizeForInlineScriptJson({
    1: SEVERITY_CONFIG[1].color,
    2: SEVERITY_CONFIG[2].color,
    3: SEVERITY_CONFIG[3].color,
    4: SEVERITY_CONFIG[4].color,
  });

  const cartoTileUrl = buildCartoTileUrl(cartoApiKey);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: ${COLORS.stone};
      overflow: hidden;
    }
    .custom-issue-marker, .custom-asset-marker, .custom-user-location-marker {
      background: transparent;
      border: none;
    }
    @keyframes sp-ping {
      0% { transform: scale(0.85); opacity: 0.7; }
      75%, 100% { transform: scale(1.65); opacity: 0; }
    }
    @keyframes sp-user-pulse {
      0% { transform: scale(0.7); opacity: 0.75; }
      75%, 100% { transform: scale(2.1); opacity: 0; }
    }
    .sp-pulse {
      animation: sp-ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;
    }
    .sp-user-pulse {
      animation: sp-user-pulse 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;
    }
    .leaflet-control-attribution {
      font-size: 9px !important;
      background: rgba(246, 244, 239, 0.88) !important;
      color: ${COLORS.moss} !important;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    (function () {
      var SEVERITY_COLORS = ${severityColorsJson};
      var CARTO_URL = ${sanitizeForInlineScriptJson(cartoTileUrl)};
      var OSM_URL = ${sanitizeForInlineScriptJson(OSM_FALLBACK_TILE_URL)};
      var map = L.map('map', { zoomControl: true }).setView([${Number(center[0])}, ${Number(center[1])}], ${Number(zoom)});

      function esc(val) {
        return String(val == null ? '' : val)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function safeColor(val, fallback) {
        return /^#[0-9a-fA-F]{3,8}$/.test(String(val || '')) ? String(val) : fallback;
      }

      function postToRN(payload) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }

      var usingOsmFallback = false;
      var cartoLayer = L.tileLayer(CARTO_URL, {
        maxZoom: 19,
        subdomains: 'abcd',
        attribution: ${sanitizeForInlineScriptJson(CARTO_ATTRIBUTION)}
      }).addTo(map);

      cartoLayer.on('tileerror', function () {
        if (usingOsmFallback) return;
        usingOsmFallback = true;
        try {
          map.removeLayer(cartoLayer);
        } catch (e) {}
        L.tileLayer(OSM_URL, {
          maxZoom: 19,
          attribution: ${sanitizeForInlineScriptJson(OSM_ATTRIBUTION)}
        }).addTo(map);
        postToRN({ type: 'tile_fallback', provider: 'openstreetmap' });
      });

      var overlayGroup = L.layerGroup().addTo(map);
      var userLocationGroup = L.layerGroup().addTo(map);

      window.updateUserLocation = function (lat, lng, accuracy) {
        if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return;
        userLocationGroup.clearLayers();
        var radius = Math.max(12, Math.min(Number(accuracy) || 25, 250));
        L.circle([lat, lng], {
          radius: radius,
          color: '#2563EB',
          weight: 1,
          opacity: 0.45,
          fillColor: '#3B82F6',
          fillOpacity: 0.14,
          interactive: false
        }).addTo(userLocationGroup);

        var dotHtml =
          '<div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">' +
            '<div class="sp-user-pulse" style="position:absolute;width:28px;height:28px;border-radius:50%;background:rgba(59,130,246,0.4);"></div>' +
            '<div style="position:relative;width:14px;height:14px;border-radius:50%;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(37,99,235,0.45);"></div>' +
          '</div>';

        L.marker([lat, lng], {
          icon: L.divIcon({
            html: dotHtml,
            className: 'custom-user-location-marker',
            iconSize: [32, 32],
            iconAnchor: [16, 16]
          }),
          interactive: false,
          zIndexOffset: 1000
        }).addTo(userLocationGroup);
      };

      window.centerOnUser = function (lat, lng) {
        if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return;
        map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });
      };

      function createIssueIcon(severity, status) {
        var sevNum = Math.max(1, Math.min(4, Math.round(Number(severity) || 1)));
        var color = safeColor(SEVERITY_COLORS[sevNum], '${COLORS.moss}');
        var isCritical = sevNum === 4;
        var isClosed = status === 'Verified Closed';
        var pulseRing = (isCritical && !isClosed)
          ? '<div class="sp-pulse" style="position:absolute;width:44px;height:44px;border-radius:50%;background:' + color + ';opacity:0.35;"></div>'
          : '';
        var pinSvg =
          '<div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">' +
            pulseRing +
            '<svg width="34" height="34" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg" style="position:relative;filter:drop-shadow(0 3px 6px rgba(38,48,42,0.35));">' +
              '<circle cx="17" cy="17" r="14" fill="' + (isClosed ? '${COLORS.mapClosed}' : color) + '" stroke="#FFFFFF" stroke-width="3" />' +
              '<text x="17" y="21" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="800" font-family="system-ui, sans-serif">' +
                (isClosed ? '✓' : 'S' + sevNum) +
              '</text>' +
            '</svg>' +
          '</div>';

        return L.divIcon({
          html: pinSvg,
          className: 'custom-issue-marker',
          iconSize: [36, 36],
          iconAnchor: [18, 18]
        });
      }

      function createAssetIcon(assetType, conditionScore) {
        var scoreNum = Math.max(0, Math.min(100, Math.round(Number(conditionScore) || 0)));
        var color = scoreNum > 70 ? '${COLORS.mapConditionGood}' : scoreNum > 40 ? '${COLORS.mapConditionWarn}' : '${COLORS.mapConditionBad}';
        var emoji = assetType === 'road' ? '🛣️' : assetType === 'bus_stop' ? '🚏' : assetType === 'footpath' ? '🚶' : '🌉';
        var html =
          '<div style="background:#FFFFFF;border:2px solid ' + color + ';border-radius:8px;padding:2px 6px;box-shadow:0 2px 6px rgba(38,48,42,0.18);font-size:12px;display:inline-flex;align-items:center;gap:3px;font-family:system-ui,sans-serif;white-space:nowrap;">' +
            '<span>' + emoji + '</span>' +
            '<span style="font-weight:700;font-size:10px;color:' + color + ';">' + scoreNum + '</span>' +
          '</div>';

        return L.divIcon({
          html: html,
          className: 'custom-asset-marker',
          iconSize: [44, 24],
          iconAnchor: [22, 12]
        });
      }

      window.updateStillPointMap = function (data) {
        overlayGroup.clearLayers();
        if (!data) return;

        // 1. Official 8 BBMP Zone Polygons (matching src/components/map/MapView.tsx)
        (data.authorities || []).forEach(function (auth) {
          if (!auth.positions || auth.positions.length < 3) return;
          var poly = L.polygon(auth.positions, {
            color: safeColor(auth.stroke_color, '${COLORS.wardStroke}'),
            weight: 1.75,
            opacity: 0.75,
            fillColor: safeColor(auth.fill_color, '${COLORS.wardFill}'),
            fillOpacity: 0.09,
            dashArray: '5, 4'
          }).addTo(overlayGroup);
          if (auth.short_name) {
            poly.bindTooltip('BBMP ' + esc(auth.short_name), {
              direction: 'center',
              opacity: 0.85
            });
          }
        });

        // 2. Asset Markers
        (data.assets || []).forEach(function (asset) {
          var m = L.marker([asset.lat, asset.lng], {
            icon: createAssetIcon(asset.asset_type, asset.condition_score)
          }).addTo(overlayGroup);
          m.on('click', function () {
            postToRN({ type: 'select_asset', id: asset.id });
          });
        });

        // 3. Issue Markers
        (data.issues || []).forEach(function (issue) {
          var m = L.marker([issue.lat, issue.lng], {
            icon: createIssueIcon(issue.severity, issue.status)
          }).addTo(overlayGroup);
          m.on('click', function () {
            postToRN({ type: 'select_issue', id: issue.id });
          });
        });
      };

      postToRN({ type: 'map_ready' });
    })();
  </script>
</body>
</html>`;
}
