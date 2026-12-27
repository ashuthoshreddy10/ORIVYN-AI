/** Events of the phone's own calendar. They are read when needed, never stored, never synced and never sent to a model. */
import { addDays, fromIso, isoDate } from './dates';

export interface CalendarEvent { title: string; start: number; end: number; allDay: boolean; place: string }
export type ReadEvents = (from: string, to: string) => Promise<CalendarEvent[]>;

/** The events that touch a day, all-day ones first. */
export function eventsOn(events: CalendarEvent[], day: string): CalendarEvent[] {
  const from = fromIso(day).getTime(), to = fromIso(addDays(day, 1)).getTime();
  return events.filter((e) => e.start < to && (e.end > from || (e.end === e.start && e.start >= from))).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
}
const clock = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** "10:00 to 11:30", or "All day". On the days in between, a long event has no times. */
export function eventTime(e: CalendarEvent, day: string): string {
  const starts = isoDate(new Date(e.start)) === day, ends = isoDate(new Date(e.end)) === day;
  if (e.allDay || (!starts && !ends)) return 'All day';
  return starts && ends ? (e.end > e.start ? `${clock(e.start)} to ${clock(e.end)}` : clock(e.start)) : starts ? `From ${clock(e.start)}` : `Until ${clock(e.end)}`;
}
