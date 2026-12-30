// UC-06 Accept / decline requests, cancel the offer, start the trip
import { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../../api';
import { getSocket } from '../../socket';
import RouteMap from '../../components/RouteMap';
import { Avatar, Badge, Button, Card, Loading, Muted, Row, Stars } from '../../components/ui';
import { colors, fmtDateTime, fmtTime, shortAddress, STATUS_LABELS, statusColor } from '../../theme';

export default function ManageOfferScreen({ route, navigation }) {
  const { offerId } = route.params;
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/offers/${offerId}`));
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  }, [offerId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // refresh when a new request arrives
  useEffect(() => {
    const s = getSocket();
    const onN = (n) => n.data?.offerId === offerId && load();
    s?.on('notification', onN);
    return () => s?.off('notification', onN);
  }, [offerId, load]);

  const act = async (req, action, body) => {
    setBusyId(req.id);
    try {
      await api(`/api/requests/${req.id}/${action}`, { method: 'POST', body: body || {} });
      await load();
    } catch (e) {
      Alert.alert('Could not update', e.message);
      load();
    } finally {
      setBusyId(null);
    }
  };

  const decline = (req) =>
    Alert.alert('Decline request?', 'Optionally choose a reason', [
      { text: 'Route does not suit', onPress: () => act(req, 'decline', { reason: 'Route does not suit' }) },
      { text: 'Car is full', onPress: () => act(req, 'decline', { reason: 'Car is full' }) },
      { text: 'No reason', onPress: () => act(req, 'decline') },
      { text: 'Back', style: 'cancel' },
    ]);

  const cancelOffer = () => {
    const confirmedCount = data.requests.filter((r) => r.status === 'accepted').length;
    const late = confirmedCount && new Date(data.offer.departureTime) - Date.now() < 30 * 60000;
    const buttons = [
      { text: 'Back', style: 'cancel' },
      { text: 'Cancel this ride', style: 'destructive', onPress: () => doCancel(false) },
    ];
    if (data.offer.seriesId) buttons.push({ text: 'Cancel all future rides in series', style: 'destructive', onPress: () => doCancel(true) });
    Alert.alert('Cancel ride?', `${confirmedCount} rider(s) will be notified.${late ? '\n\nThis is a late cancellation (< 30 min) and counts against your reliability.' : ''}`, buttons);
  };

  const doCancel = async (series) => {
    try {
      await api(`/api/offers/${offerId}/cancel`, { method: 'POST', body: { series, reason: 'Driver cancelled' } });
      navigation.goBack();
    } catch (e) {
      Alert.alert('Could not cancel', e.message);
    }
  };

  const start = async () => {
    try {
      await api(`/api/trips/${offerId}/start`, { method: 'POST' });
      navigation.replace('Trip', { offerId });
    } catch (e) {
      Alert.alert('Cannot start yet', e.message);
    }
  };

  if (!data) return <Loading />;
  const { offer, requests } = data;
  const pending = requests.filter((r) => r.status === 'pending');
  const confirmed = requests.filter((r) => ['accepted', 'boarded'].includes(r.status));
  const others = requests.filter((r) => !['pending', 'accepted', 'boarded'].includes(r.status));

  const RequestCard = ({ r }) => (
    <Card>
      <Row>
        <Avatar user={r.rider} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '700', fontSize: 16 }} onPress={() => navigation.navigate('UserProfile', { userId: r.rider.id })}>
            {r.rider.name}
          </Text>
          <Stars value={r.rider.ratingAvg} count={r.rider.ratingCount} />
          <Muted>
            {r.rider.department || 'Student'} {r.rider.noShows ? `· ${r.rider.noShows} no-show(s)` : ''}
          </Muted>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontWeight: '800', color: colors.primary }}>{offer.currency} {r.fare}</Text>
          <Badge label={STATUS_LABELS[r.status]} color={statusColor(r.status)} />
        </View>
      </Row>
      <Muted>
        📍 {r.pickup.approximate ? 'Near ' : ''}
        {shortAddress(r.pickup.address)} → {shortAddress(r.dropoff.address)}
      </Muted>
      <Muted>
        {r.riderDistanceKm} km · detour ≈ {r.detourKm} km{r.pickup.approximate ? ' · exact address shown after you accept' : ''}
      </Muted>
      {r.message ? <Text style={{ fontStyle: 'italic' }}>“{r.message}”</Text> : null}
      {r.status === 'pending' ? (
        <>
          <Muted>Expires at {fmtTime(r.expiresAt)}</Muted>
          <Row>
            <Button small variant="success" title="Accept" onPress={() => act(r, 'accept')} loading={busyId === r.id} style={{ flex: 1 }} disabled={offer.seatsAvailable < 1} />
            <Button small variant="ghost" title="Decline" onPress={() => decline(r)} style={{ flex: 1 }} />
          </Row>
        </>
      ) : null}
      {r.status === 'accepted' && offer.status === 'open' ? (
        <Row>
          <Button small variant="light" title="Chat" onPress={() => navigation.navigate('Chat', { offerId })} style={{ flex: 1 }} />
          <Button small variant="ghost" title="Remove rider" onPress={() => Alert.alert('Remove rider?', 'They will be notified.', [{ text: 'Back' }, { text: 'Remove', style: 'destructive', onPress: () => act(r, 'cancel', { reason: 'Removed by driver' }) }])} style={{ flex: 1 }} />
        </Row>
      ) : null}
    </Card>
  );

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <RouteMap route={offer.route} height={180} />
      <Card>
        <Text style={{ fontWeight: '700', fontSize: 16 }}>{fmtDateTime(offer.departureTime)}</Text>
        <Muted>
          {shortAddress(offer.origin.address)} → {shortAddress(offer.destination.address)} · {offer.distanceKm} km
        </Muted>
        <Row>
          <Badge label={STATUS_LABELS[offer.status]} color={statusColor(offer.status)} />
          <Badge label={`${offer.seatsAvailable}/${offer.seatsTotal} seats free`} color={colors.green} />
          {offer.seriesId ? <Badge label="Recurring" color={colors.muted} /> : null}
        </Row>
      </Card>

      {offer.status === 'open' ? <Button title={`Start trip${confirmed.length ? ` with ${confirmed.length} rider(s)` : ''}`} variant="success" onPress={start} disabled={!confirmed.length} /> : null}
      {offer.status === 'in_progress' ? <Button title="Open live trip" variant="success" onPress={() => navigation.navigate('Trip', { offerId })} /> : null}

      <Text style={{ fontWeight: '700', fontSize: 16 }}>Requests ({pending.length})</Text>
      {pending.length ? pending.map((r) => <RequestCard key={r.id} r={r} />) : <Muted>No pending requests yet. Riders on your route will find this ride.</Muted>}

      <Text style={{ fontWeight: '700', fontSize: 16 }}>Confirmed riders ({confirmed.length})</Text>
      {confirmed.map((r) => (
        <RequestCard key={r.id} r={r} />
      ))}

      {others.length ? <Text style={{ fontWeight: '700', fontSize: 16 }}>History</Text> : null}
      {others.map((r) => (
        <RequestCard key={r.id} r={r} />
      ))}

      {offer.status === 'open' ? <Button variant="danger" title="Cancel ride" onPress={cancelOffer} /> : null}
    </ScrollView>
  );
}
