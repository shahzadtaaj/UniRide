import test from 'node:test';
import assert from 'node:assert';
import { MAP_HTML, renderScript, toMapData } from '../src/components/leafletMap.js';

const colors = { primary: '#00f', green: '#0f0' };

test('coordinates change from [lng, lat] to [lat, lng]', () => {
  const d = toMapData({ route: [[74.3, 31.4], [74.4, 31.5]], markers: [{ coord: [74.3, 31.4], title: 'Start' }], car: [74.35, 31.45], colors });
  assert.deepStrictEqual(d.route, [[31.4, 74.3], [31.5, 74.4]]);
  assert.deepStrictEqual(d.markers[0], { at: [31.4, 74.3], title: 'Start', color: '#00f' });
  assert.deepStrictEqual(d.car.at, [31.45, 74.35]);
});

test('an empty map still has a centre', () => {
  const d = toMapData({ colors });
  assert.deepStrictEqual(d.route, []);
  assert.strictEqual(d.car, null);
  assert.strictEqual(d.center.length, 2);
});

test('moving the car does not refit the map', () => {
  const base = { route: [[74.3, 31.4], [74.4, 31.5]], colors };
  assert.strictEqual(toMapData({ ...base, car: [74.3, 31.4] }).fitKey, toMapData({ ...base, car: [74.4, 31.5] }).fitKey);
});

test('a hostile marker title cannot break out of the script', () => {
  const title = '</script><script>alert(1)</script>"\u2028';
  const script = renderScript(toMapData({ markers: [{ coord: [74, 31], title }], colors }));
  assert.ok(!script.includes('<'));
  let received;
  new Function('window', script)({ renderMap: (d) => (received = d) });
  assert.strictEqual(received.markers[0].title, title);
});

test('the page needs no Google Maps key', () => {
  assert.ok(!/google/i.test(MAP_HTML));
});
