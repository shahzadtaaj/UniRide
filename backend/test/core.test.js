// Unit tests for the matching geometry and the cost-sharing fare engine (no database needed).
const test = require('node:test');
const assert = require('node:assert');
const { haversineKm, locateOnLine, decodePolyline, coarsen } = require('../src/utils/geo');
const fare = require('../src/services/fare');
const { evaluateOffer, genderAllowed } = require('../src/services/matching');

const line = [[74.30, 31.45], [74.33, 31.48], [74.3587, 31.5204]];
const offer = { route: { coordinates: line }, routeSource: 'osrm', distanceKm: 10, durationMin: 30, departureTime: new Date(), perKmRate: 12, costCap: 300, currency: 'PKR' };

test('haversine Lahore ~1 degree latitude', () => {
  assert.ok(Math.abs(haversineKm([74, 31], [74, 32]) - 111.2) < 0.5);
});

test('locateOnLine gives distance from line and progress along it', () => {
  const a = locateOnLine([74.30, 31.45], line);
  const b = locateOnLine([74.33, 31.48], line);
  assert.ok(a.distKm < 0.01 && a.alongKm < 0.01);
  assert.ok(b.alongKm > a.alongKm);
});

test('decodePolyline decodes Google sample', () => {
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepStrictEqual(pts[0], [-120.2, 38.5]);
  assert.strictEqual(pts.length, 3);
});

test('coarsen rounds to ~1 km', () => {
  assert.deepStrictEqual(coarsen([74.35871, 31.52049]), [74.36, 31.52]);
});

test('fare = distance x rate', () => {
  assert.strictEqual(fare.quote(offer, 5).fare, 60);
});

test('fare never exceeds remaining cost cap', () => {
  const q = fare.quote(offer, 10, [250]);
  assert.strictEqual(q.fare, 50);
  assert.ok(q.breakdown.capped);
});

test('proportional split when riders together exceed cap', () => {
  const a = fare.quote(offer, 20, [], [20]).fare; // 2 riders x 20 km x 12 = 480 > 300
  assert.strictEqual(a, 150);
});

test('evaluateOffer accepts riders along the route in the right direction', () => {
  const ev = evaluateOffer(offer, [74.301, 31.451], [74.355, 31.515], 2);
  assert.ok(ev && ev.fare > 0);
  assert.strictEqual(evaluateOffer(offer, [74.355, 31.515], [74.301, 31.451], 2), null, 'reverse direction rejected');
  assert.strictEqual(evaluateOffer(offer, [74.0, 31.2], [74.355, 31.515], 2), null, 'far pickup rejected');
});

test('same-gender preference', () => {
  assert.ok(genderAllowed({ gender: 'female', sameGenderOnly: true }, { driverGender: 'female', preferences: {} }));
  assert.ok(!genderAllowed({ gender: 'female', sameGenderOnly: true }, { driverGender: 'male', preferences: {} }));
  assert.ok(!genderAllowed({ gender: 'male' }, { driverGender: 'female', preferences: { sameGenderOnly: true } }));
  assert.ok(genderAllowed({ gender: 'male' }, { driverGender: 'female', preferences: {} }));
});
