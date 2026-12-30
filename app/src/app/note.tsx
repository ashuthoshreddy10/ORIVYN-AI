import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { getRepo } from '@/lib/app';
import { saveNote } from '@/lib/capture';
import { useLeaveGuard } from '@/lib/hooks';
import { space, useTheme } from '@/lib/theme';
import { Button, confirm, Screen, success, typeface } from '@/ui/kit';

export default function Note() {
  const { id } = useLocalSearchParams<{ id?: string }>(), t = useTheme(), router = useRouter();
  const [title, setTitle] = useState(''), [body, setBody] = useState(''), [ready, setReady] = useState(!id), [start, setStart] = useState({ title: '', body: '' });
  useEffect(() => { if (id) void getRepo().get('item', id).then((i) => { if (i) { setTitle(i.title); setBody(i.body); setStart({ title: i.title, body: i.body }); } setReady(true); }); }, [id]);
  const changed = title !== start.title || body !== start.body;
  const leave = useLeaveGuard(changed, (go) => void confirm('Leave without saving?', 'What you wrote here will be lost.', 'Leave').then((y) => { if (y) go(); }));
  const save = async () => { const item = await saveNote(title, body, id ?? null); success(); leave(() => (!item ? router.replace('/drafts') : id ? router.back() : router.replace(`/item/${item}`))); };
  return (
    <Screen testID="note" title={id ? 'Edit note' : 'New note'} keyboard footer={<Button title="Save" disabled={!body.trim() || !changed} onPress={save} />}>
      {ready && (
        <View style={{ gap: space.s }}>
          <TextInput accessibilityLabel="Title" value={title} onChangeText={setTitle} placeholder="Title (optional)" placeholderTextColor={t.faint} selectionColor={t.accent} maxLength={160} style={[typeface.title, { color: t.ink, paddingVertical: space.m }]} />
          <TextInput testID="note-body" accessibilityLabel="Note" value={body} onChangeText={setBody} multiline autoFocus={!id} scrollEnabled={false} placeholder={'What do you want to remember?\n\nDates and promises in the text become suggestions.'} placeholderTextColor={t.faint} selectionColor={t.accent} style={[typeface.body, { color: t.ink, minHeight: 260, textAlignVertical: 'top' }]} />
        </View>
      )}
    </Screen>
  );
}
