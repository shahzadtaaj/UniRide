import { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { API_URL } from '../config';
import { colors, radius } from '../theme';
import { MAP_HTML, renderScript, toMapData } from './leafletMap';

// baseUrl gives map tile requests a Referer header, which OpenStreetMap requires.
const SOURCE = { html: MAP_HTML, baseUrl: API_URL };

/**
 * OpenStreetMap view that needs no API key.
 * route: [[lng, lat], ...]; markers: [{ coord: [lng, lat], title, color }]; car: [lng, lat]
 */
export default function RouteMap({ route, markers, car, height = 220, follow = false, style }) {
  const ref = useRef(null);
  const script = renderScript(toMapData({ route, markers, car, follow, colors }));

  const draw = useCallback(() => ref.current?.injectJavaScript(script), [script]);
  useEffect(draw, [draw]);

  return (
    <View style={[{ height, borderRadius: radius, overflow: 'hidden' }, style]}>
      <WebView
        ref={ref}
        source={SOURCE}
        originWhitelist={['*']}
        onLoadEnd={draw}
        nestedScrollEnabled
        setSupportMultipleWindows={false}
        // Opacity below 1 avoids an Android crash when a screen with a WebView is animated away.
        style={{ flex: 1, opacity: 0.99 }}
      />
    </View>
  );
}
