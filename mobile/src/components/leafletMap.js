// Leaflet page and messages for RouteMap. No React Native imports, so it can be tested in Node.
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';

export const MAP_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <link rel="stylesheet" href="${LEAFLET}/leaflet.css" />
  <style>html, body, #map { height: 100%; margin: 0; background: #e3e7ef; }</style>
</head>
<body>
  <div id="map"></div>
  <script src="${LEAFLET}/leaflet.js"></script>
  <script>
    if (window.L) {
      var map = L.map('map', { zoomControl: false });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      var layer = L.layerGroup().addTo(map);
      var fittedKey = null;

      var label = function (text) {
        var el = document.createElement('span');
        el.textContent = text || '';
        return el;
      };
      var dot = function (p, radius) {
        L.circleMarker(p.at, { radius: radius, color: '#fff', weight: 3, fillColor: p.color, fillOpacity: 1 }).bindPopup(label(p.title)).addTo(layer);
      };

      window.renderMap = function (d) {
        layer.clearLayers();
        if (d.route.length > 1) L.polyline(d.route, { color: d.routeColor, weight: 5 }).addTo(layer);
        d.markers.forEach(function (m) { dot(m, 9); });
        if (d.car) dot(d.car, 11);

        var points = d.route.concat(d.markers.map(function (m) { return m.at; }), d.car ? [d.car.at] : []);
        if (fittedKey !== d.fitKey) {
          if (points.length) map.fitBounds(points, { padding: [30, 30], maxZoom: 16, animate: false });
          else map.setView(d.center, 12);
          fittedKey = d.fitKey;
        } else if (d.follow && d.car) {
          map.panTo(d.car.at);
        }
      };
    }
  </script>
</body>
</html>`;

const LAHORE = [31.5204, 74.3587];
const toLatLng = ([lng, lat]) => [lat, lng];

/** Convert RouteMap props ([lng, lat] order) to the message renderMap() expects ([lat, lng] order). */
export function toMapData({ route = [], markers = [], car, follow = false, colors }) {
  return {
    route: route.map(toLatLng),
    routeColor: colors.primary,
    markers: markers.map((m) => ({ at: toLatLng(m.coord), title: m.title, color: m.color || colors.primary })),
    car: car ? { at: toLatLng(car), title: 'Car', color: colors.green } : null,
    follow,
    center: LAHORE,
    fitKey: `${route.length}-${markers.length}`,
  };
}

/** Script that redraws the map. "<" is escaped so user names can never close a script tag. */
export function renderScript(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `window.renderMap && window.renderMap(${json}); true;`;
}
