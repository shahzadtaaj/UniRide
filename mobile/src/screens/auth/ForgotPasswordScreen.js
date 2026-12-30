import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from '../../api';
import { Button, ErrorText, Input, Muted, Screen } from '../../components/ui';

export default function ForgotPasswordScreen({ navigation, route }) {
  const [email, setEmail] = useState(route.params?.email || '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setError('');
    setBusy(true);
    try {
      const r = await api('/api/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
      setSent(true);
      if (r.devCode) Alert.alert('Development mode', `Reset code: ${r.devCode}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setError('');
    setBusy(true);
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: { email: email.trim(), code: code.trim(), newPassword: password } });
      Alert.alert('Password updated', 'You can now log in with your new password.');
      navigation.goBack();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Input label="University email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      {!sent ? (
        <Button title="Send reset code" onPress={send} loading={busy} disabled={!email} />
      ) : (
        <>
          <Muted>Enter the code we emailed you and choose a new password.</Muted>
          <Input label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          <Input label="New password" value={password} onChangeText={setPassword} secureTextEntry />
          <Button title="Reset password" onPress={reset} loading={busy} disabled={!code || !password} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
