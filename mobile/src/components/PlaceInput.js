// Address field: search (geocoded by the backend), current GPS location, or the campus shortcut.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { api } from '../api';
import { colors, radius } from '../theme';
import { Button, Input, Label, Muted, ErrorText } from './ui';

let cachedConfig = null;
export async function getAppConfig() {
  if (!cachedConfig) cachedConfig = await api('/api/config');
  return cachedConfig;
}

export async function currentPlace() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new Error('Location permission denied. Type your address instead.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const { longitude: lng, latitude: lat } = pos.coords;
  let address = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    address = (await api(`/api/maps/reverse?lng=${lng}&lat=${lat}`)).address;
  } catch {}
  return { address, lng, lat };
}

export default function PlaceInput({ label, value, onChange, placeholder = 'Search address' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [campus, setCampus] = useState(null);
  const timer = useRef();

  useEffect(() => {
    getAppConfig().then((c) => setCampus(c.campus)).catch(() => {});
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 3) return setResults([]);
    timer.current = setTimeout(async () => {
      setBusy(true);
      setError('');
      try {
        setResults((await api(`/api/maps/geocode?q=${encodeURIComponent(q)}`)).results);
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    }, 450);
    return () => clearTimeout(timer.current);
  }, [q]);

  const pick = (p) => {
    onChange(p);
    setOpen(false);
    setQ('');
  };

  const useGps = async () => {
    setBusy(true);
    setError('');
    try {
      pick(await currentPlace());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 4 }}>
      {label ? <Label>{label}</Label> : null}
      <Pressable onPress={() => setOpen(true)} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius, padding: 14, backgroundColor: colors.white }}>
        <Text numberOfLines={2} style={{ fontSize: 16, color: value ? colors.text : colors.muted }}>
          {value?.address || placeholder}
        </Text>
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, padding: 16, gap: 12, backgroundColor: colors.bg }}>
          <Input autoFocus placeholder={placeholder} value={q} onChangeText={setQ} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button small variant="light" title="📍 My location" onPress={useGps} style={{ flex: 1 }} />
            {campus ? <Button small variant="light" title={`🎓 ${campus.name}`} onPress={() => pick({ address: campus.name, lng: campus.lng, lat: campus.lat })} style={{ flex: 1 }} /> : null}
          </View>
          {busy ? <ActivityIndicator color={colors.primary} /> : null}
          <ErrorText>{error}</ErrorText>
          <FlatList
            data={results}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(item, i) => `${item.lng},${item.lat},${i}`}
            ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.line }} />}
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item)} style={{ paddingVertical: 12 }}>
                <Text style={{ fontSize: 15, color: colors.text }}>{item.address}</Text>
              </Pressable>
            )}
            ListEmptyComponent={q.length >= 3 && !busy ? <Muted>No places found. Try a nearby landmark.</Muted> : null}
          />
          <Button variant="ghost" title="Cancel" onPress={() => setOpen(false)} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}
