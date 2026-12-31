/**
 * SOS (UC-10): press and hold 2 seconds. Sends live location to emergency contacts + admins,
 * then keeps sending location every 5 s. Within 10 s the user can cancel as a false alarm.
 */
import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { api } from '../api';
import { emitAck } from '../socket';
import { colors } from '../theme';
import { Button, Muted } from './ui';

const GPS_WAIT_MS = 5000;
const MAX_LOCATION_AGE_MS = 30 * 60000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms, null));

/** Best location available within a few seconds, or {} so that the alert is never blocked. */
async function getCoords() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return {};
    const last = await Location.getLastKnownPositionAsync({ maxAge: MAX_LOCATION_AGE_MS });
    const isFresh = last && Date.now() - last.timestamp < 60000;
    const current = isFresh ? last : await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null), wait(GPS_WAIT_MS)]);
    const pos = current || last;
    return pos ? { lng: pos.coords.longitude, lat: pos.coords.latitude } : {};
  } catch {
    return {};
  }
}

export default function SosButton({ offerId, compact }) {
  const [incident, setIncident] = useState(null);
  const [seconds, setSeconds] = useState(10);
  const [sending, setSending] = useState(false);
  const [tracking, setTracking] = useState(true);
  const watcher = useRef(null);

  useEffect(() => {
    api('/api/sos/active').then((r) => r.incident && startTracking(r.incident)).catch(() => {});
    return stopTracking;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!incident || seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [incident, seconds]);

  function stopTracking() {
    watcher.current?.remove();
    watcher.current = null;
  }

  async function startTracking(inc) {
    setIncident(inc);
    const age = Math.floor((Date.now() - new Date(inc.createdAt).getTime()) / 1000);
    setSeconds(Math.max(0, 10 - age));
    stopTracking();
    try {
      watcher.current = await watchLocation(inc);
      setTracking(true);
    } catch {
      setTracking(false);
    }
  }

  function watchLocation(inc) {
    return Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 0 }, async (pos) => {
      const p = { lng: pos.coords.longitude, lat: pos.coords.latitude };
      const r = await emitAck('sos:location', p);
      if (!r.ok) api(`/api/sos/${inc.id}/location`, { method: 'POST', body: p }).catch(() => {});
    });
  }

  async function trigger() {
    setSending(true);
    try {
      const coords = await getCoords();
      const r = await api('/api/sos', { method: 'POST', body: { ...coords, offerId } });
      await startTracking(r.incident);
    } catch (e) {
      Alert.alert('SOS failed', `${e.message}\n\nIf you are in danger call 15 (Police) or 1122 (Rescue) now.`);
    } finally {
      setSending(false);
    }
  }

  async function finish(kind) {
    try {
      await api(`/api/sos/${incident.id}/${kind}`, { method: 'POST', body: {} });
      stopTracking();
      setIncident(null);
    } catch (e) {
      Alert.alert('Could not update', e.message);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="SOS emergency. Press and hold for 2 seconds"
        delayLongPress={2000}
        onLongPress={trigger}
        onPress={() => Alert.alert('SOS', 'Press and hold the SOS button for 2 seconds to send an emergency alert.')}
        style={({ pressed }) => ({
          backgroundColor: colors.red,
          borderRadius: compact ? 28 : 14,
          paddingVertical: compact ? 14 : 16,
          paddingHorizontal: compact ? 18 : 16,
          alignItems: 'center',
          opacity: pressed ? 0.75 : 1,
          transform: [{ scale: pressed ? 1.05 : 1 }],
        })}
      >
        <Text style={{ color: colors.white, fontWeight: '800', fontSize: compact ? 16 : 18 }}>{sending ? 'Sending…' : 'SOS'}</Text>
        {!compact ? <Text style={{ color: colors.white, fontSize: 12 }}>Hold 2 seconds</Text> : null}
      </Pressable>

      <Modal visible={!!incident} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: '#000a', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: colors.white, borderRadius: 16, padding: 20, gap: 12 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.red }}>🚨 SOS sent</Text>
            <Text style={{ fontSize: 15, color: colors.text }}>
              {tracking
                ? 'Your emergency contacts and the UniRide safety team have been alerted. Your location updates every 5 seconds.'
                : 'Your emergency contacts and the UniRide safety team have been alerted, but your live location is off. Turn on GPS and tell them where you are.'}
            </Text>
            <Muted>In immediate danger call 15 (Police) or 1122 (Rescue).</Muted>
            {seconds > 0 ? <Button variant="ghost" title={`Cancel – false alarm (${seconds}s)`} onPress={() => finish('cancel')} /> : null}
            <Button variant="success" title="I am safe now" onPress={() => finish('resolve')} />
          </View>
        </View>
      </Modal>
    </>
  );
}
