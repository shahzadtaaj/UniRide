/**
 * Maps & routing (SI-1).
 * Uses Google Maps Directions/Geocoding when GOOGLE_MAPS_API_KEY is set.
 * Otherwise falls back to the free OSRM demo router + OpenStreetMap Nominatim, and finally
 * to straight-line distance x 1.3 (UC-07 E1) so the app keeps working without any key.
 * External calls retry up to 3 times with exponential backoff (NFR-R4).
 */
const env = require('../config/env');
const { decodePolyline, simplify, haversineKm } = require('../utils/geo');

const STRAIGHT_LINE_FACTOR = 1.3;
const AVG_CITY_SPEED_KMH = 28;

async function fetchJson(url, { retries = 3, timeoutMs = 6000, headers } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'UniRide/1.0 (university carpooling)', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries - 1) await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    }
  }
  throw lastErr;
}

function straightLine(from, to) {
  const distanceKm = haversineKm(from, to) * STRAIGHT_LINE_FACTOR;
  return { coordinates: [from, to], distanceKm, durationMin: (distanceKm / AVG_CITY_SPEED_KMH) * 60, source: 'straight_line' };
}

/** Route between two [lng, lat] points -> { coordinates, distanceKm, durationMin, source } */
async function getRoute(from, to) {
  if (env.googleMapsKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${from[1]},${from[0]}&destination=${to[1]},${to[0]}&mode=driving&key=${env.googleMapsKey}`;
      const data = await fetchJson(url);
      if (data.status === 'OK' && data.routes.length) {
        const r = data.routes[0];
        const leg = r.legs[0];
        return {
          coordinates: simplify(decodePolyline(r.overview_polyline.points)),
          distanceKm: leg.distance.value / 1000,
          durationMin: leg.duration.value / 60,
          source: 'google',
        };
      }
      console.warn('[maps] Google directions:', data.status, data.error_message || '');
    } catch (e) {
      console.warn('[maps] Google directions failed:', e.message);
    }
  }
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson`;
    const data = await fetchJson(url, { retries: 2 });
    if (data.code === 'Ok' && data.routes.length) {
      const r = data.routes[0];
      return { coordinates: simplify(r.geometry.coordinates), distanceKm: r.distance / 1000, durationMin: r.duration / 60, source: 'osrm' };
    }
  } catch (e) {
    console.warn('[maps] OSRM failed:', e.message);
  }
  return straightLine(from, to);
}

/** Address search -> [{ address, lng, lat }] */
async function geocode(query) {
  if (!query || query.trim().length < 3) return [];
  const bias = `${env.campus.lat},${env.campus.lng}`;
  if (env.googleMapsKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&location=${bias}&key=${env.googleMapsKey}`;
      const data = await fetchJson(url);
      if (data.status === 'OK') {
        return data.results.slice(0, 6).map((r) => ({ address: r.formatted_address, lng: r.geometry.location.lng, lat: r.geometry.location.lat }));
      }
    } catch (e) {
      console.warn('[maps] Google geocode failed:', e.message);
    }
  }
  const vb = [env.campus.lng - 0.6, env.campus.lat + 0.6, env.campus.lng + 0.6, env.campus.lat - 0.6].join(',');
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&viewbox=${vb}&q=${encodeURIComponent(query)}`;
  const data = await fetchJson(url, { retries: 2 });
  return data.map((r) => ({ address: r.display_name, lng: Number(r.lon), lat: Number(r.lat) }));
}

async function reverseGeocode(lng, lat) {
  if (env.googleMapsKey) {
    try {
      const data = await fetchJson(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${env.googleMapsKey}`);
      if (data.status === 'OK' && data.results.length) return data.results[0].formatted_address;
    } catch (e) {
      console.warn('[maps] Google reverse geocode failed:', e.message);
    }
  }
  try {
    const data = await fetchJson(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`, { retries: 2 });
    if (data.display_name) return data.display_name;
  } catch (e) {
    console.warn('[maps] Nominatim reverse failed:', e.message);
  }
  return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
}

module.exports = { getRoute, geocode, reverseGeocode, STRAIGHT_LINE_FACTOR };
