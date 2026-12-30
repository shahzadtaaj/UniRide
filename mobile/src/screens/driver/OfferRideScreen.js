// UC-03 Post ride offer (one-time or recurring)
import { useEffect, useState } from 'react';
import { Alert, Platform, Text } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { api } from '../../api';
import { useAuth } from '../../AuthContext';
import PlaceInput, { getAppConfig } from '../../components/PlaceInput';
import RouteMap from '../../components/RouteMap';
import { Button, Card, Chip, ErrorText, Input, Label, Muted, Row, Screen, ToggleRow } from '../../components/ui';
import { colors, fmtTime } from '../../theme';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function OfferRideScreen({ navigation }) {
  const { user } = useAuth();
  const maxSeats = Math.min(6, user.vehicle?.seats || 6);
  const [origin, setOrigin] = useState(null);
  const [destination, setDestination] = useState(null);
  const [time, setTime] = useState(() => {
    const d = new Date(Date.now() + 60 * 60000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    return d;
  });
  const [picker, setPicker] = useState(null);
  const [seats, setSeats] = useState(Math.min(3, maxSeats));
  const [prefs, setPrefs] = useState({ sameGenderOnly: false, noSmoking: true, luggage: false, notes: '' });
  const [recurring, setRecurring] = useState(false);
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [weeks, setWeeks] = useState(4);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAppConfig().then((c) => setDestination({ address: c.campus.name, lng: c.campus.lng, lat: c.campus.lat })).catch(() => {});
  }, []);

  // UC-03 steps 2–3: show route, duration and fare cap
  useEffect(() => {
    if (!origin || !destination) return;
    setPreview(null);
    setError('');
    api('/api/offers/preview', { method: 'POST', body: { origin, destination } })
      .then(setPreview)
      .catch((e) => setError(`Route unavailable, try again. ${e.message}`)); // E1
  }, [origin, destination]);

  const onPick = (event, d) => {
    if (Platform.OS === 'android') setPicker(null);
    if (event.type !== 'dismissed' && d) setTime(d);
  };

  const submit = async () => {
    setError('');
    if (time < new Date()) return setError('Departure time is in the past'); // E2
    setBusy(true);
    try {
      const r = await api('/api/offers', {
        method: 'POST',
        body: {
          origin,
          destination,
          departureTime: time.toISOString(),
          seats,
          preferences: prefs,
          ...(recurring ? { recurringDays: days, weeks } : {}),
        },
      });
      Alert.alert('Ride posted 🎉', r.message, [{ text: 'OK', onPress: () => navigation.navigate('MyRidesTab', { tab: 'driver' }) }]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PlaceInput label="Starting from" value={origin} onChange={setOrigin} placeholder="Where do you start?" />
      <PlaceInput label="Going to" value={destination} onChange={setDestination} />

      {preview ? (
        <>
          <RouteMap route={preview.route} markers={[{ coord: [origin.lng, origin.lat], title: 'Start', color: colors.green }, { coord: [destination.lng, destination.lat], title: 'End', color: colors.red }]} />
          <Card style={{ backgroundColor: colors.primaryLight, borderColor: colors.primaryLight }}>
            <Text style={{ fontWeight: '700' }}>
              {preview.distanceKm} km · ~{preview.durationMin} min {preview.estimated ? '(estimated)' : ''}
            </Text>
            <Muted>
              Riders pay {preview.currency} {preview.perKmRate}/km for their part of the trip. Total collected never exceeds {preview.currency} {preview.costCap} (your estimated fuel cost) —
              UniRide is cost-sharing, not a taxi service.
            </Muted>
          </Card>
        </>
      ) : null}

      <Card>
        <Label>Departure</Label>
        <Row>
          <Button small variant="light" title={`📅 ${time.toLocaleDateString()}`} onPress={() => setPicker('date')} style={{ flex: 1 }} />
          <Button small variant="light" title={`🕒 ${fmtTime(time)}`} onPress={() => setPicker('time')} style={{ flex: 1 }} />
        </Row>
        {picker ? <DateTimePicker value={time} mode={picker} minimumDate={new Date()} onChange={onPick} /> : null}
        {picker && Platform.OS === 'ios' ? <Button small variant="ghost" title="Done" onPress={() => setPicker(null)} /> : null}
        <ToggleRow label="Repeat weekly" hint="Create the same ride on selected days" value={recurring} onValueChange={setRecurring} />
        {recurring ? (
          <>
            <Row style={{ flexWrap: 'wrap' }}>
              {DAYS.map((d, i) => (
                <Chip key={d} label={d} active={days.includes(i)} onPress={() => setDays((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))} />
              ))}
            </Row>
            <Muted>For how many weeks?</Muted>
            <Row>
              {[1, 2, 4, 8].map((w) => (
                <Chip key={w} label={`${w} wk`} active={weeks === w} onPress={() => setWeeks(w)} />
              ))}
            </Row>
          </>
        ) : null}
      </Card>

      <Card>
        <Label>Seats to offer</Label>
        <Row style={{ flexWrap: 'wrap' }}>
          {Array.from({ length: maxSeats }, (_, i) => i + 1).map((n) => (
            <Chip key={n} label={String(n)} active={seats === n} onPress={() => setSeats(n)} />
          ))}
        </Row>
        <ToggleRow label="Same-gender riders only" value={prefs.sameGenderOnly} onValueChange={(v) => setPrefs((p) => ({ ...p, sameGenderOnly: v }))} />
        <ToggleRow label="No smoking" value={prefs.noSmoking} onValueChange={(v) => setPrefs((p) => ({ ...p, noSmoking: v }))} />
        <ToggleRow label="Luggage allowed" value={prefs.luggage} onValueChange={(v) => setPrefs((p) => ({ ...p, luggage: v }))} />
        <Input label="Note for riders (optional)" value={prefs.notes} onChangeText={(v) => setPrefs((p) => ({ ...p, notes: v }))} placeholder="e.g. Leaving from Gate 2, AC car" maxLength={300} />
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button title="Post ride" onPress={submit} loading={busy} disabled={!origin || !destination || !preview || (recurring && !days.length)} />
    </Screen>
  );
}
