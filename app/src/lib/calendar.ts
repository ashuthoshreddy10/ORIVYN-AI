/** The phone's own calendar, for looking at only. */
import { useEffect, useState } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { addDays, fromIso } from '@core/dates';
import type { CalendarEvent } from '@core/events';
import native from '@native';
import { getState, trouble, useApp } from './app';

const READ = PermissionsAndroid.PERMISSIONS.READ_CALENDAR;
export const calendarAllowed = async (): Promise<boolean> => (Platform.OS === 'android' ? PermissionsAndroid.check(READ) : native.calendarAllowed?.() ?? false);
export const askForCalendar = async (): Promise<boolean> => (Platform.OS === 'android' ? (await PermissionsAndroid.request(READ)) === 'granted' : (await native.requestCalendar?.()) ?? false);

/** Nothing when the person has not turned it on, or has taken the permission back. */
export async function readEvents(from: string, to: string): Promise<CalendarEvent[]> {
  if (!getState().settings.calendar || !(await calendarAllowed())) return [];
  try {
    // A day more on both sides, because Android keeps all-day events in UTC. They become local days here.
    const list = await native.calendarEvents(fromIso(addDays(from, -1)).getTime(), fromIso(addDays(to, 2)).getTime());
    const local = (ms: number) => fromIso(new Date(ms).toISOString().slice(0, 10)).getTime();
    return list.map((e) => (e.allDay && Platform.OS === 'android' ? { ...e, start: local(e.start), end: local(e.end) } : e));
  } catch (e) { trouble('reading the calendar', e); return []; }
}

export function useEvents(from: string, to: string, now: Date): CalendarEvent[] {
  const [events, setEvents] = useState<CalendarEvent[]>([]), on = useApp((s) => s.settings.calendar), minute = Math.floor(now.getTime() / 60_000);
  useEffect(() => {
    let live = true;
    const look = () => { void readEvents(from, to).then((e) => { if (live) setEvents((old) => (JSON.stringify(old) === JSON.stringify(e) ? old : e)); }); };
    look();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') look(); });
    return () => { live = false; sub.remove(); };
  }, [from, to, on, minute]);
  return events;
}
