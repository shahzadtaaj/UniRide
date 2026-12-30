// FR-1.6 up to 3 emergency contacts (UC-01 step 6 when shown during onboarding)
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '../../api';
import { useAuth } from '../../AuthContext';
import { Button, Card, ErrorText, Input, Muted, Row, Screen, Title } from '../../components/ui';

export default function EmergencyContactsScreen({ navigation, onboarding }) {
  const { user, setUser } = useAuth();
  const [contacts, setContacts] = useState(user.emergencyContacts?.length ? user.emergencyContacts.map(({ name, phone, relation }) => ({ name, phone, relation: relation || '' })) : [{ name: '', phone: '+92', relation: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (i, k, v) => setContacts((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  const save = async () => {
    setError('');
    const filled = contacts.filter((c) => c.name.trim() || c.phone.trim().length > 3);
    if (!filled.length) return setError('Add at least one emergency contact');
    setBusy(true);
    try {
      const r = await api('/api/users/me/emergency-contacts', { method: 'PUT', body: { contacts: filled } });
      setUser(r.user);
      if (!onboarding) {
        Alert.alert('Saved', 'Your emergency contacts were updated.');
        navigation?.goBack();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={onboarding ? ['top', 'bottom'] : ['bottom']}>
      {onboarding ? <Title>One last step</Title> : null}
      <Muted>When you press SOS, these people get an SMS with your live location, the driver's details and the car plate.</Muted>
      {contacts.map((c, i) => (
        <Card key={i}>
          <Input label={`Contact ${i + 1} name`} value={c.name} onChangeText={(v) => update(i, 'name', v)} placeholder="e.g. Ammi" />
          <Input label="Phone" value={c.phone} onChangeText={(v) => update(i, 'phone', v)} keyboardType="phone-pad" />
          <Input label="Relation (optional)" value={c.relation} onChangeText={(v) => update(i, 'relation', v)} placeholder="Mother, brother, friend…" />
          {contacts.length > 1 ? <Button small variant="ghost" title="Remove" onPress={() => setContacts((cs) => cs.filter((_, j) => j !== i))} /> : null}
        </Card>
      ))}
      <Row>
        {contacts.length < 3 ? <Button small variant="light" title="+ Add another" onPress={() => setContacts((cs) => [...cs, { name: '', phone: '+92', relation: '' }])} style={{ flex: 1 }} /> : null}
      </Row>
      <ErrorText>{error}</ErrorText>
      <Button title={onboarding ? 'Save and continue' : 'Save'} onPress={save} loading={busy} />
    </Screen>
  );
}
