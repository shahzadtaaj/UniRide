// UC-12 Report / block user
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '../api';
import { Button, Chip, ErrorText, Input, Muted, Row, Screen, Title, ToggleRow } from '../components/ui';
import { colors } from '../theme';

const CATEGORIES = [
  ['harassment', 'Harassment'],
  ['unsafe_driving', 'Unsafe driving'],
  ['no_show', 'No-show'],
  ['fake_profile', 'Fake profile'],
  ['other', 'Other'],
];

export default function ReportScreen({ route, navigation }) {
  const { userId, name, offerId } = route.params;
  const [category, setCategory] = useState('');
  const [details, setDetails] = useState('');
  const [block, setBlock] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      const r = await api('/api/reports', { method: 'POST', body: { reportedUserId: userId, offerId, category, details, block } });
      Alert.alert('Report received', `${r.message}${r.blocked ? `\n\n${name} is blocked and can no longer match with you.` : ''}`);
      navigation.goBack();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title>Report {name}</Title>
      <Muted>Reports are confidential. The safety team reviews every report and may warn, suspend or ban the user. In an emergency use SOS or call 15.</Muted>
      <Row style={{ flexWrap: 'wrap' }}>
        {CATEGORIES.map(([v, l]) => (
          <Chip key={v} label={l} active={category === v} onPress={() => setCategory(v)} color={colors.red} />
        ))}
      </Row>
      <Input label="What happened?" value={details} onChangeText={setDetails} multiline maxLength={2000} style={{ minHeight: 120, textAlignVertical: 'top' }} />
      <ToggleRow label={`Block ${name}`} hint="You won't see each other's rides or messages" value={block} onValueChange={setBlock} />
      <ErrorText>{error}</ErrorText>
      <Button variant="danger" title="Submit report" onPress={submit} loading={busy} disabled={!category} />
    </Screen>
  );
}
