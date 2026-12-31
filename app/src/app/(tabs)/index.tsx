import { useRouter } from 'expo-router';
import { AlertCircle, Bell, CalendarRange, FileWarning, Mic, ScanLine, Search, Settings2, SquarePen, UserRoundX } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { briefing } from '@core/briefing';
import { isoDate, sayDate } from '@core/dates';
import { eventTime } from '@core/events';
import { formatMoney } from '@core/money';
import { useApp } from '@/lib/app';
import { useEvents } from '@/lib/calendar';
import { useNow, useQuery } from '@/lib/hooks';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, IconButton, Notice, Row, Screen, Section, T } from '@/ui/kit';
import { hhmm, ItemRow, SuggestionCard, TaskRow } from '@/ui/parts';
import { SyncLine } from '@/ui/sync-line';
import { ListeningLine } from '@/ui/voice';

export default function Home() {
  const t = useTheme(), router = useRouter(), now = useNow(), name = useApp((s) => s.settings.name), show = useApp((s) => s.settings.sections), voice = useApp((s) => s.settings.voice.on), signedOut = useApp((s) => s.signedOut);
  const today = isoDate(now);
  const events = useEvents(today, today, now);
  const b = useQuery((r) => briefing(r, now, name, events), ['item', 'task', 'subscription', 'suggestion'], [today, now.getHours(), now.getMinutes(), name, events]);
  const drafts = useQuery((r) => r.drafts(), ['item']);
  const fresh = b && !b.recent.length && !b.today.length && !b.overdue.length && !b.upcoming.length;
  return (
    <Screen testID="home" back={false} title={now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} right={<IconButton icon={Settings2} label="Settings" onPress={() => router.push('/settings')} />}>
      {b && (
        <>
          <T as="display" accessibilityRole="header" style={{ marginTop: space.s }}>{b.greeting}</T>
          <T as="lead" tone="soft" testID="briefing" style={{ marginTop: space.s }}>{b.line}</T>
          <Pressable accessibilityRole="search" accessibilityLabel="Search everything" onPress={() => router.push('/search')} style={{ marginTop: space.xl, minHeight: 50, borderRadius: radius.m, backgroundColor: t.sunk, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.l }}>
            <Search size={19} color={t.soft} /><T tone="soft">Search everything you saved</T>
          </Pressable>
          {show.capture && !fresh && (
            <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.s }}>
              {([['Write', SquarePen, '/note'], ['Record', Mic, '/record'], ['Scan', ScanLine, '/scan']] as const).map(([title, icon, to]) => <Button key={title} title={title} icon={icon} kind="quiet" onPress={() => router.push(to)} style={{ flex: 1, paddingHorizontal: space.s }} />)}
            </View>
          )}
          {voice && <View style={{ marginTop: space.s }}><ListeningLine canStop onPress={() => router.push('/settings/voice')} /></View>}
          <SyncLine />
          {!!drafts?.length && <Notice tone="due" icon={FileWarning} action="Look at it" onAction={() => router.push('/drafts')}>{`A note you changed was deleted on another device. What you wrote is on this phone only and in no backup, until you restore or discard it.`}</Notice>}
          {signedOut && <Notice tone="due" icon={UserRoundX} action="Sign in again" onAction={() => router.push('/settings/hub')}>Your hub signed this phone out. Your data is still here, but it is not syncing.</Notice>}
          {b.failed.map((i) => <Notice key={i.id} tone="bad" icon={AlertCircle} action="Look at it" onAction={() => router.push(`/item/${i.id}`)}>{`“${i.title || 'Untitled'}” could not be read. ${i.error ?? ''}`}</Notice>)}
          {fresh && (
            <View style={{ marginTop: space.xl, gap: space.m }}>
              <Button title="Write a first note" onPress={() => router.push('/note')} />
              <Button title="Scan a letter or receipt" kind="quiet" onPress={() => router.push('/scan')} />
            </View>
          )}
          {show.today && b.reminder && <Row first testID="next-reminder" left={<Bell size={20} color={t.accent} />} title={b.reminder.ahead.title} detail={`Reminder ${sayDate(isoDate(new Date(b.reminder.at)), today)} at ${hhmm(b.reminder.at)}`} onPress={() => router.push('/reminders')} />}
          {show.review && b.review.length > 0 && (
            <Section title="To review" action={b.review.length > 2 ? `See all ${b.review.length}` : undefined} onAction={() => router.push('/review')}>{b.review.slice(0, 2).map((s) => <SuggestionCard key={s.id} s={s} />)}</Section>
          )}
          {b.events.length > 0 && <Section title="In your calendar">{b.events.map((e, i) => <Row key={`${e.start}${e.title}${i}`} first={!i} title={e.title || 'No title'} detail={[eventTime(e, today), e.place].filter(Boolean).join(', ')} />)}</Section>}
          {show.today && b.overdue.length + b.today.length > 0 && <Section title="Today" action="All tasks" onAction={() => router.push('/tasks')}>{[...b.overdue, ...b.today].slice(0, 8).map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
          {show.helpful && b.helpful.length > 0 && <Section title="May help">{b.helpful.map((h, i) => <ItemRow key={h.item.id} item={h.item} first={!i} detail={`For “${h.task.title}”`} />)}</Section>}
          {show.upcoming && b.upcoming.length > 0 && <Section title="Next 7 days" action="Calendar" onAction={() => router.push('/calendar')}>{b.upcoming.slice(0, 5).map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
          {show.waiting && b.waiting.length > 0 && <Section title="Still open" action="All tasks" onAction={() => router.push('/tasks')}>{b.waiting.map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
          {!fresh && <Row first title="Your week" detail="What got done, what is late, and who promised what" left={<CalendarRange size={20} color={t.accent} />} onPress={() => router.push('/week')} />}
          {show.renewals && b.renewals.length > 0 && <Section title="Renewing soon" action="Money" onAction={() => router.push('/money')}>{b.renewals.map(({ sub, date }, i) => <Row key={sub.id} first={!i} title={sub.name} detail={sayDate(date, today)} right={<T as="strong">{formatMoney(sub.amount_minor, sub.currency)}</T>} onPress={() => router.push(`/subscription/${sub.id}`)} />)}</Section>}
          {show.recent && b.recent.length > 0 && <Section title="Recently saved" action="All" onAction={() => router.push('/memory')}>{b.recent.map((x, i) => <ItemRow key={x.id} item={x} first={!i} />)}</Section>}
          {show.recent && b.opened.length > 0 && <Section title="Opened lately">{b.opened.map((x, i) => <ItemRow key={x.id} item={x} first={!i} />)}</Section>}
        </>
      )}
    </Screen>
  );
}
