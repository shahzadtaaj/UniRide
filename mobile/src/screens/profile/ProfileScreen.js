import { useCallback, useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';
import { PROJECT, UNIVERSITY } from '../../branding';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api, fileFromAsset } from '../../api';
import { useAuth } from '../../AuthContext';
import { Avatar, Badge, Button, Card, Chip, Input, Muted, Row, Screen, Stars, Title, ToggleRow } from '../../components/ui';
import { colors } from '../../theme';

const GENDERS = [
  ['female', 'Female'],
  ['male', 'Male'],
  ['other', 'Other'],
  ['undisclosed', 'Not shared'],
];

export default function ProfileScreen({ navigation }) {
  const { user, setUser, logout, refreshUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});

  useFocusEffect(
    useCallback(() => {
      refreshUser().catch(() => {});
    }, [refreshUser])
  );

  const save = async (patch) => {
    try {
      const r = await api('/api/users/me', { method: 'PATCH', body: patch });
      setUser(r.user);
      return true;
    } catch (e) {
      Alert.alert('Could not save', e.message);
      return false;
    }
  };

  const changePhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (r.canceled) return;
    const fd = new FormData();
    fd.append('photo', fileFromAsset(r.assets[0]));
    try {
      setUser((await api('/api/users/me/photo', { method: 'POST', form: fd, timeoutMs: 60000 })).user);
    } catch (e) {
      Alert.alert('Upload failed', e.message);
    }
  };

  const startEdit = () => {
    setForm({ name: user.name, department: user.department || '', studentId: user.studentId || '' });
    setEditing(true);
  };

  const sameGenderBlocked = user.gender === 'undisclosed' || user.gender === 'other';

  return (
    <Screen edges={['top']}>
      <Row>
        <Pressable onPress={changePhoto}>
          <Avatar user={user} size={72} />
          <Text style={{ fontSize: 11, color: colors.primary, textAlign: 'center' }}>Change</Text>
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Title>{user.name}</Title>
          <Muted>{user.email}</Muted>
          <Row style={{ flexWrap: 'wrap' }}>
            <Stars value={user.ratingAvg} count={user.ratingCount} />
            {user.verified ? <Badge label="✅ Verified student" color={colors.green} /> : null}
            {user.isSuperAdmin ? <Badge label="Super admin" color={colors.amber} /> : user.isAdmin ? <Badge label="Admin" color={colors.amber} /> : null}
          </Row>
        </View>
      </Row>

      {user.status === 'suspended' ? (
        <Card style={{ backgroundColor: colors.redLight, borderColor: colors.red }}>
          <Text style={{ color: colors.red, fontWeight: '700' }}>Account suspended until {new Date(user.suspendedUntil).toDateString()}</Text>
        </Card>
      ) : null}
      {user.lateCancellations30d ? (
        <Muted>Late cancellations in the last 30 days: {user.lateCancellations30d} (3 = warning, 5 = 7-day suspension)</Muted>
      ) : null}

      <Card>
        {editing ? (
          <>
            <Input label="Name" value={form.name} onChangeText={(v) => setForm((f) => ({ ...f, name: v }))} />
            <Input label="Department" value={form.department} onChangeText={(v) => setForm((f) => ({ ...f, department: v }))} />
            <Input label="Student ID number" value={form.studentId} onChangeText={(v) => setForm((f) => ({ ...f, studentId: v }))} />
            <Row>
              <Button small title="Save" onPress={async () => (await save(form)) && setEditing(false)} style={{ flex: 1 }} />
              <Button small variant="ghost" title="Cancel" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            </Row>
          </>
        ) : (
          <>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700' }}>Profile</Text>
              <Button small variant="ghost" title="Edit" onPress={startEdit} />
            </Row>
            <Muted>Phone: {user.phone}</Muted>
            <Muted>Department: {user.department || '—'}</Muted>
            <Muted>Student ID: {user.studentId || '—'}</Muted>
          </>
        )}
        <Button small variant="light" title="Upload student ID card" onPress={() => navigation.navigate('StudentId')} />
      </Card>

      <Card>
        <Text style={{ fontWeight: '700' }}>Gender & matching</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {GENDERS.map(([v, l]) => (
            <Chip key={v} label={l} active={user.gender === v} onPress={() => save({ gender: v, ...(v === 'undisclosed' || v === 'other' ? { sameGenderOnly: false } : {}) })} />
          ))}
        </Row>
        <ToggleRow
          label="Same-gender rides only"
          hint={sameGenderBlocked ? 'Set your gender to male or female to use this' : 'Only match with drivers/riders of your gender'}
          value={user.sameGenderOnly}
          onValueChange={(v) => (sameGenderBlocked ? Alert.alert('Set your gender first') : save({ sameGenderOnly: v }))}
        />
      </Card>

      <Card onPress={() => navigation.navigate('EmergencyContacts')}>
        <Text style={{ fontWeight: '700' }}>🆘 Emergency contacts ({user.emergencyContacts?.length || 0}/3)</Text>
        <Muted>{user.emergencyContacts?.length ? user.emergencyContacts.map((c) => c.name).join(', ') : 'Add someone who gets your SOS alerts'}</Muted>
      </Card>

      <Card>
        <Text style={{ fontWeight: '700' }}>🚗 Driver</Text>
        {user.driverStatus === 'approved' ? (
          <>
            <Badge label="Approved driver" color={colors.green} />
            <Muted>
              {user.vehicle?.color} {user.vehicle?.make} {user.vehicle?.model} · {user.vehicle?.plate} · {user.vehicle?.seats} seats
            </Muted>
          </>
        ) : user.driverStatus === 'pending' ? (
          <Badge label="Application under review" color={colors.amber} />
        ) : (
          <>
            {user.driverStatus === 'rejected' ? <Text style={{ color: colors.red }}>{user.driverRejectReason}</Text> : null}
            <Button small title={user.driverStatus === 'rejected' ? 'Resubmit application' : 'Apply to drive'} onPress={() => navigation.navigate('DriverApply')} />
          </>
        )}
      </Card>

      <Card onPress={() => navigation.navigate('Stats')}>
        <Text style={{ fontWeight: '700' }}>📊 Savings & earnings</Text>
        <Muted>See how much you saved or recovered each month</Muted>
      </Card>
      <Card onPress={() => navigation.navigate('Notifications')}>
        <Text style={{ fontWeight: '700' }}>🔔 Notifications</Text>
      </Card>
      <Card onPress={() => navigation.navigate('Blocked')}>
        <Text style={{ fontWeight: '700' }}>🚫 Blocked users</Text>
      </Card>
      <Card onPress={() => navigation.navigate('Account')}>
        <Text style={{ fontWeight: '700' }}>⚙️ Password & account</Text>
      </Card>

      <Card style={{ alignItems: 'center' }}>
        <Image source={UNIVERSITY.logo} style={{ width: 64, height: 64 }} resizeMode="contain" accessibilityLabel={`${UNIVERSITY.name} logo`} />
        <Text style={{ fontWeight: '700', textAlign: 'center' }}>{UNIVERSITY.name}</Text>
        <Muted style={{ textAlign: 'center' }}>
          {PROJECT.type} · {PROJECT.id}
          {'\n'}
          {PROJECT.title}
        </Muted>
        <Muted style={{ textAlign: 'center' }}>
          Developed by {PROJECT.developer} ({PROJECT.rollNumber}){'\n'}
          {PROJECT.email}
        </Muted>
      </Card>

      <Button variant="ghost" title="Log out" onPress={logout} />
    </Screen>
  );
}
