// Geometry helpers. All coordinates follow GeoJSON order: [lng, lat].

const R = 6371; // km

const toRad = (d) => (d * Math.PI) / 180;

function haversineKm([lng1, lat1], [lng2, lat2]) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Decode a Google encoded polyline into [[lng, lat], ...]
function decodePolyline(str) {
  let index = 0, lat = 0, lng = 0;
  const coords = [];
  while (index < str.length) {
    let b, shift = 0, result = 0;
    do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0; result = 0;
    do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    coords.push([lng / 1e5, lat / 1e5]);
  }
  return coords;
}

// Reduce very long routes so documents stay small (keeps every n-th point + last).
function simplify(coords, maxPoints = 400) {
  if (coords.length <= maxPoints) return coords;
  const step = Math.ceil(coords.length / maxPoints);
  const out = coords.filter((_, i) => i % step === 0);
  const last = coords[coords.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

// Project point p on segment a-b using a local equirectangular approximation (fine for city scale).
function projectOnSegment(p, a, b) {
  const kx = Math.cos(toRad(p[1]));
  const ax = a[0] * kx, ay = a[1], bx = b[0] * kx, by = b[1], px = p[0] * kx, py = p[1];
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { t, point, distKm: haversineKm(p, point) };
}

/**
 * Closest position of point p on a polyline.
 * Returns { distKm, alongKm } — distance from the line and distance travelled along the line to that spot.
 */
function locateOnLine(p, line) {
  let best = { distKm: Infinity, alongKm: 0 };
  let travelled = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const segKm = haversineKm(line[i], line[i + 1]);
    const proj = projectOnSegment(p, line[i], line[i + 1]);
    if (proj.distKm < best.distKm) best = { distKm: proj.distKm, alongKm: travelled + segKm * proj.t };
    travelled += segKm;
  }
  if (line.length === 1) best = { distKm: haversineKm(p, line[0]), alongKm: 0 };
  return best;
}

function lineLengthKm(line) {
  let total = 0;
  for (let i = 0; i < line.length - 1; i++) total += haversineKm(line[i], line[i + 1]);
  return total;
}

const point = (lng, lat) => ({ type: 'Point', coordinates: [Number(lng), Number(lat)] });

function isValidLngLat(lng, lat) {
  return Number.isFinite(Number(lng)) && Number.isFinite(Number(lat)) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

// Coarse location (~1 km) used before a request is accepted (NFR-S8).
const coarsen = ([lng, lat]) => [Math.round(lng * 100) / 100, Math.round(lat * 100) / 100];

module.exports = { haversineKm, decodePolyline, simplify, locateOnLine, lineLengthKm, point, isValidLngLat, coarsen };
