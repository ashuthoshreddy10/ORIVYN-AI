import { saveSettings, useApp, type Settings } from '@/lib/app';
import { askForNotifications } from '@/lib/notify';
import { Chips, problem, Screen, Section, T, Toggle } from '@/ui/kit';

const SECTIONS: [keyof Settings['sections'], string, string][] = [['capture', 'Quick capture', 'Write, record and scan from Home'], ['review', 'To review', 'Tasks and expenses found in what you saved'], ['today', 'Today', 'Tasks that are due or overdue'], ['helpful', 'May help', 'Saved items that belong to tasks coming up'], ['upcoming', 'Next 7 days', 'What is coming up'], ['waiting', 'Still open', 'Important or old tasks without a date'], ['renewals', 'Renewing soon', 'Subscriptions about to renew'], ['recent', 'Recently saved', 'The latest items']];
export default function BriefingSettings() {
  const s = useApp((x) => x.settings);
  const morning = async (on: boolean) => { if (on && !(await askForNotifications())) return problem(new Error('Allow notifications for ORIVYN in the system settings first.'), 'Notifications are off'); await saveSettings({ morning: on }); };
  return (
    <Screen title="Home and briefing">
      <Toggle first title="Morning briefing" detail="One notification with what is due, overdue or waiting. It is put together on this phone from your own records." value={s.morning} onChange={(v) => void morning(v)} />
      {s.morning && <Chips label="At" value={s.hour} onChange={(hour) => void saveSettings({ hour })} options={[6, 7, 8, 9, 10].map((h) => ({ value: h, label: `${h}:00` }))} />}
      <Section title="Shown on Home">{SECTIONS.map(([k, title, detail], i) => <Toggle key={k} first={!i} title={title} detail={detail} value={s.sections[k]} onChange={(v) => void saveSettings({ sections: { ...s.sections, [k]: v } })} />)}</Section>
      <T as="small" tone="faint" style={{ marginTop: 24 }}>The briefing only counts what is recorded. It never guesses.</T>
    </Screen>
  );
}
