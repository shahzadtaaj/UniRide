import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';
import { fileUrl } from '../api';

export function Screen({ children, scroll = true, style, edges = ['bottom'] }) {
  const Body = scroll ? ScrollView : View;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={edges}>
      <Body style={scroll ? undefined : [{ flex: 1, padding: 16 }, style]} contentContainerStyle={scroll ? [{ padding: 16, gap: 12, paddingBottom: 40 }, style] : undefined} keyboardShouldPersistTaps="handled">
        {children}
      </Body>
    </SafeAreaView>
  );
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, style, small }) {
  const bg = { primary: colors.primary, danger: colors.red, success: colors.green, ghost: 'transparent', light: colors.primaryLight }[variant];
  const fg = variant === 'ghost' ? colors.text : variant === 'light' ? colors.primary : colors.white;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1, borderWidth: variant === 'ghost' ? 1 : 0 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, small && { fontSize: 14 }, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Input({ label, error, style, ...props }) {
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, error && { borderColor: colors.red }, style]} {...props} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export const Card = ({ children, style, onPress }) =>
  onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }, style]}>
      {children}
    </Pressable>
  ) : (
    <View style={[styles.card, style]}>{children}</View>
  );

export const Title = ({ children, style }) => <Text style={[styles.title, style]}>{children}</Text>;
export const Muted = ({ children, style }) => <Text style={[styles.muted, style]}>{children}</Text>;
export const Label = ({ children, style }) => <Text style={[styles.label, style]}>{children}</Text>;
export const ErrorText = ({ children }) => (children ? <Text style={styles.error}>{children}</Text> : null);
export const Row = ({ children, style }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>;

export function Chip({ label, active, onPress, color = colors.primary }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { backgroundColor: color, borderColor: color }]}>
      <Text style={{ color: active ? colors.white : colors.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ label, color = colors.primary }) {
  return (
    <View style={{ backgroundColor: `${color}22`, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function ToggleRow({ label, value, onValueChange, hint }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, color: colors.text }}>{label}</Text>
        {hint ? <Muted>{hint}</Muted> : null}
      </View>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ true: colors.primary }} />
    </View>
  );
}

export function Stars({ value = 0, count, size = 14 }) {
  return (
    <Text style={{ fontSize: size, color: colors.amber }}>
      ★ {count ? `${Number(value).toFixed(1)} (${count})` : 'New'}
    </Text>
  );
}

export function Avatar({ user, size = 44 }) {
  const uri = fileUrl(user?.photoUrl);
  const initials = (user?.name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.line }} />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.primary, fontWeight: '700', fontSize: size / 2.6 }}>{initials}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function Empty({ title, subtitle, children }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 8 }}>
      <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text, textAlign: 'center' }}>{title}</Text>
      {subtitle ? <Muted style={{ textAlign: 'center' }}>{subtitle}</Muted> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderColor: colors.line },
  buttonSmall: { minHeight: 38, paddingHorizontal: 12 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: radius, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: colors.white, color: colors.text },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  error: { color: colors.red, fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: radius, padding: 16, borderWidth: 1, borderColor: colors.line, gap: 8 },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  chip: { borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.white },
});
