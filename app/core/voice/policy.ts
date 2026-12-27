/** Decides, by fixed rules, whether an action may run. No model has a say in this. */
import { specOf, type VoiceAction } from './actions';

export interface Standing {
  /** The phone's own lock screen is on, or ORIVYN's lock is closed. */ locked: boolean;
  /** The person wants to be asked before anything is added or changed. */ askFirst: boolean;
  /** Who read the request: fixed rules, or a language model that may have misread it. */ from: 'rules' | 'model';
  /** Said as something to do ("remind me to"), not only mentioned ("I need to"). */ explicit: boolean;
}
export type Verdict = { go: 'run' } | { go: 'ask' } | { go: 'unlock' } | { go: 'never' };

export function judge(a: VoiceAction, s: Standing): Verdict {
  const spec = specOf(a.action);
  if (spec.risk === 'D') return { go: 'never' };
  // Turning the microphone off is always allowed, at once.
  if (a.action === 'stop_listening') return { go: 'run' };
  // Anyone near a locked phone can speak to it: it takes things down, but gives nothing away and changes nothing that exists.
  if (s.locked && (spec.personal || spec.risk === 'C')) return { go: 'unlock' };
  if (spec.risk === 'A') return { go: 'run' };
  if (spec.risk === 'C') return { go: 'ask' };
  return s.askFirst || s.from === 'model' || !s.explicit ? { go: 'ask' } : { go: 'run' };
}
