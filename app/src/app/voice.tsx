import { useRouter } from 'expo-router';
import { AudioLines } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { space, useTheme } from '@/lib/theme';
import { Button, Screen, T } from '@/ui/kit';
import { askToTalk, ListeningLine } from '@/ui/voice';

const EXAMPLES = ['Remind me to call the bank tomorrow at nine', 'What do I need to do today?', 'I spent 250 rupees on lunch', 'Open the lease', 'What did I say about the gas meter?', 'Cancel that'];

/** Opened by "Hey Siri, talk to ORIVYN", the Action Button, or the assistant panel. Starts to listen at once. */
export default function Voice() {
  const t = useTheme(), router = useRouter(), began = useRef(false);
  useEffect(() => { if (!began.current) { began.current = true; void askToTalk(); } }, []);
  return (
    <Screen testID="voice-screen" title="Orivy">
      <ListeningLine onPress={() => router.push('/settings/voice')} />
      <T as="lead" tone="soft" style={{ marginTop: space.xl }}>Say what you need. For example:</T>
      <View style={{ marginTop: space.m }}>{EXAMPLES.map((x) => <View key={x} style={{ borderTopWidth: 1, borderColor: t.line, paddingVertical: 12 }}><T as="strong">{x}</T></View>)}</View>
      <Button title="Talk" icon={AudioLines} onPress={() => void askToTalk()} style={{ marginTop: space.xl, marginBottom: 200 }} />
    </Screen>
  );
}
