import Constants from 'expo-constants';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { clearDiagnostics, problems, report, timings } from '@core/diagnostics';
import { getRepo, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { space } from '@/lib/theme';
import { Button, Row, Screen, Section, success, T } from '@/ui/kit';
import { cap, when } from '@/ui/parts';
import native from '@native';

const say = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export default function Health() {
  const [round, setRound] = useState(0), models = useApp((s) => s.models), mode = useApp((s) => s.settings.mode), pending = useApp((s) => s.pending), [text, setText] = useState<string | null>(null);
  const d = useQuery(async (r) => ({ problems: await problems(r), times: Object.entries(await timings(r)), waiting: await r.count('item', "status IN ('queued', 'processing')"), failed: await r.count('item', "status = 'failed'") }), ['item'], [round]);
  const memory = native.memory();
  const show = async () => setText(await report(getRepo(), { Version: Constants.expoConfig?.version ?? '', System: `${Platform.OS} ${Platform.Version}`, 'Free memory': `${memory.availableMb} MB`, Mode: mode, Models: models.join(', ') || 'none', 'Waiting to be read': d?.waiting ?? 0, Failed: d?.failed ?? 0, 'Changes to sync': pending }));
  return (
    <Screen testID="health" title="How it is running">
      <T tone="soft">Measured on this phone and kept here. ORIVYN sends none of it anywhere.</T>
      <Section title="Now">
        <Row first title="Free memory" right={<T as="strong">{memory.availableMb} MB</T>} />
        <Row title="Files waiting to be read" right={<T as="strong">{d?.waiting ?? 0}</T>} />
        <Row title="Files that could not be read" right={<T as="strong">{d?.failed ?? 0}</T>} />
        <Row title="Changes waiting to sync" right={<T as="strong">{pending}</T>} />
      </Section>
      <Section title="Speed">
        {d?.times.map(([k, t], i) => <Row key={k} first={!i} title={k} detail={`Longest ${say(t.max)}, measured ${t.n} ${t.n === 1 ? 'time' : 'times'}`} right={<T as="strong">{say(Math.round(t.total / t.n))}</T>} />)}
        {d && !d.times.length && <T tone="soft">Nothing measured yet.</T>}
      </Section>
      <Section title="Problems">
        {d?.problems.map((p, i) => <Row key={`${p.at}${i}`} testID="problem" first={!i} lines={2} title={`${p.where}: ${p.type}`} detail={[p.note, `${cap(when(p.at))}${p.times > 1 ? `, ${p.times} times` : ''}`].filter(Boolean).join('. ')} />)}
        {d && !d.problems.length && <T tone="soft">Nothing went wrong that ORIVYN noticed.</T>}
      </Section>
      <View style={{ gap: space.m, marginTop: space.xl }}>
        {text === null ? <Button title="Show a report" kind="quiet" onPress={show} /> : (
          <><T as="small" selectable testID="report">{text}</T><T as="small" tone="faint">This is all of it. Texts, names, amounts and addresses are taken out before a problem is noted.</T><Button title="Share this report" kind="quiet" onPress={async () => { await Share.share({ message: text }); }} /></>
        )}
        {!!(d && d.problems.length + d.times.length) && <Button title="Clear" kind="plain" onPress={async () => { await clearDiagnostics(getRepo()); setText(null); success(); setRound(round + 1); }} />}
      </View>
    </Screen>
  );
}
