import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { Avatar, Badge, Button, Card, Chip, Empty, Muted, Row } from '../components/ui';
import { colors, fmtDateTime, shortAddress, STATUS_LABELS, statusColor } from '../theme';

export default function MyRidesScreen({ navigation, route }) {
  const { user } = useAuth();
  const [tab, setTab] = useState(route.params?.tab || 'rider');
  const [scope, setScope] = useState('upcoming');
  const [items, setItems] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (route.params?.tab) setTab(route.params.tab);
  }, [route.params?.tab]);

  const load = useCallback(async () => {
    try {
      if (tab === 'driver') setItems((await api(`/api/offers/mine?scope=${scope}`)).offers);
      else setItems((await api(`/api/requests/mine?scope=${scope}`)).requests);
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  }, [tab, scope]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const cancelRequest = (r) =>
    Alert.alert('Cancel request?', r.status === 'accepted' && new Date(r.offer.departureTime) - Date.now() < 30 * 60000 ? 'Less than 30 minutes to departure — this counts as a late cancellation.' : 'The driver will be notified.', [
      { text: 'Back' },
      {
        text: 'Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/api/requests/${r.id}/cancel`, { method: 'POST', body: { reason: 'Rider cancelled' } });
            load();
          } catch (e) {
            Alert.alert('Could not cancel', e.message);
          }
        },
      },
    ]);

  const renderRider = ({ item: r }) => (
    <Card onPress={() => (['accepted', 'boarded', 'completed'].includes(r.status) ? navigation.navigate('Trip', { offerId: r.offer.id }) : null)}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '700' }}>{fmtDateTime(r.offer?.departureTime)}</Text>
        <Badge label={STATUS_LABELS[r.status]} color={statusColor(r.status)} />
      </Row>
      <Row>
        <Avatar user={r.driver} size={36} />
        <View style={{ flex: 1 }}>
          <Text>{r.driver?.name}</Text>
          <Muted numberOfLines={1}>
            {shortAddress(r.pickup.address)} → {shortAddress(r.dropoff.address)}
          </Muted>
        </View>
        <Text style={{ fontWeight: '800', color: colors.primary }}>
          {r.offer?.currency} {r.fare}
        </Text>
      </Row>
      {r.status === 'declined' && r.declineReason ? <Muted>Reason: {r.declineReason}</Muted> : null}
      {r.status === 'cancelled' && r.cancelReason ? <Muted>{r.cancelledBy === 'rider' ? 'You cancelled' : r.cancelReason}</Muted> : null}
      {['pending', 'accepted'].includes(r.status) && r.offer?.status === 'open' ? (
        <Row>
          {r.status === 'accepted' ? <Button small variant="light" title="Open trip" onPress={() => navigation.navigate('Trip', { offerId: r.offer.id })} style={{ flex: 1 }} /> : null}
          <Button small variant="ghost" title={r.status === 'pending' ? 'Withdraw request' : 'Cancel seat'} onPress={() => cancelRequest(r)} style={{ flex: 1 }} />
        </Row>
      ) : null}
    </Card>
  );

  const renderDriver = ({ item: o }) => {
    const c = o.requestCounts || {};
    return (
      <Card onPress={() => navigation.navigate(o.status === 'in_progress' ? 'Trip' : 'ManageOffer', { offerId: o.id })}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '700' }}>{fmtDateTime(o.departureTime)}</Text>
          <Badge label={STATUS_LABELS[o.status]} color={statusColor(o.status)} />
        </Row>
        <Muted numberOfLines={1}>
          {shortAddress(o.origin.address)} → {shortAddress(o.destination.address)}
        </Muted>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge label={`${o.seatsAvailable}/${o.seatsTotal} seats free`} color={colors.green} />
          {c.pending ? <Badge label={`${c.pending} new request(s)`} color={colors.amber} /> : null}
          {c.accepted || c.boarded ? <Badge label={`${(c.accepted || 0) + (c.boarded || 0)} confirmed`} /> : null}
          {o.seriesId ? <Badge label="Recurring" color={colors.muted} /> : null}
        </Row>
      </Card>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={{ padding: 16, paddingBottom: 0, gap: 8 }}>
        <Text style={{ fontSize: 22, fontWeight: '800' }}>My rides</Text>
        {user.isDriver ? (
          <Row>
            <Chip label="As rider" active={tab === 'rider'} onPress={() => setTab('rider')} />
            <Chip label="As driver" active={tab === 'driver'} onPress={() => setTab('driver')} />
          </Row>
        ) : null}
        <Row>
          <Chip label="Upcoming" active={scope === 'upcoming'} onPress={() => setScope('upcoming')} color={colors.text} />
          <Chip label="Past" active={scope === 'past'} onPress={() => setScope('past')} color={colors.text} />
        </Row>
      </View>
      <FlatList
        data={items}
        keyExtractor={(i) => String(i.id)}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        renderItem={tab === 'driver' ? renderDriver : renderRider}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          <Empty title={scope === 'upcoming' ? 'No upcoming rides' : 'No past rides yet'} subtitle={tab === 'driver' ? 'Offer a ride from the Home screen.' : 'Find a ride from the Home screen.'} />
        }
      />
    </SafeAreaView>
  );
}
