// Smaller profile screens: public profile, notifications, stats, blocked users, student ID, account
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, fileFromAsset } from '../../api';
import { useAuth } from '../../AuthContext';
import { ImageField } from '../driver/DriverApplyScreen';
import { Avatar, Badge, Button, Card, Empty, ErrorText, Input, Loading, Muted, Row, Screen, Stars, Title } from '../../components/ui';
import { colors, fmtDate, fmtDateTime } from '../../theme';

export function UserProfileScreen({ route, navigation }) {
  const { userId } = route.params;
  const { user: me } = useAuth();
  const [data, setData] = useState(null);

  useEffect(() => {
    api(`/api/users/${userId}`).then(setData).catch((e) => Alert.alert('Profile', e.message));
  }, [userId]);

  const block = () =>
    Alert.alert(`Block ${data.user.name}?`, 'You will no longer match or chat with each other.', [
      { text: 'Back' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          try {
            await api('/api/blocks', { method: 'POST', body: { userId } });
            navigation.goBack();
          } catch (e) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);

  if (!data) return <Loading />;
  const u = data.user;
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar user={u} size={84} />
        <Title>{u.name}</Title>
        <Stars value={u.ratingAvg} count={u.ratingCount} size={16} />
        <Row>
          {u.verified ? <Badge label="✅ Verified student" color={colors.green} /> : null}
          {u.isDriver ? <Badge label="Driver" /> : null}
        </Row>
        <Muted>
          {u.department || 'Student'} · {u.tripsCompleted} trips · member since {fmtDate(u.memberSince)}
        </Muted>
        {u.noShows ? <Muted>{u.noShows} no-show(s)</Muted> : null}
      </View>
      {u.vehicle ? (
        <Card>
          <Text style={{ fontWeight: '700' }}>Vehicle</Text>
          <Muted>
            {u.vehicle.color} {u.vehicle.make} {u.vehicle.model}
          </Muted>
        </Card>
      ) : null}
      <Text style={{ fontWeight: '700', fontSize: 16 }}>Reviews</Text>
      {data.reviews.length ? (
        data.reviews.map((r) => (
          <Card key={r.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '600' }}>{r.from?.name}</Text>
              <Text style={{ color: colors.amber }}>{'★'.repeat(r.stars)}</Text>
            </Row>
            {r.comment ? <Text>{r.comment}</Text> : null}
            <Muted>{fmtDate(r.createdAt)}</Muted>
          </Card>
        ))
      ) : (
        <Muted>No reviews yet.</Muted>
      )}
      {String(me.id) !== String(u.id) ? (
        <Row>
          <Button small variant="ghost" title="Report" onPress={() => navigation.navigate('Report', { userId, name: u.name })} style={{ flex: 1 }} />
          <Button small variant="ghost" title="Block" onPress={block} style={{ flex: 1 }} />
        </Row>
      ) : null}
    </Screen>
  );
}

export function NotificationsScreen({ navigation }) {
  const [items, setItems] = useState(null);
  useFocusEffect(
    useCallback(() => {
      api('/api/notifications')
        .then((r) => {
          setItems(r.notifications);
          if (r.unread) api('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
        })
        .catch(() => setItems([]));
    }, [])
  );
  if (!items) return <Loading />;
  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      data={items}
      keyExtractor={(n) => n._id}
      ListEmptyComponent={<Empty title="No notifications yet" />}
      renderItem={({ item: n }) => (
        <Card onPress={n.data?.offerId ? () => navigation.navigate('Trip', { offerId: n.data.offerId }) : undefined} style={!n.read ? { borderColor: colors.primary } : undefined}>
          <Text style={{ fontWeight: '700' }}>{n.title}</Text>
          <Text>{n.body}</Text>
          <Muted>{fmtDateTime(n.createdAt)}</Muted>
        </Card>
      )}
    />
  );
}

