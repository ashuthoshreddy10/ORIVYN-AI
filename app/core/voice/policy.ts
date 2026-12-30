/** Decides, by fixed rules, whether an action may run. No model has a say in this. */
import { specOf, type VoiceAction } from './actions';
import type { Known } from './intent';

export interface Standing {
  /** The phone's own lock screen is on, or ORIVYN's lock is closed. */ locked: boolean;
  /** The person wants to be asked before anything is added or changed. */ askFirst: boolean;
  /** Who read the request: fixed rules, or a language model that may have misread it. */ from: 'rules' | 'model';
  /** Said as something to do ("remind me to"), not only mentioned ("I need to"). For a question: asked, not only said. */ explicit: boolean;
  /** A finger opened the microphone for just these words. The wake phrase is only sound, and a television can make it. */ touched: boolean;
  /** For a question: whether something saved fits it. */ known?: Known;
}
export type Verdict = { go: 'run' } | { go: 'ask' } | { go: 'unlock' } | { go: 'never' } | { go: 'leave' } | { go: 'nothing' };
/**
 * Deletes, leaves the app, records, or changes several things at once: only a finger on the button of that very question agrees to it.
 * What is heard, by whatever recogniser and in whoever's voice, can only call it off.
 */
export const needsTap = (actions: VoiceAction[]): boolean => actions.length > 1 || actions.some((a) => specOf(a.action).risk === 'C' || a.action === 'start_recording');

export function judge(a: VoiceAction, s: Standing): Verdict {
  const spec = specOf(a.action);
  if (spec.risk === 'D') return { go: 'never' };
  // Turning the microphone off is always allowed, at once.
  if (a.action === 'stop_listening') return { go: 'run' };
  // Anyone near a locked phone can speak to it: it takes things down, but gives nothing away and changes nothing that exists.
  if (s.locked && (spec.personal || spec.risk === 'C')) return { go: 'unlock' };
  // After a mistaken wake the app once answered 38 sentences of a television, and kept each as a chat.
  if (a.action === 'answer' && !s.explicit && !s.touched) return { go: 'leave' };
  if (a.action === 'answer' && s.known !== 'yes') return { go: s.known === 'maybe' ? 'ask' : 'nothing' };
  if (spec.risk === 'A') return { go: 'run' };
  if (spec.risk === 'C') return { go: 'ask' };
  return s.askFirst || !s.touched || s.from === 'model' || !s.explicit ? { go: 'ask' } : { go: 'run' };
}
