// ============================================================
// STILL POINT Mobile External Maps Navigation Helper
// Launches native Google Maps turn-by-turn navigation on Android
// with a universal HTTPS Google Maps directions fallback.
// ============================================================

import { Linking, Platform } from 'react-native';

export interface DefectNavigationUrls {
  androidIntent: string;
  webFallback: string;
}

export function buildNavigationUrls(
  lat: number,
  lng: number
): DefectNavigationUrls {
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  return {
    androidIntent: `google.navigation:q=${latStr},${lngStr}`,
    webFallback: `https://www.google.com/maps/dir/?api=1&destination=${latStr},${lngStr}`,
  };
}

/**
 * Opens turn-by-turn navigation to `(lat, lng)` in Google Maps on Android
 * (using `google.navigation:q=lat,lng`), falling back to browser Maps directions.
 */
export async function openDefectNavigation(
  lat: number,
  lng: number
): Promise<boolean> {
  const { androidIntent, webFallback } = buildNavigationUrls(lat, lng);

  if (Platform.OS === 'android') {
    try {
      await Linking.openURL(androidIntent);
      return true;
    } catch {
      // Fall through to universal HTTPS directions URL
    }
  }

  try {
    await Linking.openURL(webFallback);
    return true;
  } catch {
    return false;
  }
}
