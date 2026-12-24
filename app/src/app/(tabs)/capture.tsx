import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { FileUp, Images, Link2, Mic, ScanLine, SquarePen, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp } from '@/lib/app';
import { saveFiles, saveIncoming, saveLink } from '@/lib/capture';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, Field, problem, Screen, success, T } from '@/ui/kit';

export default function Capture() {
  const router = useRouter(), mode = useApp((s) => s.settings.mode), session = useApp((s) => s.session), [link, setLink] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string[]>) => {
    if (busy) return;
    setBusy(true);
    try { const ids = await fn(); if (ids.length) { success(); router.push(ids.length === 1 ? `/item/${ids[0]}` : '/memory'); } } catch (e) { problem(e, 'This could not be saved'); } finally { setBusy(false); }
  };
  const pickFiles = () => run(async () => {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: ['application/pdf', 'text/*', 'image/*', 'audio/*', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] });
    const ids: string[] = [];
    for (const a of r.assets ?? []) ids.push(await saveIncoming({ uri: a.uri, name: a.name, mime: a.mimeType ?? '' }));
    return ids;
  });
  const pickPhotos = () => run(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 20, quality: 1 });
    const ids: string[] = [];
    for (const [i, a] of (r.assets ?? []).entries()) ids.push(await saveFiles('photo', [{ uri: a.uri, name: a.fileName ?? `Photo ${i + 1}.jpg`, mime: a.mimeType ?? 'image/jpeg' }]));
    return ids;
  });
  return (
    <Screen testID="capture" title="Capture" large back={false} keyboard>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m, marginTop: space.s }}>
        <Tile busy={busy} icon={SquarePen} title="Write" text="A note or a list" onPress={() => router.push('/note')} strong />
        <Tile busy={busy} icon={Mic} title="Record" text="Speak, get a transcript" onPress={() => router.push('/record')} />
        <Tile busy={busy} icon={ScanLine} title="Scan" text="Letters, receipts" onPress={() => router.push('/scan')} />
        <Tile busy={busy} icon={Images} title="Photos" text="Pick from this phone" onPress={() => void pickPhotos()} />
        <Tile busy={busy} icon={FileUp} title="Files" text="PDF, Word, audio, text" onPress={() => void pickFiles()} />
        <Tile busy={busy} icon={Link2} title="Link" text="Keep a web page" onPress={() => setLink(link === null ? '' : null)} />
      </View>
      {link !== null && (
        <View style={{ gap: space.m }}>
          <Field label="Web address" value={link} onChangeText={setLink} autoFocus autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="example.com/article" />
          <Button title="Save link" disabled={!link.trim()} busy={busy} onPress={() => void run(async () => { const id = await saveLink(link.trim()); setLink(null); return [id]; })} />
        </View>
      )}
      <T as="small" tone="faint" style={{ marginTop: space.xl }}>
        {mode === 'device' ? 'Files are read on this phone and stay here.' : session ? 'Files are copied to your hub and read there. When it is out of reach, this phone reads what it can.' : 'Files are read on this phone and stay here. Links are opened once to save their text.'} You can also share to ORIVYN from any other app.
      </T>
    </Screen>
  );
}

function Tile({ icon: Icon, title, text, onPress, strong, busy }: { icon: LucideIcon; title: string; text: string; onPress: () => void; strong?: boolean; busy: boolean }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${text}`} disabled={busy} onPress={onPress} style={({ pressed }) => ({ flexGrow: 1, flexBasis: '46%', minHeight: 132, borderRadius: radius.l, padding: space.l, justifyContent: 'space-between', backgroundColor: strong ? t.accent : t.sunk, opacity: pressed || busy ? 0.7 : 1 })}>
      <Icon size={25} color={strong ? t.onAccent : t.accent} strokeWidth={1.8} />
      <View><T as="head" tone={strong ? 'onAccent' : 'ink'}>{title}</T><T as="small" tone={strong ? 'onAccent' : 'soft'}>{text}</T></View>
    </Pressable>
  );
}
