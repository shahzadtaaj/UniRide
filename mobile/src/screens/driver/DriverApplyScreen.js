// FR-1.5 driver application: licence + vehicle -> pending admin approval
import { useState } from 'react';
import { Alert, Image, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api, fileFromAsset } from '../../api';
import { useAuth } from '../../AuthContext';
import { Button, Card, Chip, ErrorText, Input, Label, Muted, Row, Screen } from '../../components/ui';
import { colors } from '../../theme';

async function pickImage(fromCamera) {
  if (fromCamera) {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) throw new Error('Camera permission denied');
  }
  const opts = { mediaTypes: ['images'], quality: 0.7 };
  const r = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return r.canceled ? null : r.assets[0];
}

export function ImageField({ label, asset, onChange }) {
  const choose = async (cam) => {
    try {
      const a = await pickImage(cam);
      if (a) onChange(a);
    } catch (e) {
      Alert.alert('Image', e.message);
    }
  };
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      {asset ? <Image source={{ uri: asset.uri }} style={{ width: '100%', height: 160, borderRadius: 12, backgroundColor: colors.line }} resizeMode="cover" /> : null}
      <Row>
        <Button small variant="light" title="📷 Camera" onPress={() => choose(true)} style={{ flex: 1 }} />
        <Button small variant="light" title="🖼️ Gallery" onPress={() => choose(false)} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

export default function DriverApplyScreen({ navigation }) {
  const { user, setUser } = useAuth();
  const existing = user.driver || {};
  const [form, setForm] = useState({
    licenceNumber: existing.licenceNumber || '',
    make: existing.vehicle?.make || '',
    model: existing.vehicle?.model || '',
    color: existing.vehicle?.color || '',
    plate: existing.vehicle?.plate || '',
    seats: existing.vehicle?.seats || 3,
  });
  const [licence, setLicence] = useState(null);
  const [vehiclePhoto, setVehiclePhoto] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
      if (licence) fd.append('licence', fileFromAsset(licence, 'licence.jpg'));
      if (vehiclePhoto) fd.append('vehiclePhoto', fileFromAsset(vehiclePhoto, 'vehicle.jpg'));
      const r = await api('/api/drivers/apply', { method: 'POST', form: fd, timeoutMs: 60000 });
      setUser(r.user);
      Alert.alert('Submitted', r.message);
      navigation.goBack();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Muted>Your documents are encrypted and only visible to UniRide admins. You must hold a valid licence and insurance as required by law.</Muted>
      <Card>
        <Input label="Driving licence number" value={form.licenceNumber} onChangeText={set('licenceNumber')} autoCapitalize="characters" />
        <ImageField label="Photo of your driving licence" asset={licence} onChange={setLicence} />
      </Card>
      <Card>
        <Input label="Vehicle make" value={form.make} onChangeText={set('make')} placeholder="Suzuki" />
        <Input label="Model" value={form.model} onChangeText={set('model')} placeholder="Cultus" />
        <Input label="Colour" value={form.color} onChangeText={set('color')} placeholder="White" />
        <Input label="Number plate" value={form.plate} onChangeText={set('plate')} autoCapitalize="characters" placeholder="LEA-1234" />
        <Label>Passenger seats available</Label>
        <Row style={{ flexWrap: 'wrap' }}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Chip key={n} label={String(n)} active={form.seats === n} onPress={() => set('seats')(n)} />
          ))}
        </Row>
        <ImageField label="Vehicle photo (shown to riders)" asset={vehiclePhoto} onChange={setVehiclePhoto} />
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button title="Submit for approval" onPress={submit} loading={busy} disabled={!form.licenceNumber || !form.make || !form.model || !form.plate} />
    </Screen>
  );
}
