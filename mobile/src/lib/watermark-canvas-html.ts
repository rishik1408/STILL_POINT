// ============================================================
// STILL POINT Off-Screen HTML5 Canvas Watermark Fallback
// Used if react-native-view-shot fails or is unavailable in Expo Go.
// Composites captured JPEG + CARTO/OSM mini-map tile + GPS + address
// + timestamp into a single base64 JPEG data string via WebView canvas.
// Strictly validates raster data URI and neutralizes script/HTML payloads.
// ============================================================

import { sanitizeForInlineScriptJson } from '@/lib/security';
import { COLORS } from '@/theme/tokens';

export interface CanvasWatermarkInput {
  photoDataUri: string;
  miniMapUrl: string;
  miniMapFallbackUrl: string;
  lat: number;
  lng: number;
  address: string;
  timestamp: string;
  isOffline: boolean;
}

function sanitizeCanvasLabel(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\t\u0000-\u001F\u007F]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .trim();
}

function sanitizePhotoDataUri(uri: string): string {
  const trimmed = (uri || '').trim();
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

/**
 * Generates an off-screen HTML document that composites the geotag watermark banner
 * onto the captured photo using HTML5 <canvas> and posts the resulting JPEG base64 back to RN.
 */
export function buildWatermarkCanvasHtml(input: CanvasWatermarkInput): string {
  const payloadJson = sanitizeForInlineScriptJson({
    photoDataUri: sanitizePhotoDataUri(input.photoDataUri),
    miniMapUrl: input.miniMapUrl,
    miniMapFallbackUrl: input.miniMapFallbackUrl,
    coordsLabel: `${Number(input.lat).toFixed(5)}° N, ${Number(input.lng).toFixed(5)}° E`,
    address: sanitizeCanvasLabel(input.address) || 'Address pending sync',
    timestamp: sanitizeCanvasLabel(input.timestamp),
    badgeText: input.isOffline ? 'OFFLINE GEOTAG' : 'STILL POINT VERIFIED',
    bark: COLORS.bark,
    stone: COLORS.stone,
    clay: COLORS.clay,
    sage: COLORS.sage,
  });

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:transparent;">
<canvas id="c"></canvas>
<script>
(function () {
  var cfg = ${payloadJson};
  function post(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }

  function loadImg(src, crossOrigin) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      var img = new Image();
      if (crossOrigin) img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  (async function run() {
    try {
      var photo = await loadImg(cfg.photoDataUri, false);
      if (!photo) {
        post({ type: 'error', message: 'Failed to decode photo' });
        return;
      }

      var maxW = 1280;
      var scale = photo.width > maxW ? maxW / photo.width : 1;
      var w = Math.round(photo.width * scale);
      var h = Math.round(photo.height * scale);

      var canvas = document.getElementById('c');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(photo, 0, 0, w, h);

      var barH = Math.max(108, Math.round(h * 0.17));
      var barY = h - barH;
      var pad = Math.round(w * 0.025);

      ctx.fillStyle = 'rgba(38, 48, 42, 0.88)';
      ctx.fillRect(0, barY, w, barH);
      ctx.fillStyle = cfg.clay;
      ctx.fillRect(0, barY, w, 3);

      // Load CARTO or OSM mini-map tile
      var mapSize = barH - pad * 1.2;
      var tileImg = await loadImg(cfg.miniMapUrl, true);
      if (!tileImg) {
        tileImg = await loadImg(cfg.miniMapFallbackUrl, true);
      }

      var textX = pad;
      if (tileImg) {
        var mapX = pad;
        var mapY = barY + (barH - mapSize) / 2;
        ctx.save();
        ctx.drawImage(tileImg, mapX, mapY, mapSize, mapSize);
        ctx.strokeStyle = cfg.clay;
        ctx.lineWidth = 2;
        ctx.strokeRect(mapX, mapY, mapSize, mapSize);
        ctx.beginPath();
        ctx.arc(mapX + mapSize / 2, mapY + mapSize / 2, 5, 0, Math.PI * 2);
        ctx.fillStyle = cfg.clay;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        textX = mapX + mapSize + pad;
      }

      var fontBase = Math.max(14, Math.round(barH * 0.145));
      ctx.fillStyle = cfg.clay;
      ctx.font = 'bold ' + Math.round(fontBase * 0.78) + 'px monospace';
      ctx.fillText(cfg.badgeText + '  |  ' + cfg.coordsLabel, textX, barY + pad + fontBase * 0.9);

      ctx.fillStyle = cfg.stone;
      ctx.font = 'bold ' + Math.round(fontBase * 1.02) + 'px sans-serif';
      var maxChars = Math.max(28, Math.floor((w - textX - pad) / (fontBase * 0.56)));
      var addrLine = cfg.address.length > maxChars ? cfg.address.slice(0, maxChars - 1) + '…' : cfg.address;
      ctx.fillText(addrLine, textX, barY + pad + fontBase * 2.25);

      ctx.fillStyle = cfg.sage;
      ctx.font = Math.round(fontBase * 0.82) + 'px monospace';
      ctx.fillText(cfg.timestamp + '  © OSM, © CARTO', textX, barY + pad + fontBase * 3.45);

      var outDataUrl = canvas.toDataURL('image/jpeg', 0.86);
      var base64 = outDataUrl.replace(/^data:image\/jpeg;base64,/, '');
      post({ type: 'watermarked', base64: base64, width: w, height: h });
    } catch (err) {
      post({ type: 'error', message: String(err && err.message ? err.message : err) });
    }
  })();
})();
</script>
</body>
</html>`;
}
