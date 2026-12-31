import { useRouter } from 'expo-router';
import { FileWarning, Smartphone } from 'lucide-react-native';
import { View } from 'react-native';
import { isoDate, sayDate } from '@core/dates';
import type { LostText } from '@core/repo';
import { getRepo } from '@/lib/app';
import { restoreDraft } from '@/lib/capture';
import { useQuery } from '@/lib/hooks';
import { space } from '@/lib/theme';
import { Button, confirm, Empty, Notice, Screen, Section, success, T } from '@/ui/kit';

/** What somebody wrote in a note that was deleted on another device. It is on this phone alone, until the person decides. */
export default function Drafts() {
  const router = useRouter(), list = useQuery((r) => r.drafts(), ['item']), today = isoDate(new Date());
  const restore = async (d: LostText) => {
    if (!(await confirm('Restore as a new note?', 'This text may contain parts of the note that was deleted. Restored, it is an ordinary note again: ORIVYN searches it, uses it in answers, includes it in backups and exports, and sends it to your hub and your other phones if you use a hub. The deleted note itself stays deleted.', 'Restore', false))) return;
    const id = await restoreDraft(d.id);
    success();
    if (id) router.replace(`/item/${id}`);
  };
  const discard = async (d: LostText) => { if (await confirm('Discard this text?', 'It is removed from this phone for good. There is no other copy of it.', 'Discard')) { await getRepo().discardDraft(d.id); success(); } };
  return (
    <Screen testID="drafts" title="Recovered text">
      {list?.length === 0 && <Empty title="Nothing here" text="If you write in a note that was deleted on another device, your text is kept here." />}
      {!!list?.length && <Notice tone="due" icon={FileWarning}>The original note was deleted on another device. You wrote this before this phone knew, so it was kept. It may contain parts of the deleted note.</Notice>}
      {!!list?.length && <Notice tone="due" icon={Smartphone}>It is on this phone only, and in no backup or export. If you remove ORIVYN, erase its data, or lose or reset this phone before you restore it, this text is gone for good.</Notice>}
      {!!list?.length && <T as="small" tone="soft" style={{ marginTop: space.m }}>Until you restore it, it is not sent to your hub, searched or used in answers.</T>}
      {list?.map((d) => (
        <Section key={d.id} title={d.title || 'Untitled'}>
          <T as="label" tone="faint">Kept {sayDate(isoDate(new Date(d.at)), today)}</T>
          <T selectable style={{ marginTop: space.s }}>{d.body}</T>
          <View style={{ flexDirection: 'row', gap: space.m, marginTop: space.m }}>
            <Button testID="restore" title="Restore as a new note" onPress={() => restore(d)} style={{ flex: 1 }} />
            <Button testID="discard" title="Discard" kind="danger" onPress={() => discard(d)} />
          </View>
        </Section>
      ))}
    </Screen>
  );
}
