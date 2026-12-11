// ============================================================
// STILL POINT Mobile — Local Real Bengaluru Asset & Defect Photo Registry
// Bundled CC-licensed Wikimedia Commons Bengaluru photographs so Android Expo Go
// and offline views render instant real infrastructure imagery without hotlink 429s.
// ============================================================

import { type ImageSourcePropType } from 'react-native';

export const BENGALURU_IMAGE_MAP: Record<string, ImageSourcePropType> = {
  'local://bengaluru/shivajinagar-bus-station.jpg': require('../../assets/bengaluru/shivajinagar-bus-station.jpg'),
  'local://bengaluru/indiranagar-metro-fob.jpg': require('../../assets/bengaluru/indiranagar-metro-fob.jpg'),
  'local://bengaluru/jayanagar-metro-skywalk.jpg': require('../../assets/bengaluru/jayanagar-metro-skywalk.jpg'),
  'local://bengaluru/banashankari-bus-stand.jpg': require('../../assets/bengaluru/banashankari-bus-stand.jpg'),
  'local://bengaluru/kr-puram-hanging-bridge.jpg': require('../../assets/bengaluru/kr-puram-hanging-bridge.jpg'),
  'local://bengaluru/whitefield-sathya-sai-bus-stop.jpg': require('../../assets/bengaluru/whitefield-sathya-sai-bus-stop.jpg'),
  'local://bengaluru/majestic-bus-station.jpg': require('../../assets/bengaluru/majestic-bus-station.jpg'),
  'local://bengaluru/yeshwanthpur-metro-fob.jpg': require('../../assets/bengaluru/yeshwanthpur-metro-fob.jpg'),
  'local://bengaluru/hebbal-road-fob.jpg': require('../../assets/bengaluru/hebbal-road-fob.jpg'),
  'local://bengaluru/yelahanka-new-town-bus-stand.jpg': require('../../assets/bengaluru/yelahanka-new-town-bus-stand.jpg'),
  'local://bengaluru/silk-board-hosur-overbridge.jpg': require('../../assets/bengaluru/silk-board-hosur-overbridge.jpg'),
  'local://bengaluru/hsr-layout-sector3-bus-stop.jpg': require('../../assets/bengaluru/hsr-layout-sector3-bus-stop.jpg'),
  'local://bengaluru/peenya-metro-fob.jpg': require('../../assets/bengaluru/peenya-metro-fob.jpg'),
  'local://bengaluru/dasarahalli-metro-bus-stop.jpg': require('../../assets/bengaluru/dasarahalli-metro-bus-stop.jpg'),
  'local://bengaluru/kengeri-bus-terminal.jpg': require('../../assets/bengaluru/kengeri-bus-terminal.jpg'),
  'local://bengaluru/rr-nagar-metro-fob.jpg': require('../../assets/bengaluru/rr-nagar-metro-fob.jpg'),
  'local://bengaluru/peenya-metro-barrier-hazard.jpg': require('../../assets/bengaluru/peenya-metro-barrier-hazard.jpg'),
  'local://bengaluru/bengaluru-road-potholes.jpg': require('../../assets/bengaluru/bengaluru-road-potholes.jpg'),
  'local://bengaluru/bengaluru-sidewalk-footpath.jpg': require('../../assets/bengaluru/bengaluru-sidewalk-footpath.jpg'),
  'local://bengaluru/mg-road-metro-repaired.jpg': require('../../assets/bengaluru/mg-road-metro-repaired.jpg'),
  'local://bengaluru/hosur-road-corridor.jpg': require('../../assets/bengaluru/hosur-road-corridor.jpg'),
  'local://bengaluru/jayanagar-metro-flyover.jpg': require('../../assets/bengaluru/jayanagar-metro-flyover.jpg'),
};

/**
 * Resolves either a bundled `local://bengaluru/...` photo key or a standard
 * remote/device URI (`https://`, `file://`, `data:`) into an RN Image source.
 */
export function resolveImageSource(uri?: string | null): ImageSourcePropType | undefined {
  if (!uri) return undefined;
  if (uri.startsWith('local://bengaluru/') && BENGALURU_IMAGE_MAP[uri]) {
    return BENGALURU_IMAGE_MAP[uri];
  }
  if (uri.startsWith('/images/bengaluru/')) {
    const key = `local://${uri.replace(/^\/images\//, '')}`;
    if (BENGALURU_IMAGE_MAP[key]) {
      return BENGALURU_IMAGE_MAP[key];
    }
  }
  return { uri };
}
