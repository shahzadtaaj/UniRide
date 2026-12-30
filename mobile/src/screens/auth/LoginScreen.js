import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useAuth } from '../../AuthContext';
import { PROJECT, UNIVERSITY } from '../../branding';
import { Button, ErrorText, Input, Muted, Screen } from '../../components/ui';
import { colors } from '../../theme';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']} style={{ paddingTop: 48 }}>
        <View style={{ alignItems: 'center', gap: 6, marginBottom: 16 }}>
          <Image source={UNIVERSITY.logo} style={{ width: 96, height: 96 }} resizeMode="contain" accessibilityLabel={`${UNIVERSITY.name} logo`} />
          <Text style={{ fontSize: 32, fontWeight: '800', color: colors.primary }}>UniRide</Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text, textAlign: 'center' }}>{UNIVERSITY.name}</Text>
          <Muted style={{ textAlign: 'center', fontSize: 15 }}>Safe carpooling for verified students</Muted>
        </View>
        <Input label="University email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder={UNIVERSITY.emailHint} />
        <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="Your password" />
        <ErrorText>{error}</ErrorText>
        <Button title="Log in" onPress={submit} loading={busy} disabled={!email || !password} />
        <Button variant="ghost" title="Forgot password?" onPress={() => navigation.navigate('ForgotPassword', { email })} />
        <View style={{ height: 16 }} />
        <Muted style={{ textAlign: 'center' }}>New to UniRide?</Muted>
        <Button variant="light" title="Create an account" onPress={() => navigation.navigate('Register')} />
        <Muted style={{ textAlign: 'center', marginTop: 24, fontSize: 12 }}>
          {PROJECT.type} · {UNIVERSITY.shortName}
          {'\n'}Developed by {PROJECT.developer} ({PROJECT.rollNumber})
        </Muted>
      </Screen>
    </KeyboardAvoidingView>
  );
}
