import { useEffect, useRef } from 'react';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { colors, radius } from '../theme';

const toLatLng = ([lng, lat]) => ({ latitude: lat, longitude: lng });

/**
 * route: [[lng, lat], ...]; markers: [{ coord: [lng, lat], title, color }]; car: [lng, lat]
 */
export default function RouteMap({ route = [], markers = [], car, height = 220, follow = false, style }) {
  const ref = useRef(null);
  const points = route.map(toLatLng);

  useEffect(() => {
    const all = [...points, ...markers.map((m) => toLatLng(m.coord)), ...(car ? [toLatLng(car)] : [])];
    if (!ref.current || !all.length) return;
    const t = setTimeout(() => ref.current?.fitToCoordinates(all, { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.length, markers.length]);

  useEffect(() => {
    if (follow && car && ref.current) ref.current.animateCamera({ center: toLatLng(car) }, { duration: 500 });
  }, [follow, car]);

  const initial = points[0] || (car ? toLatLng(car) : { latitude: 31.5204, longitude: 74.3587 });
  return (
    <MapView
      ref={ref}
      style={[{ height, borderRadius: radius, overflow: 'hidden' }, style]}
      initialRegion={{ ...initial, latitudeDelta: 0.15, longitudeDelta: 0.15 }}
      showsUserLocation
      toolbarEnabled={false}
    >
      {points.length > 1 ? <Polyline coordinates={points} strokeColor={colors.primary} strokeWidth={5} /> : null}
      {markers.map((m, i) => (
        <Marker key={`${i}-${m.title}`} coordinate={toLatLng(m.coord)} title={m.title} pinColor={m.color || colors.primary} />
      ))}
      {car ? <Marker coordinate={toLatLng(car)} title="Car" pinColor={colors.green} /> : null}
    </MapView>
  );
}
