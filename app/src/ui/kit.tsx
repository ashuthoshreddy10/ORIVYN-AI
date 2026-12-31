import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ChevronLeft, type LucideIcon } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, radius, space, useTheme, type Theme } from '@/lib/theme';

const TYPE = {
  display: { fontFamily: font.semi, fontSize: 29, lineHeight: 36, letterSpacing: -0.6 },
  lead: { fontFamily: font.regular, fontSize: 20, lineHeight: 28, letterSpacing: -0.2 },
  title: { fontFamily: font.semi, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  head: { fontFamily: font.semi, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  strong: { fontFamily: font.medium, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
} satisfies Record<string, TextStyle>;
type Tone = 'ink' | 'soft' | 'faint' | 'accent' | 'due' | 'bad' | 'onAccent';

export function T({ as = 'body', tone = 'ink', style, ...p }: TextProps & { as?: keyof typeof TYPE; tone?: Tone }) {
  const t = useTheme();
  return <Text maxFontSizeMultiplier={1.8} {...p} style={[TYPE[as], { color: t[tone] }, style]} />;
}

export const tap = () => void Haptics.selectionAsync().catch(() => undefined);
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);

export function Screen({ title, large, right, children, footer, back = true, scroll = true, onBack, keyboard, testID }: {
  title?: string; large?: boolean; right?: ReactNode; children: ReactNode; footer?: ReactNode; back?: boolean; scroll?: boolean; keyboard?: boolean; onBack?: () => void; testID?: string;
}) {
  const t = useTheme(), inset = useSafeAreaInsets(), router = useRouter();
  const body = { paddingHorizontal: space.l + 4, paddingBottom: footer ? space.xl : space.xxl + (back ? inset.bottom : 0) };
  const Scroll = keyboard ? KeyboardAwareScrollView : ScrollView;
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: t.paper, paddingTop: inset.top }}>
      <View style={[s.bar, { paddingLeft: back ? space.xs : space.l + 4 }]}>
        {back && <IconButton icon={ChevronLeft} label="Back" onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />}
        <T as={large ? 'display' : 'head'} accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{title ?? ''}</T>
        {right}
      </View>
      {scroll ? <Scroll bottomOffset={24} contentContainerStyle={body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</Scroll> : <View style={{ flex: 1 }}>{children}</View>}
      {footer && <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.m, paddingBottom: space.m + inset.bottom, borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.line, backgroundColor: t.paper }}>{footer}</View>}
    </View>
  );
}

export function IconButton({ icon: Icon, label, onPress, tone = 'ink', size = 22, disabled, testID }: { icon: LucideIcon; label: string; onPress: () => void; tone?: Tone; size?: number; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4} style={({ pressed }) => [s.icon, { opacity: disabled ? 0.35 : pressed ? 0.5 : 1 }]}>
      <Icon color={t[tone]} size={size} strokeWidth={1.8} />
    </Pressable>
  );
}

export function Button({ title, onPress, kind = 'primary', icon: Icon, busy, disabled, style, testID }: { title: string; onPress: () => unknown; kind?: 'primary' | 'quiet' | 'danger' | 'plain'; icon?: LucideIcon; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  const t = useTheme(), [acting, setActing] = useState(false), wait = busy || acting;
  const bg = { primary: t.accent, quiet: t.sunk, danger: t.badWash, plain: 'transparent' }[kind], fg = { primary: t.onAccent, quiet: t.ink, danger: t.bad, plain: t.accent }[kind];
  const press = async () => {
    if (wait) return;
    const r = onPress();
    if (r instanceof Promise) { setActing(true); try { await r; } catch (e) { problem(e); } finally { setActing(false); } }
  };
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled, busy: wait }} disabled={disabled || wait} onPress={() => void press()} style={({ pressed }) => [s.button, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }, kind === 'plain' && { paddingHorizontal: space.s }, style]}>
      {wait ? <ActivityIndicator color={fg} size="small" /> : Icon && <Icon color={fg} size={18} strokeWidth={2} />}
      <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={[TYPE.strong, { color: fg, flexShrink: 1 }]}>{title}</Text>
    </Pressable>
  );
}

