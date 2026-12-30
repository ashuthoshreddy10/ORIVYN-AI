import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useApp } from '@/lib/app';
import { space, useTheme } from '@/lib/theme';
import { T } from './kit';

/** One quiet line that always tells the truth about where the data is. */
export function SyncLine() {
  const t = useTheme(), router = useRouter();
  const { working, session, online, pending, refused, settings, syncError } = useApp((s) => s);
  let text: string, tone: 'accent' | 'due' | 'faint' = 'faint';
  if (working) { text = `${working}…`; tone = 'accent'; } else if (settings.mode === 'device') text = 'Only on this phone';
  else if (!session) text = 'Saved on this phone';
  else if (!online) { text = pending ? `Hub not reachable, ${pending} ${pending === 1 ? 'change is' : 'changes are'} waiting` : 'Hub not reachable, everything still works here'; tone = 'due'; } else if (syncError) { text = syncError; tone = 'due'; } else if (refused) { text = `${refused} ${refused === 1 ? 'record is' : 'records are'} not on your hub`; tone = 'due'; } else text = pending ? 'Syncing…' : 'In step with your hub';
  return (
    <Pressable testID="sync-line" accessibilityRole="button" accessibilityLabel={`${text}. Open hub settings`} onPress={() => router.push('/settings/hub')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: space.s - 4, marginBottom: -4 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tone === 'faint' ? (session && online ? t.accent : t.faint) : t[tone] }} />
      <T as="small" tone={tone === 'due' ? 'due' : 'faint'} numberOfLines={1} style={{ flex: 1 }}>{text}</T>
    </Pressable>
  );
}
