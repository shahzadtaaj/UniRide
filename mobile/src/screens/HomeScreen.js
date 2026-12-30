// Home: rider search (UC-04) or driver dashboard, plus active trip, pending ratings and SOS.
import { useCallback, useState } from 'react';
import { Alert, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import PlaceInput, { getAppConfig } from '../components/PlaceInput';
import SosButton from '../components/SosButton';
import { Badge, Button, Card, Chip, Muted, Row, Title } from '../components/ui';
import { colors, fmtDateTime, fmtTime, shortAddress } from '../theme';

const WINDOWS = [10, 20, 40, 60];

export default function HomeScreen({ navigation }) {
  const { user, mode, setMode } = useAuth();
  const [pickup, setPickup] = useState(null);
  const [dropoff, setDropoff] = useState(null);
  const [time, setTime] = useState(() => new Date(Date.now() + 30 * 60000));
  const [windowMin, setWindowMin] = useState(20);
  const [picker, setPicker] = useState(null); // 'date' | 'time'
  const [active, setActive] = useState(null);
  const [pendingRatings, setPendingRatings] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [mine, offers, ratings] = await Promise.all([
        api('/api/requests/mine'),
        user.isDriver ? api('/api/offers/mine') : Promise.resolve({ offers: [] }),
        api('/api/ratings/pending'),
      ]);
      const riderTrip = mine.requests.find((r) => ['accepted', 'boarded'].includes(r.status));
      const driverTrip = offers.offers.find((o) => o.status === 'in_progress') || offers.offers.find((o) => (o.requestCounts?.accepted || 0) + (o.requestCounts?.boarded || 0) > 0);
      setActive(driverTrip ? { kind: 'driver', offer: driverTrip } : riderTrip ? { kind: 'rider', offer: riderTrip.offer, request: riderTrip } : null);
      setPendingRatings(ratings.pending);
    } catch {}
  }, [user.isDriver]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Default destination to campus on first open
  useFocusEffect(
    useCallback(() => {
      if (!dropoff) getAppConfig().then((c) => setDropoff({ address: c.campus.name, lng: c.campus.lng, lat: c.campus.lat })).catch(() => {});
    }, [dropoff])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const search = () => {
    if (!pickup || !dropoff) return Alert.alert('Where to?', 'Choose a pickup point and destination');
    navigation.navigate('Results', { pickup, dropoff, time: time.toISOString(), windowMinutes: windowMin });
  };

  const swap = () => {
    setPickup(dropoff);
    setDropoff(pickup);
  };

  const onPick = (event, d) => {
    if (Platform.OS === 'android') setPicker(null);
    if (event.type === 'dismissed' || !d) return;
    setTime(d);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Muted>Assalam-o-Alaikum,</Muted>
            <Title>{user.name.split(' ')[0]} 👋</Title>
          </View>
          {active ? <SosButton compact offerId={active.offer?.id} /> : null}
        </Row>

        <Row>
          <Chip label="I need a ride" active={mode === 'rider'} onPress={() => setMode('rider')} />
          <Chip label="I'm driving" active={mode === 'driver'} onPress={() => setMode('driver')} />
        </Row>

        {active ? (
          <Card onPress={() => navigation.navigate('Trip', { offerId: active.offer.id })} style={{ borderColor: colors.green, borderWidth: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', fontSize: 16 }}>{active.offer.status === 'in_progress' ? '🟢 Trip in progress' : '📅 Upcoming confirmed ride'}</Text>
              <Badge label={active.kind === 'driver' ? 'Driving' : 'Riding'} color={colors.green} />
            </Row>
            <Text>
              {shortAddress(active.offer.origin.address)} → {shortAddress(active.offer.destination.address)}
            </Text>
            <Muted>{fmtDateTime(active.offer.departureTime)} · Tap to open live trip</Muted>
          </Card>
        ) : null}

        {pendingRatings.length ? (
          <Card onPress={() => navigation.navigate('Rate', pendingRatings[0])} style={{ backgroundColor: colors.amberLight, borderColor: colors.amberLight }}>
            <Text style={{ fontWeight: '700' }}>⭐ Rate your trip with {pendingRatings[0].user.name}</Text>
            <Muted>Ratings keep UniRide safe. You have 48 hours after a trip.</Muted>
          </Card>
        ) : null}

        {mode === 'rider' ? (
          <Card>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>Find a ride</Text>
            <PlaceInput label="Pickup" value={pickup} onChange={setPickup} placeholder="Where should the driver pick you up?" />
            <Button small variant="ghost" title="⇅ Swap" onPress={swap} />
            <PlaceInput label="Destination" value={dropoff} onChange={setDropoff} placeholder="Where are you going?" />
            <Row>
              <Button small variant="light" title={`📅 ${time.toLocaleDateString()}`} onPress={() => setPicker('date')} style={{ flex: 1 }} />
              <Button small variant="light" title={`🕒 ${fmtTime(time)}`} onPress={() => setPicker('time')} style={{ flex: 1 }} />
            </Row>
            {picker ? <DateTimePicker value={time} mode={picker} minimumDate={new Date()} onChange={onPick} /> : null}
            {picker && Platform.OS === 'ios' ? <Button small variant="ghost" title="Done" onPress={() => setPicker(null)} /> : null}
            <Muted>Flexible by ± minutes</Muted>
            <Row>
              {WINDOWS.map((w) => (
                <Chip key={w} label={`±${w}`} active={windowMin === w} onPress={() => setWindowMin(w)} />
              ))}
            </Row>
            <Button title="Find rides" onPress={search} />
          </Card>
        ) : user.isDriver ? (
          <Card>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>Offer your empty seats</Text>
            <Muted>
              {user.vehicle ? `${user.vehicle.color || ''} ${user.vehicle.make} ${user.vehicle.model} · ${user.vehicle.plate}` : ''}
            </Muted>
            <Button title="➕ Offer a ride" onPress={() => navigation.navigate('OfferRide')} />
            <Button variant="ghost" title="My offered rides" onPress={() => navigation.navigate('MyRidesTab', { tab: 'driver' })} />
          </Card>
        ) : (
          <Card>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>Become a UniRide driver</Text>
            {user.driverStatus === 'pending' ? (
              <Badge label="Application under review" color={colors.amber} />
            ) : (
              <>
                <Muted>Commuting with empty seats? Upload your licence and vehicle details. An admin will approve you.</Muted>
                {user.driverStatus === 'rejected' ? <Text style={{ color: colors.red }}>Previous application: {user.driverRejectReason}</Text> : null}
                <Button title="Apply to drive" onPress={() => navigation.navigate('DriverApply')} />
              </>
            )}
          </Card>
        )}

        <Card style={{ backgroundColor: colors.primaryLight, borderColor: colors.primaryLight }}>
          <Text style={{ fontWeight: '700' }}>🛡️ Safety first</Text>
          <Muted>Only verified students from your university. Share your trip live, use SOS in emergencies, and rate every ride.</Muted>
          {!user.emergencyContacts?.length ? <Button small title="Add emergency contact" onPress={() => navigation.navigate('EmergencyContacts')} /> : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
