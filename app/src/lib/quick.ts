/** What was asked for outside the app: the widget and the quick settings tile on Android, Siri and shortcuts on iOS. */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { addDays, isoDate } from '@core/dates';
import type { Repo } from '@core/repo';
import native from '@native';
import type { Settings } from './app';

/** Set only by a tap on the widget or the tile. Never by a link, which could come from anywhere. */
let record = false;
export const askRecord = (): void => { record = true; };
export const takeQuickRecord = (): boolean => { const r = record; record = false; return r; };

/** Opens what was tapped, once the app is ready and unlocked. */
export function useQuickActions(ready: boolean, path: string, open: (route: string) => void, say: (text: string) => void): void {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setTurn((n) => n + 1); });
    // iOS: Siri may hand over the request a moment after it has opened the app.
    const asked = native.addListener('orivy', (e) => { if (e.type === 'quick') setTurn((n) => n + 1); });
    return () => { sub.remove(); asked.remove(); };
  }, []);
  useEffect(() => {
    const action = ready ? native.takeQuickAction?.() : null;
    if (!action || path === '/record') return; // a recording that is running is never disturbed
    if (action === 'record') { record = true; open('/record'); } else if (action.startsWith('say/')) say(action.slice(4)); else if (action.startsWith('voice')) open(action === 'voice' ? '/voice' : action === 'voice-start' ? '/settings/voice?start=1' : '/settings/voice'); else if (action === 'note') open('/note'); else if (action.startsWith('task/')) open(`/${action}`);
    // Only a tap, the lock and being ready matter here, not a change of screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, ready]);
}

export async function refreshWidget(repo: Repo, settings: Settings): Promise<void> {
  if (!native.setWidget) return;
  if (!native.hasWidget?.() || !settings.onboarded) return void native.setWidget(null);
  const tasks = await repo.list('task', 'done_at IS NULL AND due_date IS NOT NULL AND due_date <= ?', [addDays(isoDate(new Date()), 7)], 'ORDER BY due_date, due_time IS NULL, due_time, priority DESC LIMIT 60');
  native.setWidget(JSON.stringify({ tasks: tasks.map((t) => ({ id: t.id, date: t.due_date, time: t.due_time ?? '', ...(settings.lock ? {} : { title: t.title }) })) }));
}
