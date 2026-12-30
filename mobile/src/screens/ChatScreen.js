// In-app chat between the driver and confirmed riders
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { emitAck, getSocket } from '../socket';
import { Button, Loading, Muted } from '../components/ui';
import { colors, fmtTime } from '../theme';

export default function ChatScreen({ route }) {
  const { offerId } = route.params;
  const { user } = useAuth();
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const list = useRef(null);

  useEffect(() => {
    api(`/api/chat/${offerId}`).then((r) => setMessages(r.messages)).catch((e) => {
      setError(e.message);
      setMessages([]);
    });
    const s = getSocket();
    emitAck('trip:join', { offerId });
    const onMsg = (m) => String(m.offer) === String(offerId) && setMessages((prev) => (prev?.some((x) => x._id === m._id) ? prev : [...(prev || []), m]));
    s?.on('chat:message', onMsg);
    return () => s?.off('chat:message', onMsg);
  }, [offerId]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    setError('');
    const r = await emitAck('chat:send', { offerId, text: body });
    if (!r.ok) {
      try {
        const { message } = await api(`/api/chat/${offerId}`, { method: 'POST', body: { text: body } });
        setMessages((prev) => (prev.some((x) => x._id === message._id) ? prev : [...prev, message]));
      } catch (e) {
        setError(e.message);
        setText(body);
      }
    }
  };

  if (!messages) return <Loading />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          ref={list}
          data={messages}
          keyExtractor={(m) => m._id}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          ListEmptyComponent={<Muted style={{ textAlign: 'center' }}>Say hello and agree on the exact pickup spot. Never share passwords or OTP codes.</Muted>}
          renderItem={({ item: m }) => {
            const mine = String(m.from?._id) === String(user.id);
            return (
              <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%', backgroundColor: mine ? colors.primary : colors.white, borderRadius: 14, padding: 10, borderWidth: mine ? 0 : 1, borderColor: colors.line }}>
                {!mine ? <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>{m.from?.name}</Text> : null}
                <Text style={{ color: mine ? colors.white : colors.text, fontSize: 15 }}>{m.text}</Text>
                <Text style={{ fontSize: 11, color: mine ? '#ffffffaa' : colors.muted, alignSelf: 'flex-end' }}>{fmtTime(m.createdAt)}</Text>
              </View>
            );
          }}
        />
        {error ? <Text style={{ color: colors.red, paddingHorizontal: 16 }}>{error}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.white }}>
          <TextInput value={text} onChangeText={setText} placeholder="Message" placeholderTextColor={colors.muted} style={{ flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 14, fontSize: 16, minHeight: 42 }} multiline maxLength={1000} />
          <Button small title="Send" onPress={send} disabled={!text.trim()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
