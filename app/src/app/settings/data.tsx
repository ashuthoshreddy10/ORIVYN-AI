import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { View } from 'react-native';
import { createBackup, exportZip, restoreBackup } from '@core/backup';
import { isoDate } from '@core/dates';
import { deleteHubAccount, erasePhone, getHub, getRepo, kick, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { cacheOut, deviceFiles, dropCopy, extensionOf, localFile } from '@/lib/storage';
import { space } from '@/lib/theme';
import { stopTalking } from '@/lib/voice';
import { Button, confirm, Field, Notice, Screen, Section, success, T } from '@/ui/kit';

const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
export default function Data() {
  const router = useRouter(), session = useApp((s) => s.session), [pass, setPass] = useState(''), [open, setOpen] = useState<'backup' | 'restore' | 'account' | null>(null), [password, setPassword] = useState(''), [note, setNote] = useState<string | null>(null);
  const counts = useQuery(async (r) => ({ items: await r.count('item'), files: await r.count('attachment'), tasks: await r.count('task'), money: (await r.count('expense')) + (await r.count('subscription')) }), ['item', 'attachment', 'task', 'expense', 'subscription']);
  const drafts = useQuery((r) => r.drafts(), ['item'])?.length ?? 0;
  const day = isoDate(new Date()), show = (x: typeof open) => { setPass(''); setPassword(''); setOpen(open === x ? null : x); };
  const send = async (name: string, data: Uint8Array, mimeType: string) => { await Sharing.shareAsync(cacheOut(name, data).uri, { mimeType, dialogTitle: name }); };
  const restore = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (!r.assets?.[0]) return;
    const n = await restoreBackup(getRepo(), await new File(r.assets[0].uri).bytes(), pass, async (id, name, data) => { const f = `${id}.${extensionOf(name)}`, to = localFile(f); if (!to.exists) to.create(); await to.write(data); return f; });
    dropCopy(r.assets[0].uri);
    success(); setOpen(null); setNote(`${n} records were restored. Anything newer on this phone was kept.`); kick(0);
  };
  const erase = async () => {
    if (!(await confirm('Delete everything on this phone?', `${counts?.items ?? 0} items, ${counts?.tasks ?? 0} tasks and all files are removed for good. This cannot be undone.${session ? ' The copy on your hub stays; delete the hub account first if you want that gone too.' : ' There is no other copy unless you made a backup.'}${drafts ? ` ${many(drafts, 'recovered text')} that you did not restore ${drafts === 1 ? 'is' : 'are'} lost too: no hub or backup has a copy.` : ''}`, 'Delete everything'))) return;
    stopTalking(); // a conversation that is going on would save itself afterwards
    await erasePhone();
    router.replace('/onboarding');
  };
  return (
    <Screen testID="data" title="Your data" keyboard>
      <T tone="soft">{counts ? `${many(counts.items, 'saved item')}, ${many(counts.files, 'file')}, ${many(counts.tasks, 'task')}, ${many(counts.money, 'money record')}.` : ''} The database on this phone is encrypted, and its key never leaves the phone.</T>
      {note && <Notice>{note}</Notice>}
      <Section title="Take it with you">
        <T as="small" tone="soft">A zip with your original files and everything else as readable JSON. It is not encrypted, so mind where you save it.</T>
        <Button title="Export everything" kind="quiet" onPress={async () => send(`orivyn-export-${day}.zip`, await exportZip(getRepo(), deviceFiles), 'application/zip')} style={{ marginTop: space.m }} />
      </Section>
      <Section title="Backup">
        <T as="small" tone="soft">One encrypted file that brings back this phone or sets up a new one.</T>
        <View style={{ flexDirection: 'row', gap: space.m, marginTop: space.m }}><Button title="Back up" kind="quiet" onPress={() => show('backup')} style={{ flex: 1 }} /><Button title="Restore" kind="quiet" onPress={() => show('restore')} style={{ flex: 1 }} /></View>
        {(open === 'backup' || open === 'restore') && (
          <View style={{ gap: space.m }}>
            <Field label="Passphrase" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" hint={open === 'backup' ? 'At least 10 characters. Without it nobody, including you, can open the backup.' : 'The one you chose when you made the backup.'} />
            {open === 'backup' ? <Button title="Create backup" disabled={pass.length < 10} onPress={async () => { await send(`orivyn-backup-${day}.orivyn`, await createBackup(getRepo(), deviceFiles, pass), 'application/octet-stream'); setOpen(null); }} /> : <Button title="Choose the backup file" disabled={!pass} onPress={restore} />}
          </View>
        )}
      </Section>
      <Section title="When you delete something">
        <T as="small" tone="soft">It is removed from this phone at once, with the names and answers that came only from it.{session ? ' Your hub and your other phones remove it when they next connect, and do not take it back from a phone that was away.' : ''} Tasks and expenses you accepted stay.</T>
        <T as="small" tone="soft" style={{ marginTop: space.s }}>{session ? 'Copies remain in backups of the hub for about five weeks, on a phone that never connects again, and in part on a phone or hub with an older ORIVYN until it is updated. ' : ''}Backups and exports you saved yourself keep what was in them.</T>
        <T as="small" tone="soft" style={{ marginTop: space.s }}>If you write in a note that was deleted on another device, your text is kept as a recovered text on this phone only, until you restore or discard it. Until then no backup or export includes it.</T>
        <Button title="Recovered text" kind="plain" onPress={() => router.push('/drafts')} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
      </Section>
      <Section title="Delete">
        {session && (
          <>
            <T as="small" tone="soft">Deletes the account on your hub with all its records and files. This phone keeps its copy. Earlier backups of the hub still hold one until newer ones replace them, which takes about five weeks.</T>
            <Button title="Delete hub account" kind="danger" onPress={() => show('account')} style={{ marginTop: space.m }} />
            {open === 'account' && <View style={{ gap: space.m }}><Field label="Hub password" value={password} onChangeText={setPassword} secureTextEntry /><Button title="Delete the account for good" kind="danger" disabled={!password || !getHub()} onPress={async () => { if (await confirm('Delete the hub account?', 'All records and files on the hub are removed at once. Other devices are signed out.', 'Delete')) { await deleteHubAccount(password); success(); setOpen(null); setNote('The hub account and everything in it was deleted.'); } }} /></View>}
          </>
        )}
        <T as="small" tone="soft" style={{ marginTop: session ? space.xl : 0 }}>Removes all records, files and settings of ORIVYN from this phone.</T>
        <Button title="Delete everything on this phone" kind="danger" onPress={erase} style={{ marginTop: space.m }} />
      </Section>
    </Screen>
  );
}
