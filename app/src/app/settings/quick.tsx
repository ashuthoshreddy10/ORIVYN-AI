import { useState } from 'react';
import native from '@native';
import { useApp } from '@/lib/app';
import { Button, Notice, problem, Screen, Section, T } from '@/ui/kit';

export default function QuickSettings() {
  const lock = useApp((s) => s.settings.lock), [tile, setTile] = useState(false);
  const widget = () => { if (!native.offerWidget?.()) problem(new Error('Hold an empty spot on the home screen, choose Widgets, then ORIVYN.'), 'Add it from the home screen'); };
  const addTile = async () => { if (await native.offerRecordTile?.()) setTile(true); else problem(new Error('Pull down from the top twice, edit the buttons, and drag Record to where you want it.'), 'Add it in quick settings'); };
  return (
    <Screen testID="quick" title="Widget and quick recording">
      <Section title="On the home screen">
        <T tone="soft">Shows what is due today, with one tap to record or write.</T>
        <Notice>{lock ? 'ORIVYN is locked, so the widget shows only how many tasks there are, not what they are.' : 'Anyone who can see your home screen can read these tasks. Turn on the lock in Settings to show only how many there are.'}</Notice>
        <Button title="Add the widget" onPress={widget} style={{ marginTop: 12 }} />
      </Section>
      <Section title="In quick settings">
        <T tone="soft">A Record button in the panel you pull down from the top. It opens ORIVYN and starts recording, always with the recording screen showing.</T>
        <Button title={tile ? 'Record button added' : 'Add the Record button'} kind="quiet" disabled={tile} onPress={() => void addTile()} style={{ marginTop: 12 }} />
      </Section>
    </Screen>
  );
}
