// UC-08 trip lifecycle + UC-09 live share + UC-10 SOS, for both driver and rider
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { api, fileUrl } from '../api';
import { emitAck, getSocket } from '../socket';
import RouteMap from '../components/RouteMap';
import SosButton from '../components/SosButton';
import { Avatar, Badge, Button, Card, Loading, Muted, Row, Stars } from '../components/ui';
import { colors, fmtDateTime, fmtTime, shortAddress, STATUS_LABELS, statusColor } from '../theme';

export default function TripScreen({ route, navigation }) {
  const { offerId } = route.params;
  const [trip, setTrip] = useState(null);
  const [car, setCar] = useState(null);
  const [offRoute, setOffRoute] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(null);
  const watcher = useRef(null);
  const queue = useRef([]); // UC-08 E1: points collected while offline

  const load = useCallback(async () => {
    try {
      const t = await api(`/api/trips/${offerId}`);
      setTrip(t);
      if (t.offer.lastLocation) setCar(t.offer.lastLocation);
      return t;
    } catch (e) {
      Alert.alert('Trip', e.message);
    }
  }, [offerId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Real-time updates
  useEffect(() => {
    const s = getSocket();
    if (!s) return;
    const join = () => emitAck('trip:join', { offerId });
    join();
    const onLoc = (p) => {
      if (String(p.offerId) !== String(offerId)) return;
      setCar(p.location);
      setOffRoute(!!p.offRoute);
    };
    const onUpdate = (p) => String(p.offerId) === String(offerId) && load();
    s.on('connect', join);
    s.on('trip:location', onLoc);
    s.on('trip:update', onUpdate);
    return () => {
      s.emit('trip:leave', { offerId });
      s.off('connect', join);
      s.off('trip:location', onLoc);
      s.off('trip:update', onUpdate);
    };
  }, [offerId, load]);

  // Driver streams GPS while the trip is in progress
  const isDriver = trip?.isDriver;
  const status = trip?.offer.status;
  useEffect(() => {
    if (!isDriver || status !== 'in_progress') return;
    let cancelled = false;
    (async () => {
      const { status: perm } = await Location.requestForegroundPermissionsAsync();
      if (perm !== 'granted') return Alert.alert('Location needed', 'Riders and their families follow the trip live. Please allow location access.');
      watcher.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 10 }, async (pos) => {
        if (cancelled) return;
        const point = { lng: pos.coords.longitude, lat: pos.coords.latitude, speed: pos.coords.speed, heading: pos.coords.heading, at: new Date(pos.timestamp).toISOString() };
        setCar([point.lng, point.lat]);
        queue.current.push(point);
        const batch = queue.current.slice(-200);
        let r = await emitAck('trip:location', { offerId, points: batch });
        if (!r.ok) {
          r = await api(`/api/trips/${offerId}/location`, { method: 'POST', body: { points: batch } }).then(() => ({ ok: true })).catch(() => ({ ok: false }));
        }
        if (r.ok) queue.current = [];
      });
    })();
    return () => {
      cancelled = true;
      watcher.current?.remove();
      watcher.current = null;
    };
  }, [isDriver, status, offerId]);

  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (e) {
      Alert.alert('Could not update', e.message);
    } finally {
      setBusy(null);
    }
  };

  const shareTrip = async () => {
    try {
      const r = await api('/api/share', { method: 'POST', body: { offerId } });
      await Share.share({ message: `Follow my UniRide trip live: ${r.url}` });
    } catch (e) {
      Alert.alert('Share failed', e.message);
    }
  };

  const complete = () => {
    const notBoarded = trip.riders.filter((r) => r.status === 'accepted');
    const finish = (force) =>
      run('complete', async () => {
        await api(`/api/trips/${offerId}/complete`, { method: 'POST', body: { force } });
        Alert.alert('Trip completed', 'Thanks for sharing your ride! Please rate your riders.', [{ text: 'Rate now', onPress: () => navigation.navigate('Home') }]);
      });
    if (notBoarded.length) {
      Alert.alert('Some riders never boarded', `${notBoarded.map((r) => r.rider.name).join(', ')} will be marked as no-show.`, [{ text: 'Back' }, { text: 'Complete anyway', onPress: () => finish(true) }]);
    } else finish(false);
  };

  const noShow = (r) =>
    Alert.alert('Mark as no-show?', `Only do this after waiting at least 5 minutes at the pickup point. This affects ${r.rider.name}'s reliability.`, [
      { text: 'Back' },
      { text: 'No-show', style: 'destructive', onPress: () => run(`ns${r.id}`, () => api(`/api/trips/${offerId}/no-show/${r.id}`, { method: 'POST' })) },
    ]);

  const cancelMine = () =>
    Alert.alert('Cancel your seat?', new Date(trip.offer.departureTime) - Date.now() < 30 * 60000 ? 'Less than 30 minutes to departure — this counts as a late cancellation.' : 'The driver will be notified.', [
      { text: 'Back' },
      {
        text: 'Cancel seat',
        style: 'destructive',
        onPress: () => run('cancel', async () => {
          await api(`/api/requests/${trip.myRequest.id}/cancel`, { method: 'POST', body: { reason: 'Rider cancelled' } });
          navigation.goBack();
        }),
      },
    ]);

  if (!trip) return <Loading />;
  const { offer, driver, riders, myRequest } = trip;
  const v = driver.vehicle || {};
  const active = ['open', 'in_progress'].includes(offer.status);
  const markers = isDriver
    ? riders.filter((r) => ['accepted', 'boarded'].includes(r.status)).flatMap((r) => [
        { coord: r.pickup.location.coordinates, title: `Pick up ${r.rider.name}`, color: colors.green },
        { coord: r.dropoff.location.coordinates, title: `Drop ${r.rider.name}`, color: colors.red },
      ])
    : myRequest
      ? [
          { coord: myRequest.pickup.location.coordinates, title: 'Your pickup', color: colors.green },
          { coord: myRequest.dropoff.location.coordinates, title: 'Your drop-off', color: colors.red },
        ]
      : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 120 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        {offRoute ? (
          <Card style={{ backgroundColor: colors.redLight, borderColor: colors.red }}>
            <Text style={{ color: colors.red, fontWeight: '700' }}>⚠️ The car is off the planned route</Text>
            <Muted>If you feel unsafe, hold the SOS button.</Muted>
          </Card>
        ) : null}
        <RouteMap route={offer.route} markers={markers} car={car} height={280} follow={offer.status === 'in_progress'} />

        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', fontSize: 16 }}>{fmtDateTime(offer.departureTime)}</Text>
            <Badge label={STATUS_LABELS[offer.status]} color={statusColor(offer.status)} />
          </Row>
          <Muted>
            {shortAddress(offer.origin.address)} → {shortAddress(offer.destination.address)} · ~{offer.durationMin} min
          </Muted>
        </Card>

        {!isDriver ? (
          <Card>
            <Row>
              <Avatar user={driver} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 16 }}>{driver.name}</Text>
                <Stars value={driver.ratingAvg} count={driver.ratingCount} />
              </View>
            </Row>
            {/* FR-5.7: plate + vehicle photo before pickup */}
            <Row style={{ justifyContent: 'space-between' }}>
              <Text>
                {v.color} {v.make} {v.model}
              </Text>
              <Text style={{ borderWidth: 2, borderColor: colors.text, borderRadius: 6, paddingHorizontal: 8, fontWeight: '800', letterSpacing: 1 }}>{v.plate}</Text>
            </Row>
            {v.photoUrl ? <Image source={{ uri: fileUrl(v.photoUrl) }} style={{ width: '100%', height: 150, borderRadius: 12 }} /> : null}
            {myRequest ? (
              <>
                <Muted>
                  Your pickup: {shortAddress(myRequest.pickup.address)} · Fare {offer.currency} {myRequest.fare} (pay driver directly)
                </Muted>
                <Badge label={STATUS_LABELS[myRequest.status]} color={statusColor(myRequest.status)} />
                {myRequest.status === 'accepted' && active ? (
                  <Button variant="success" title="I'm in the car" loading={busy === 'board'} onPress={() => run('board', () => api(`/api/requests/${myRequest.id}/board`, { method: 'POST' }))} />
                ) : null}
              </>
            ) : null}
          </Card>
        ) : (
          <>
            <Text style={{ fontWeight: '700', fontSize: 16 }}>Riders</Text>
            {riders.map((r) => (
              <Card key={r.id}>
                <Row>
                  <Avatar user={r.rider} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700' }}>{r.rider.name}</Text>
                    <Muted>
                      {shortAddress(r.pickup.address)} → {shortAddress(r.dropoff.address)}
                    </Muted>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontWeight: '700' }}>
                      {offer.currency} {r.fare}
                    </Text>
                    <Badge label={STATUS_LABELS[r.status]} color={statusColor(r.status)} />
                  </View>
                </Row>
                {r.status === 'accepted' && active ? (
                  <Row>
                    <Button small variant="success" title="Rider boarded" loading={busy === `b${r.id}`} onPress={() => run(`b${r.id}`, () => api(`/api/requests/${r.id}/board`, { method: 'POST' }))} style={{ flex: 1 }} />
                    <Button small variant="ghost" title="No-show" loading={busy === `ns${r.id}`} onPress={() => noShow(r)} style={{ flex: 1 }} />
                  </Row>
                ) : null}
                <Button small variant="ghost" title={`Report ${r.rider.name.split(' ')[0]}`} onPress={() => navigation.navigate('Report', { userId: r.rider.id, name: r.rider.name, offerId })} />
                {r.status === 'boarded' && offer.status === 'in_progress' ? (
                  <Button small title="Drop-off complete" loading={busy === `d${r.id}`} onPress={() => run(`d${r.id}`, () => api(`/api/trips/${offerId}/dropoff/${r.id}`, { method: 'POST' }))} />
                ) : null}
              </Card>
            ))}
          </>
        )}

        {active ? (
          <Row>
            <Button variant="light" title="💬 Chat" onPress={() => navigation.navigate('Chat', { offerId })} style={{ flex: 1 }} />
            {!isDriver ? <Button variant="light" title="📤 Share trip" onPress={shareTrip} style={{ flex: 1 }} /> : null}
          </Row>
        ) : null}

        {isDriver && offer.status === 'open' ? (
          <Button variant="success" title="Start trip" loading={busy === 'start'} onPress={() => run('start', () => api(`/api/trips/${offerId}/start`, { method: 'POST' }))} />
        ) : null}
        {isDriver && offer.status === 'in_progress' ? <Button title="Complete trip" loading={busy === 'complete'} onPress={complete} /> : null}
        {isDriver && offer.status === 'open' ? <Button variant="ghost" title="Manage requests" onPress={() => navigation.navigate('ManageOffer', { offerId })} /> : null}
        {!isDriver && myRequest?.status === 'accepted' && offer.status === 'open' ? <Button variant="ghost" title="Cancel my seat" onPress={cancelMine} /> : null}
        {offer.status === 'completed' ? <Muted style={{ textAlign: 'center' }}>Trip completed {offer.completedAt ? `at ${fmtTime(offer.completedAt)}` : ''}. Rate your trip from the Home screen.</Muted> : null}
        {!isDriver ? <Button variant="ghost" title="Report driver" onPress={() => navigation.navigate('Report', { userId: driver.id, name: driver.name, offerId })} /> : null}
      </ScrollView>

      {active ? (
        <View style={{ position: 'absolute', right: 16, bottom: 24 }}>
          <SosButton compact offerId={offerId} />
        </View>
      ) : null}
    </View>
  );
}