export function StatsScreen() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  useEffect(() => {
    api('/api/users/me/stats').then(setStats).catch(() => setStats({ rider: [], driver: [] }));
  }, []);
  if (!stats) return <Loading />;
  const totalSaved = stats.rider.reduce((a, m) => a + m.estimatedSavings, 0);
  const totalRecovered = stats.driver.reduce((a, m) => a + m.recovered, 0);
  return (
    <Screen>
      <Row>
        <Card style={{ flex: 1 }}>
          <Muted>Saved as rider</Muted>
          <Text style={{ fontSize: 24, fontWeight: '800', color: colors.green }}>PKR {totalSaved}</Text>
          <Muted>vs. typical ride-hailing fares</Muted>
        </Card>
        {user.isDriver ? (
          <Card style={{ flex: 1 }}>
            <Muted>Fuel cost recovered</Muted>
            <Text style={{ fontSize: 24, fontWeight: '800', color: colors.primary }}>PKR {totalRecovered}</Text>
          </Card>
        ) : null}
      </Row>
      {stats.rider.length ? <Text style={{ fontWeight: '700' }}>As rider</Text> : null}
      {stats.rider.map((m) => (
        <Card key={`r${m.month}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700' }}>{m.month}</Text>
            <Text>
              {m.trips} trips · {m.km} km
            </Text>
          </Row>
          <Muted>
            Paid PKR {m.paid} · saved ≈ PKR {m.estimatedSavings}
          </Muted>
        </Card>
      ))}
      {stats.driver.length ? <Text style={{ fontWeight: '700' }}>As driver</Text> : null}
      {stats.driver.map((m) => (
        <Card key={`d${m.month}`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700' }}>{m.month}</Text>
            <Text>{m.riders} riders</Text>
          </Row>
          <Muted>Recovered PKR {m.recovered}</Muted>
        </Card>
      ))}
      {!stats.rider.length && !stats.driver.length ? <Empty title="No completed trips yet" subtitle="Your monthly savings will appear here." /> : null}
    </Screen>
  );
}

export function BlockedScreen() {
  const [blocks, setBlocks] = useState(null);
  const load = () => api('/api/users/me/blocks').then((r) => setBlocks(r.blocks)).catch(() => setBlocks([]));
  useEffect(() => {
    load();
  }, []);
  if (!blocks) return <Loading />;
  return (
    <Screen>
      {blocks.length ? (
        blocks.map((b) => (
          <Card key={b.user.id}>
            <Row>
              <Avatar user={b.user} size={36} />
              <Text style={{ flex: 1 }}>{b.user.name}</Text>
              <Button small variant="ghost" title="Unblock" onPress={async () => { await api(`/api/users/me/blocks/${b.user.id}`, { method: 'DELETE' }); load(); }} />
            </Row>
          </Card>
        ))
      ) : (
        <Empty title="You haven't blocked anyone" />
      )}
    </Screen>
  );
}

export function StudentIdScreen({ navigation }) {
  const { user, setUser } = useAuth();
  const [asset, setAsset] = useState(null);
  const [studentId, setStudentId] = useState(user.studentId || '');
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('document', fileFromAsset(asset, 'student-id.jpg'));
      if (studentId) fd.append('studentId', studentId);
      setUser((await api('/api/users/me/student-id', { method: 'POST', form: fd, timeoutMs: 60000 })).user);
      Alert.alert('Uploaded', 'Your student ID was saved securely.');
      navigation.goBack();
    } catch (e) {
      Alert.alert('Upload failed', e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Muted>Your student ID is encrypted and only visible to UniRide admins for verification.</Muted>
      <Input label="Student ID / roll number" value={studentId} onChangeText={setStudentId} />
      <ImageField label="Photo of your student ID card" asset={asset} onChange={setAsset} />
      <Button title="Upload" onPress={upload} loading={busy} disabled={!asset} />
    </Screen>
  );
}

export function AccountScreen() {
  const { logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [delPw, setDelPw] = useState('');
  const [error, setError] = useState('');

  const changePw = async () => {
    setError('');
    try {
      await api('/api/users/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      Alert.alert('Password changed');
      setCurrent('');
      setNext('');
    } catch (e) {
      setError(e.message);
    }
  };

  const logoutAll = async () => {
    try {
      await api('/api/auth/logout-all', { method: 'POST' });
    } catch {}
    logout();
  };

  const remove = () =>
    Alert.alert('Delete account?', 'Your personal data will be erased. Trip records needed for safety investigations are kept anonymised. This cannot be undone.', [
      { text: 'Back' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api('/api/users/me', { method: 'DELETE', body: { password: delPw } });
            Alert.alert('Account deleted');
            logout();
          } catch (e) {
            setError(e.message);
          }
        },
      },
    ]);

  return (
    <Screen>
      <Card>
        <Text style={{ fontWeight: '700' }}>Change password</Text>
        <Input label="Current password" value={current} onChangeText={setCurrent} secureTextEntry />
        <Input label="New password" value={next} onChangeText={setNext} secureTextEntry />
        <Button small title="Change password" onPress={changePw} disabled={!current || !next} />
      </Card>
      <Button variant="ghost" title="Log out of all devices" onPress={logoutAll} />
      <Card style={{ borderColor: colors.red }}>
        <Text style={{ fontWeight: '700', color: colors.red }}>Delete account</Text>
        <Input label="Confirm with your password" value={delPw} onChangeText={setDelPw} secureTextEntry />
        <Button small variant="danger" title="Delete my account" onPress={remove} disabled={!delPw} />
      </Card>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
