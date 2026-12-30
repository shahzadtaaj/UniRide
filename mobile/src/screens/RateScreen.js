// UC-11 Rate & review (low ratings ask for a reason and offer to report)
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { api } from '../api';
import { Avatar, Button, Chip, ErrorText, Input, Muted, Row, Screen, Title } from '../components/ui';
import { colors } from '../theme';

const REASONS = ['Late', 'Unsafe driving', 'Rude behaviour', 'Did not follow route', 'Vehicle condition', 'Other'];

export default function RateScreen({ route, navigation }) {
  const { offerId, user: other, role } = route.params;
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      const r = await api('/api/ratings', { method: 'POST', body: { offerId, toUserId: other.id, stars, comment: comment || undefined, reason: reason || undefined } });
      if (r.suggestReport) {
        Alert.alert('Sorry about that', 'Would you like to report this user to the UniRide safety team?', [
          { text: 'No thanks', onPress: () => navigation.goBack() },
          { text: 'Report', onPress: () => navigation.replace('Report', { userId: other.id, name: other.name, offerId }) },
        ]);
      } else {
        navigation.goBack();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar user={other} size={72} />
        <Title>How was your trip with {other.name.split(' ')[0]}?</Title>
        <Muted>Rate your {role}. Ratings become visible once you both rate, or after 48 hours.</Muted>
        <Row>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} onPress={() => setStars(n)} accessibilityLabel={`${n} stars`} hitSlop={6}>
              <Text style={{ fontSize: 42, color: n <= stars ? colors.amber : colors.line }}>★</Text>
            </Pressable>
          ))}
        </Row>
      </View>
      {stars > 0 && stars <= 2 ? (
        <>
          <Muted>What went wrong?</Muted>
          <Row style={{ flexWrap: 'wrap' }}>
            {REASONS.map((r) => (
              <Chip key={r} label={r} active={reason === r} onPress={() => setReason(r)} color={colors.red} />
            ))}
          </Row>
        </>
      ) : null}
      <Input label="Comment (optional)" value={comment} onChangeText={setComment} multiline maxLength={500} placeholder="Share something helpful for other students" style={{ minHeight: 80 }} />
      <ErrorText>{error}</ErrorText>
      <Button title="Submit rating" onPress={submit} loading={busy} disabled={!stars || (stars <= 2 && !reason)} />
    </Screen>
  );
}
