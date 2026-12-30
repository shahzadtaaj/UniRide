// UC-05 Request ride (with UC-07 fare shown before confirming)
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api } from '../../api';
import PlaceInput from '../../components/PlaceInput';
import RouteMap from '../../components/RouteMap';
import { Avatar, Badge, Button, Card, ErrorText, Input, Loading, Muted, Row, Screen, Stars } from '../../components/ui';
import { colors, fmtDateTime, fmtTime, shortAddress } from '../../theme';

export default function OfferDetailScreen({ route, navigation }) {
  const { offerId } = route.params;
  const [detail, setDetail] = useState(null);
  const [pickup, setPickup] = useState(route.params.pickup);
  const [dropoff, setDropoff] = useState(route.params.dropoff);
  const [quote, setQuote] = useState(route.params.result || null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/api/offers/${offerId}`).then(setDetail).catch((e) => setError(e.message));
  }, [offerId]);

  // Re-quote whenever pickup / drop-off change
  useEffect(() => {
    if (!pickup || !dropoff) return;
    setError('');
    api('/api/rides/quote', { method: 'POST', body: { offerId, pickup, dropoff } })
      .then(setQuote)
      .catch((e) => {
        setQuote(null);
        setError(e.message);
      });
  }, [offerId, pickup, dropoff]);

  const request = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/api/requests', { method: 'POST', body: { offerId, pickup, dropoff, message: message || undefined } });
      Alert.alert('Request sent', 'The driver has 15 minutes to respond. We will notify you.', [
        { text: 'OK', onPress: () => navigation.navigate('MyRidesTab', { tab: 'rider' }) },
      ]);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) Alert.alert('Not available', e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!detail) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />;
  const { offer, driver, myRequest } = detail;
  const v = driver.vehicle || {};

  return (
    <Screen>
      <RouteMap
        route={offer.route}
        markers={[
          ...(pickup ? [{ coord: [pickup.lng, pickup.lat], title: 'Your pickup', color: colors.green }] : []),
          ...(dropoff ? [{ coord: [dropoff.lng, dropoff.lat], title: 'Your drop-off', color: colors.red }] : []),
        ]}
      />
      <Card onPress={() => navigation.navigate('UserProfile', { userId: driver.id })}>
        <Row>
          <Avatar user={driver} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', fontSize: 17 }}>{driver.name}</Text>
            <Stars value={driver.ratingAvg} count={driver.ratingCount} />
            <Muted>
              {driver.department || 'Student'} · {driver.tripsCompleted} trips {driver.verified ? '· ✅ Verified' : ''}
            </Muted>
          </View>
        </Row>
        <Muted>
          🚗 {v.color} {v.make} {v.model} · plate shown after confirmation
        </Muted>
      </Card>

      <Card>
        <Text style={{ fontWeight: '700' }}>{fmtDateTime(offer.departureTime)}</Text>
        <Muted>
          {shortAddress(offer.origin.address)} → {shortAddress(offer.destination.address)} · {offer.distanceKm} km · ~{offer.durationMin} min
        </Muted>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge label={`${offer.seatsAvailable}/${offer.seatsTotal} seats`} color={colors.green} />
          {offer.preferences?.noSmoking ? <Badge label="No smoking" color={colors.muted} /> : null}
          {offer.preferences?.luggage ? <Badge label="Luggage OK" color={colors.muted} /> : null}
          {offer.preferences?.sameGenderOnly ? <Badge label="Same-gender only" color={colors.amber} /> : null}
        </Row>
        {offer.preferences?.notes ? <Muted>“{offer.preferences.notes}”</Muted> : null}
      </Card>

      <PlaceInput label="Your pickup point" value={pickup} onChange={setPickup} />
      <PlaceInput label="Your drop-off point" value={dropoff} onChange={setDropoff} />

      {quote ? (
        <Card style={{ backgroundColor: colors.primaryLight, borderColor: colors.primaryLight }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700' }}>Your fare (cost-sharing)</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.primary }}>
              {quote.currency} {quote.fare}
            </Text>
          </Row>
          <Muted>
            {quote.fareBreakdown.riderDistanceKm} km × {quote.currency} {quote.fareBreakdown.perKmRate}/km
            {quote.fareBreakdown.capped ? ' · reduced so the total never exceeds the trip’s fuel cost' : ''}
            {quote.fareBreakdown.estimated ? ' · estimated (maps unavailable)' : ''}
          </Muted>
          <Muted>Pickup ≈ {fmtTime(quote.pickupEta)} · The fare is locked when the driver accepts. Pay the driver directly.</Muted>
        </Card>
      ) : null}

      {myRequest && ['pending', 'accepted', 'boarded'].includes(myRequest.status) ? (
        <Card>
          <Text style={{ fontWeight: '700' }}>You already have a {myRequest.status} request for this ride.</Text>
          <Button variant="light" title="Open my rides" onPress={() => navigation.navigate('MyRidesTab', { tab: 'rider' })} />
        </Card>
      ) : (
        <>
          <Input label="Message to driver (optional)" value={message} onChangeText={setMessage} placeholder="e.g. I'll wait at the main gate" maxLength={300} />
          <ErrorText>{error}</ErrorText>
          <Button title={quote ? `Request seat · ${quote.currency} ${quote.fare}` : 'Request seat'} onPress={request} loading={busy} disabled={!quote || offer.seatsAvailable < 1} />
        </>
      )}
      <Button variant="ghost" title="Report this driver" onPress={() => navigation.navigate('Report', { userId: driver.id, name: driver.name, offerId })} />
    </Screen>
  );
}
