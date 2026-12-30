// UC-04 ranked search results
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, Text, View } from 'react-native';
import { api } from '../../api';
import { Avatar, Badge, Button, Card, Empty, Loading, Muted, Row, Stars } from '../../components/ui';
import { colors, fmtDate, fmtTime, shortAddress } from '../../theme';

export default function ResultsScreen({ route, navigation }) {
  const { pickup, dropoff, time, windowMinutes } = route.params;
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api('/api/rides/search', { method: 'POST', body: { pickup, dropoff, time, windowMinutes } });
      setResults(r.results);
    } catch (e) {
      setError(e.message);
      setResults((prev) => prev || []);
    }
  }, [pickup, dropoff, time, windowMinutes]);

  useEffect(() => {
    load();
  }, [load]);

  const notifyMe = async () => {
    try {
      const r = await api('/api/rides/alerts', { method: 'POST', body: { pickup, dropoff, time, windowMinutes: Math.max(60, windowMinutes) } });
      Alert.alert('Alert set', r.message);
    } catch (e) {
      Alert.alert('Could not set alert', e.message);
    }
  };

  if (!results) return <Loading />;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      data={results}
      keyExtractor={(r) => String(r.offer.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View style={{ gap: 4 }}>
          <Text style={{ fontWeight: '700', fontSize: 16 }}>
            {shortAddress(pickup.address)} → {shortAddress(dropoff.address)}
          </Text>
          <Muted>
            {fmtDate(time)} around {fmtTime(time)} (±{windowMinutes} min) · {results.length} ride(s)
          </Muted>
          {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
        </View>
      }
      ListEmptyComponent={
        <Empty title="No rides match yet" subtitle="Try widening the time window, or get notified when a driver posts a ride on your route.">
          <Button title="🔔 Notify me when a ride appears" onPress={notifyMe} />
          <Button variant="ghost" title="Change search" onPress={() => navigation.goBack()} />
        </Empty>
      }
      renderItem={({ item: r }) => (
        <Card onPress={() => navigation.navigate('OfferDetail', { offerId: r.offer.id, pickup, dropoff, result: r })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row style={{ flex: 1 }}>
              <Avatar user={r.driver} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 16 }}>{r.driver.name}</Text>
                <Stars value={r.driver.ratingAvg} count={r.driver.ratingCount} />
              </View>
            </Row>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 20, fontWeight: '800', color: colors.primary }}>
                {r.currency} {r.fare}
              </Text>
              <Muted>per seat</Muted>
            </View>
          </Row>
          <Muted>
            🚗 {r.driver.vehicle?.color} {r.driver.vehicle?.make} {r.driver.vehicle?.model}
          </Muted>
          <Text>
            Departs <Text style={{ fontWeight: '700' }}>{fmtTime(r.offer.departureTime)}</Text> · pickup ≈ {fmtTime(r.pickupEta)}
          </Text>
          <Muted numberOfLines={1}>
            {shortAddress(r.offer.origin.address)} → {shortAddress(r.offer.destination.address)}
          </Muted>
          <Row style={{ flexWrap: 'wrap' }}>
            <Badge label={`${r.offer.seatsAvailable} seat(s) left`} color={colors.green} />
            <Badge label={`${r.pickupDistanceFromRouteKm} km from route`} />
            <Badge label={`${r.riderDistanceKm} km ride`} color={colors.muted} />
            {r.offer.preferences?.sameGenderOnly ? <Badge label="Same-gender" color={colors.amber} /> : null}
            {r.alreadyRequested ? <Badge label="Requested" color={colors.amber} /> : null}
          </Row>
        </Card>
      )}
    />
  );
}
