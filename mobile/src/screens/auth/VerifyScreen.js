// UC-01 steps 4–7: enter email + SMS codes, then add an emergency contact.
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '../../api';
import { useAuth } from '../../AuthContext';
import { Button, Card, ErrorText, Input, Muted, Screen, Title } from '../../components/ui';

export default function VerifyScreen() {
  const { user, setUser, logout } = useAuth();
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    setError('');
    setBusy(true);
    try {
      const r = await api('/api/auth/verify', { method: 'POST', body: { emailCode: emailCode.trim(), phoneCode: phoneCode.trim() } });
      setUser(r.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const resend = async (channel) => {
    try {
      const r = await api('/api/auth/resend', { method: 'POST', body: { channel } });
      Alert.alert('Code sent', r.devCode ? `${r.message}\n\nDevelopment code: ${r.devCode}` : r.message);
    } catch (e) {
      Alert.alert('Could not resend', e.message);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Title>Verify your account</Title>
      <Muted>Codes expire in 15 minutes. After 5 wrong attempts verification is locked for 15 minutes.</Muted>
      {!user.emailVerified ? (
        <Card>
          <Input label={`Email code (sent to ${user.email})`} value={emailCode} onChangeText={setEmailCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
          <Button small variant="ghost" title="Resend email code" onPress={() => resend('email')} />
        </Card>
      ) : null}
      {!user.phoneVerified ? (
        <Card>
          <Input label={`SMS code (sent to ${user.phone})`} value={phoneCode} onChangeText={setPhoneCode} keyboardType="number-pad" maxLength={6} autoComplete="sms-otp" />
          <Button small variant="ghost" title="Resend SMS code" onPress={() => resend('phone')} />
        </Card>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <Button title="Verify" onPress={verify} loading={busy} />
      <Muted style={{ textAlign: 'center' }}>Running locally without email/SMS? The codes are printed in the backend terminal.</Muted>
      <Button variant="ghost" title="Use a different account" onPress={logout} />
    </Screen>
  );
}