export function Row({ title, detail, left, right, onPress, lines = 1, first, tone = 'ink', label, checked, testID }: { title: string; detail?: ReactNode; left?: ReactNode; right?: ReactNode; onPress?: () => void; lines?: number; first?: boolean; tone?: Tone; label?: string; /** Makes the whole row a switch. */ checked?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessible={!!onPress} accessibilityRole={checked !== undefined ? 'switch' : onPress ? 'button' : undefined} accessibilityState={checked === undefined ? undefined : { checked }} accessibilityLabel={label} disabled={!onPress} onPress={onPress} style={({ pressed }) => [s.row, { borderColor: t.line, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, opacity: pressed ? 0.6 : 1 }]}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <T as="strong" tone={tone} numberOfLines={lines}>{title}</T>
        {typeof detail === 'string' ? detail !== '' && <T as="small" tone="soft" numberOfLines={2}>{detail}</T> : detail}
      </View>
      {right}
    </Pressable>
  );
}

export function Section({ title, action, onAction, children, gap = true }: { title: string; action?: string; onAction?: () => void; children: ReactNode; gap?: boolean }) {
  return (
    <View style={{ marginTop: gap ? space.xl + 4 : space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32 }}>
        <T as="title" accessibilityRole="header" style={{ flex: 1 }}>{title}</T>
        {action && <Pressable accessibilityRole="button" onPress={onAction} style={[s.touch, { alignItems: 'flex-end', marginVertical: -6 }]}><T as="label" tone="accent">{action}</T></Pressable>}
      </View>
      {children}
    </View>
  );
}

export function Field({ label, hint, error, style, ...p }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const t = useTheme(), [focus, setFocus] = useState(false);
  return (
    <View style={{ marginTop: space.l, gap: 6 }}>
      <T as="label" tone="soft">{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor={t.faint} selectionColor={t.accent} cursorColor={t.accent} maxFontSizeMultiplier={1.6} {...p}
        onFocus={(e) => { setFocus(true); p.onFocus?.(e); }} onBlur={(e) => { setFocus(false); p.onBlur?.(e); }}
        style={[TYPE.body, s.input, { color: t.ink, backgroundColor: t.raised, borderColor: error ? t.bad : focus ? t.accent : t.line }, p.multiline && { minHeight: 96, textAlignVertical: 'top' }, style]} />
      {error ? <T as="small" tone="bad" accessibilityLiveRegion="polite">{error}</T> : hint ? <T as="small" tone="faint">{hint}</T> : null}
    </View>
  );
}

export function Chips<V extends string | number>({ options, value, onChange, wrap = true, label }: { options: { value: V; label: string }[]; value: V | null; onChange: (v: V) => void; wrap?: boolean; label?: string }) {
  const t = useTheme();
  const items = options.map((o) => {
    const on = o.value === value;
    return (
      <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => { tap(); onChange(o.value); }} style={s.touch}>
        <View style={[s.chip, { backgroundColor: on ? t.accent : t.sunk }]}><Text maxFontSizeMultiplier={1.4} style={[TYPE.label, { color: on ? t.onAccent : t.ink }]}>{o.label}</Text></View>
      </Pressable>
    );
  });
  return (
    <View style={{ marginTop: label ? space.l : 0, gap: label ? 5 : 0 }} accessibilityRole="radiogroup">
      {label && <T as="label" tone="soft">{label}</T>}
      {wrap ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2 }}>{items}</View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>{items}</ScrollView>}
    </View>
  );
}

export function Toggle({ title, detail, value, onChange, first }: { title: string; detail?: string; value: boolean; onChange: (v: boolean) => void; first?: boolean }) {
  const t = useTheme();
  return <Row first={first} title={title} lines={2} onPress={() => onChange(!value)} detail={detail ? <T as="small" tone="soft">{detail}</T> : undefined} checked={value} label={detail ? `${title}. ${detail}` : title}
    right={<View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? t.accent : t.faint, alignItems: value ? 'flex-end' : 'flex-start' }}><View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: value ? t.onAccent : t.paper }} /></View>} />;
}

