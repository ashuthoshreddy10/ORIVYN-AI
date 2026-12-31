/** Decides, by fixed rules, whether an action may run. No model has a say in this. */
import { specOf, type VoiceAction } from './actions';
import type { Known } from './intent';

export interface Standing {
  /** The phone's own lock screen is on, or ORIVYN's lock is closed. */ locked: boolean;
  /** Only talked about ("I need to"), or read out of the words by a language model. For a question: said, but not asked. */ mention?: boolean;
  /** A finger opened the microphone for just these words. The wake phrase is only sound, and a television can make it. */ touched: boolean;
  /** For a question: whether something saved fits it. */ known?: Known;
}
export type Verdict = { go: 'run' } | { go: 'ask' } | { go: 'unlock' } | { go: 'never' } | { go: 'leave' };
/**
 * Deletes, leaves the app, records, or changes several things at once: only a finger on the button of that very question agrees to it.
 * What is heard, by whatever recogniser and in whoever's voice, can only call it off.
 */
export const needsTap = (actions: VoiceAction[]): boolean => actions.length > 1 || actions.some((a) => specOf(a.action).risk === 'C' || a.action === 'start_recording');

export function judge(a: VoiceAction, s: Standing): Verdict {
  const spec = specOf(a.action);
  if (spec.risk === 'D') return { go: 'never' };
  // What is only said near the phone is no request, whoever says it. A finger on the microphone allows a guess, which is shown and not spoken.
  // After a mistaken wake the app once answered 38 sentences of a television, and kept each as a chat.
  if (a.action === 'answer' ? s.mention || s.known === 'no' || (s.known === 'maybe' && !s.touched) : s.mention && !s.touched) return { go: 'leave' };
  // Turning the microphone off is always allowed, at once.
  if (a.action === 'stop_listening') return { go: 'run' };
  // Anyone near a locked phone can speak to it: it takes things down, but gives nothing away and changes nothing that exists.
  if (s.locked && (spec.personal || spec.risk === 'C')) return { go: 'unlock' };
  // Nothing is ever changed by words alone, also not by those that come right after a tap on the microphone: they may be somebody else's.
  return { go: spec.risk === 'A' && !s.mention && s.known !== 'maybe' ? 'run' : 'ask' };
}
