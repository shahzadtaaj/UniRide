import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useAuth } from '../../AuthContext';
import { Button, Chip, ErrorText, Input, Label, Muted, Row, Screen } from '../../components/ui';
import { getAppConfig } from '../../components/PlaceInput';

const GENDERS = [
  ['female', 'Female'],
  ['male', 'Male'],
  ['other', 'Other'],
  ['undisclosed', 'Prefer not to say'],
];

export default function RegisterScreen() {
  const { register } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', phone: '+92', password: '', confirm: '', department: '', gender: 'undisclosed' });
  const [domains, setDomains] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    getAppConfig().then((c) => setDomains(c.allowedEmailDomains)).catch(() => {});
  }, []);

  const submit = async () => {
    setError('');
    if (form.password !== form.confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      const { confirm, ...body } = form;
      // RootNavigator moves to the verification screen because the new user is not verified yet
      const r = await register({ ...body, email: body.email.trim().toLowerCase() });
      if (r.devCodes) Alert.alert('Development mode', `No email/SMS service is configured.\n\nEmail code: ${r.devCodes.email}\nSMS code: ${r.devCodes.phone}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Input label="Full name" value={form.name} onChangeText={set('name')} placeholder="Ayesha Khan" autoComplete="name" />
      <Input label="University email" value={form.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" placeholder="rollno@students.ptut.pk" />
      {domains.length ? <Muted>Accepted domains: {domains.join(', ')}</Muted> : null}
      <Input label="Mobile number" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="+923001234567" />
      <Input label="Department (optional)" value={form.department} onChangeText={set('department')} placeholder="Computer Science" />
      <Label>Gender (used for optional same-gender rides)</Label>
      <Row style={{ flexWrap: 'wrap' }}>
        {GENDERS.map(([v, l]) => (
          <Chip key={v} label={l} active={form.gender === v} onPress={() => set('gender')(v)} />
        ))}
      </Row>
      <Input label="Password" value={form.password} onChangeText={set('password')} secureTextEntry placeholder="At least 10 characters" />
      <Muted>Use 10+ characters mixing upper/lowercase, numbers or symbols.</Muted>
      <Input label="Confirm password" value={form.confirm} onChangeText={set('confirm')} secureTextEntry />
      <ErrorText>{error}</ErrorText>
      <Button title="Create account" onPress={submit} loading={busy} disabled={!form.name || !form.email || !form.password} />
      <Muted style={{ textAlign: 'center' }}>We will send a code to your email and an SMS code to your phone.</Muted>
    </Screen>
  );
}