export function Notice({ tone = 'accent', children, action, onAction, icon: Icon }: { tone?: 'accent' | 'due' | 'bad'; children: ReactNode; action?: string; onAction?: () => void; icon?: LucideIcon }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: space.l, padding: space.m + 2, borderRadius: radius.m, backgroundColor: { accent: t.wash, due: t.dueWash, bad: t.badWash }[tone], flexDirection: 'row', gap: space.m }}>
      {Icon && <Icon size={19} strokeWidth={1.9} color={t[tone]} style={{ marginTop: 1 }} />}
      <View style={{ flex: 1, gap: 6 }}>
        {typeof children === 'string' ? <T as="small">{children}</T> : children}
        {action && <Pressable accessibilityRole="button" onPress={onAction} style={[s.touch, { alignSelf: 'flex-start', marginVertical: -13 }]}><T as="label" tone={tone}>{action}</T></Pressable>}
      </View>
    </View>
  );
}

export function Empty({ title, text, action, onAction }: { title: string; text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ paddingVertical: space.xxl, gap: space.s, alignItems: 'flex-start' }}>
      <T as="title">{title}</T>
      <T tone="soft">{text}</T>
      {action && <Button title={action} onPress={onAction!} kind="quiet" style={{ marginTop: space.s }} />}
    </View>
  );
}

/**
 * Where a piece of information comes from, always drawn the same way:
 * a full dot is something you saved, a hollow one was inferred, a ringed dot is one you confirmed, a dashed ring could not be checked.
 */
export type Origin = 'saved' | 'inferred' | 'confirmed' | 'unverified';
export const ORIGIN_TEXT: Record<Origin, string> = { saved: 'From what you saved', inferred: 'Found by ORIVYN, not confirmed', confirmed: 'Confirmed by you', unverified: 'Not verified' };
export function Mark({ origin, size = 11 }: { origin: Origin; size?: number }) {
  const t = useTheme(), color = origin === 'unverified' ? t.due : t.accent;
  return (
    <View accessible accessibilityLabel={ORIGIN_TEXT[origin]} style={{ width: size, height: size, borderRadius: size, borderWidth: origin === 'saved' ? 0 : 1.6, borderStyle: origin === 'unverified' ? 'dashed' : 'solid', borderColor: color, backgroundColor: origin === 'saved' ? color : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {origin === 'confirmed' && <View style={{ width: size * 0.4, height: size * 0.4, borderRadius: size, backgroundColor: color }} />}
    </View>
  );
}

export function Tag({ text, tone = 'soft' }: { text: string; tone?: 'soft' | 'due' | 'bad' | 'accent' }) {
  const t = useTheme();
  return <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.s - 2, backgroundColor: { soft: t.sunk, due: t.dueWash, bad: t.badWash, accent: t.wash }[tone] }}><T as="label" tone={tone}>{text}</T></View>;
}

export const problem = (e: unknown, title = 'That did not work') => Alert.alert(title, e instanceof Error && e.message ? e.message : 'Please try again.', [{ text: 'OK' }], { cancelable: true });
export const confirm = (title: string, message: string, action: string, danger = true): Promise<boolean> => new Promise((r) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel', onPress: () => r(false) }, { text: action, style: danger ? 'destructive' : 'default', onPress: () => r(true) }], { cancelable: true, onDismiss: () => r(false) }));
export const hair = (t: Theme) => ({ borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.line });
export const typeface = TYPE;

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingRight: space.s },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 50, borderRadius: radius.m, paddingHorizontal: space.l, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingVertical: 10 },
  input: { borderWidth: 1, borderRadius: radius.m, paddingHorizontal: 14, paddingVertical: 12, minHeight: 50 },
  /** The smallest area a finger can hit. It also is what a screen reader outlines, which `hitSlop` is not. */
  touch: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  chip: { minHeight: 38, borderRadius: radius.full, paddingHorizontal: 14, justifyContent: 'center' },
});
