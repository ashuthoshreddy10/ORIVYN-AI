/**
 * One spoken conversation from the wake phrase to silence. Ties the state machine to the microphone, the transcriber, the brain and
 * the voice. All of them are passed in, so every path, also the ugly ones, is tested without a phone.
 */
import type { ActionName } from './actions';
import { ANSWER_MS, type Brain, type Reply, type Turn } from './brain';
import type { Plan } from './intent';
import { phrase, type Phrase } from './phrases';
import { isActive, next, type VoiceEvent, type VoiceState } from './states';
import { languageOf, type Language } from '../language';

export type EarEvent =
  | { type: 'wake'; score: number } | { type: 'activate' } | { type: 'speechStart' } | { type: 'speechEnd' } | { type: 'silence' } | { type: 'partial'; text: string }
  | { type: 'interrupted'; why: Interruption } | { type: 'resumed' } | { type: 'failed'; why: string } | { type: 'closed' };
export type Interruption = 'call' | 'microphone taken' | 'restarted' | 'permission' | 'recording';
export interface Ears {
  /** Looks for the wake phrase, on the phone. Resolves false when the phone does not allow it now. */ arm(): Promise<boolean>;
  disarm(): Promise<void>;
  /** Takes down one utterance. `wait` is how long it may stay silent before `silence` comes. */ capture(wait: number): Promise<void>;
  /** The words of the utterance that just ended. Empty when there were none. */ transcript(signal: AbortSignal): Promise<string>;
  /** Ends the utterance and forgets its sound. */ drop(): Promise<void>;
  /** The short sound that says it is listening, or has finished. */ chime(kind: 'start' | 'end'): Promise<void>;
}
export interface Mouth { /** Resolves true when it was said to the end. */ say(text: string, lang: Language): Promise<boolean>; hush(): void }
export interface View { state: VoiceState; heard: string; reply: Reply | null; question: string; why: string; armed: boolean; /** Somebody is heard speaking at this moment. */ hears: boolean; /** The number of the open question, for its buttons. 0: none. */ ask: number; /** What to say or do to agree to it. */ how: string; /** What a yes would do. */ acts: ActionName[]; /** For "Which one?". */ options: string[]; /** A call or another app ended a conversation that was going on. */ cut: boolean }
export const START: View = { state: 'DISABLED', heard: '', reply: null, question: '', why: '', armed: false, hears: false, ask: 0, how: '', acts: [], options: [], cut: false };
export interface Options { wake: boolean; speak: boolean; followUpMs: number }

/** No way is set up yet to turn speech into words. */
export class NoEngine extends Error {}
const FAULT: Record<string, Phrase> = { microphone: 'noMic', transcription: 'noWords', understanding: 'tryAgain', action: 'tooLong' };
const WAIT_FIRST = 8000, WAIT_ANSWER = 9000, /** Finding the phone takes longer than answering. */ WAIT_TAP = 20_000, SLOW = 90_000;

export class VoiceSession {
  view: View = START;
  private turn = 0;
  private stop$ = new AbortController();
  /** Ends a question that is not answered in time, whatever is heard meanwhile. */ private expiry: ReturnType<typeof setTimeout> | undefined;
  /** The request was complete before the listening began, because the app had to be started first. */ private early = false;
  /** How long the open question waits in silence. */ private wait = WAIT_ANSWER;
  constructor(private readonly brain: Brain, private readonly ears: Ears, private readonly mouth: Mouth, private readonly options: () => Options, private readonly changed: (v: View) => void, private readonly trouble: (where: string, e: unknown) => void = () => undefined) {}

  get state(): VoiceState { return this.view.state; }
  /** The only place where the state changes. */
  private go(e: VoiceEvent, patch: Partial<View> = {}): boolean {
    const to = next(this.view.state, e);
    if (!to) return false;
    // Only the question itself has a button that agrees.
    if (to !== 'AWAITING_CONFIRMATION') clearTimeout(this.expiry);
    // What was heard is kept only together with the answer to a valid request. Every other end leaves nothing to a later conversation.
    const over = isActive(this.view.state) && !isActive(to);
    if (over) this.brain.fresh();
    this.view = { ...this.view, hears: false, ...(to === 'AWAITING_CONFIRMATION' ? {} : { ask: 0 }), ...(over && e !== 'SPOKEN' ? { heard: '' } : {}), ...patch, state: to, armed: to === 'ARMED' || (this.view.armed && isActive(to)) };
    this.changed(this.view);
    return true;
  }
  private set(patch: Partial<View>): void { this.view = { ...this.view, ...patch }; this.changed(this.view); }

  /** Voice as a whole on or off. */
  async enable(): Promise<void> { if (this.go('ENABLE')) await this.rest(); }
  async disable(): Promise<void> { this.leave(); this.go('DISABLE', { armed: false, heard: '', reply: null, question: '' }); await this.ears.disarm(); }
  /** After a change in the settings: starts or stops looking for the wake phrase. */
  async refresh(): Promise<void> { if (this.state === 'IDLE' || this.state === 'ARMED') { if (this.state === 'ARMED' && !this.options().wake) { this.go('DISARM'); await this.ears.disarm(); } else await this.rest(); } }

  /** Back to waiting. Says ARMED only when the phone has confirmed that it listens for the phrase. */
  private async rest(): Promise<void> {
    const turn = this.turn;
    if (!this.options().wake) { this.go('DISARM'); await this.ears.disarm(); return; }
    const on = await this.ears.arm().catch((e: unknown) => { this.trouble('wake phrase', e); return false; });
    if (turn !== this.turn || isActive(this.state) || this.state === 'DISABLED') return;
    if (on) this.go('ARM'); else this.go('DISARM');
  }
  private leave(): AbortSignal { this.turn++; this.stop$.abort(); this.stop$ = new AbortController(); this.mouth.hush(); return this.stop$.signal; }

  /** From the wake phrase, the assistant gesture or a button. While an answer is read out it cuts that short. */
  async begin(by: 'wake' | 'touch'): Promise<void> {
    const again = isActive(this.state);
    if (by === 'touch' && again && (this.state !== 'RESPONDING' && this.state !== 'FOLLOW_UP')) return;
    if (!next(this.state, by === 'wake' ? 'WAKE' : 'ACTIVATE')) return;
    this.leave();
    const turn = this.turn;
    // The wake phrase during a question calls that question off.
    if (!again || this.brain.asking) this.brain.fresh();
    this.brain.touched = by === 'touch';
    this.early = false;
    this.go(by === 'wake' ? 'WAKE' : 'ACTIVATE', { heard: '', question: '', why: '', cut: false, ...(again ? {} : { reply: null }) });
    if (by === 'wake') this.go('FEEDBACK');
    try {
      // The microphone opens first and the sound follows, so that a request spoken in one breath with the phrase is not cut off.
      await this.ears.capture(WAIT_FIRST);
      if (turn !== this.turn) return;
      void this.ears.chime('start').catch(() => undefined);
      this.go('LISTEN');
    } catch (e) { if (turn === this.turn) await this.fail(e, 'microphone'); return; }
    if (this.early) { this.early = false; await this.heard(); }
  }

  /** Ends the conversation at once, whatever it is doing. */
  async stop(): Promise<void> {
    if (!isActive(this.state)) return;
    this.leave();
    this.go('STOP', { question: '' });
    await this.ears.drop().catch(() => undefined);
    void this.ears.chime('end').catch(() => undefined);
    await this.rest();
  }

  async on(e: EarEvent): Promise<void> {
    if (e.type === 'wake') return this.begin('wake');
    if (e.type === 'activate') return this.begin('touch');
    if (e.type === 'partial') { if (this.state === 'LISTENING' || this.state === 'AWAITING_CONFIRMATION') this.set({ heard: e.text }); return; }
    if (e.type === 'speechStart') { if (this.state === 'FOLLOW_UP') this.go('SPEECH_START', { heard: '', hears: true }); else if (this.state === 'LISTENING' || this.state === 'AWAITING_CONFIRMATION') this.set({ hears: true }); return; }
    if (e.type === 'speechEnd') { if (this.state === 'ACTIVATION_FEEDBACK' || this.state === 'WAKE_WORD_DETECTED') { this.early = true; return; } if (this.state === 'LISTENING' || this.state === 'AWAITING_CONFIRMATION') await this.heard(); return; }
    if (e.type === 'silence') { if (next(this.state, 'SILENCE')) { this.leave(); this.go('SILENCE', { question: '' }); await this.ears.drop(); void this.ears.chime('end').catch(() => undefined); await this.rest(); } return; }
    if (e.type === 'interrupted') { this.leave(); this.go('INTERRUPT', { why: e.why, armed: false, question: '', cut: isActive(this.state) }); await this.ears.drop().catch(() => undefined); return; }
    if (e.type === 'resumed') { if (this.state === 'INTERRUPTED' || this.state === 'ERROR') { this.go(this.state === 'ERROR' ? 'RECOVER' : 'RESUME', { why: '', cut: false, ...(this.state === 'ERROR' ? { reply: null } : {}) }); await this.rest(); } return; }
    // Closed from the notification: the microphone is off, and the screen must not claim otherwise.
    if (e.type === 'closed') { this.leave(); this.go('STOP'); this.go('DISARM'); this.set({ armed: false, question: '' }); return; }
    await this.fail(new Error(e.why), 'microphone');
  }

  private async heard(): Promise<void> {
    const turn = this.turn, signal = this.stop$.signal, confirming = this.state === 'AWAITING_CONFIRMATION';
    if (!confirming) this.go('SPEECH_END');
    let text = '';
    try { text = (await limit(this.ears.transcript(signal), SLOW)).trim(); } catch (e) { if (turn === this.turn) await this.fail(e, 'transcription'); return; }
    if (turn !== this.turn) return;
    if (!text) {
      if (confirming) return this.ears.capture(this.wait);
      const reply: Reply = { say: '', show: phrase('unheard', 'en'), lang: 'en', more: false };
      this.go('NOTHING_HEARD', { reply });
      return this.respond(reply, turn);
    }
    await this.take(text, turn, signal);
  }
  /** Words that were typed or tapped take the same way as spoken ones. `touched` is false when it is not known that a finger gave them. */
  async tell(text: string, touched = true): Promise<void> {
    if (this.state === 'LISTENING' || this.state === 'AWAITING_CONFIRMATION') {
      // A tap ends the turn: words that are still being written down belong to nothing any more, and the question is not read out further.
      const signal = this.leave(), turn = this.turn;
      this.set({ ask: 0 }); // a Yes right after the No comes too late
      await this.ears.drop();
      if (turn === this.turn) { this.brain.touched = touched; if (this.state === 'LISTENING') this.go('SPEECH_END'); await this.take(text, turn, signal); }
    }
  }
  /** The button that agrees, or a name under "Which one?", with the number of the question it belonged to. A button of any other question does nothing. */
  async approve(id: number, option = 0): Promise<void> {
    if (this.state !== 'AWAITING_CONFIRMATION' || !id || this.view.ask !== id) return;
    const signal = this.leave(), turn = this.turn;
    this.set({ ask: 0 }); // the second of two taps
    const t = await this.brain.approve(id, option);
    await this.ears.drop();
    if (turn === this.turn) await (t ? this.follow(t, '', turn, signal) : this.stop());
  }

  private async take(text: string, turn: number, signal: AbortSignal): Promise<void> {
    if (this.state !== 'AWAITING_CONFIRMATION') this.go('TRANSCRIPT', { heard: text, question: '' });
    let t: Turn;
    try { t = await limit(this.brain.hear(text, signal), SLOW); } catch (e) { if (turn === this.turn) await this.fail(e, 'understanding'); return; }
    if (turn !== this.turn) return;
    // The question stays as it is, and its button with it.
    if (t.type === 'wait') { this.set({ heard: text, hears: false, ask: t.id }); try { await this.ears.capture(this.wait); } catch (e) { if (turn === this.turn) await this.fail(e, 'microphone'); } return; }
    await this.follow(t, text, turn, signal);
  }
  private async follow(t: Exclude<Turn, { type: 'wait' }>, heard: string, turn: number, signal: AbortSignal): Promise<void> {
    if (this.state === 'AWAITING_CONFIRMATION') this.go('TRANSCRIPT', { heard, question: '' });
    this.go('PLAN');
    if (t.type === 'reply') { this.go('REPLY', { reply: t.reply }); return this.respond(t.reply, turn); }
    if (t.type === 'run') return this.execute(t.plan, turn, signal);
    this.go('CONFIRM', { question: t.question, ask: t.id, ...(t.type === 'confirm' ? { how: t.how, acts: t.plan.actions.map((a) => a.action), options: [] } : { how: '', acts: [], options: t.options }) });
    this.wait = t.type === 'confirm' && t.tap ? WAIT_TAP : WAIT_ANSWER;
    const id = t.id; this.expiry = setTimeout(() => { if (this.view.ask === id) void this.stop(); }, ANSWER_MS);
    if (this.options().speak && !t.quiet) await this.mouth.say(t.type === 'confirm' ? `${t.question} ${t.how}` : t.question, t.lang).catch((e: unknown) => this.trouble('voice', e));
    if (turn !== this.turn) return;
    try { await this.ears.capture(this.wait); } catch (e) { if (turn === this.turn) await this.fail(e, 'microphone'); }
  }
  private async execute(plan: Plan, turn: number, signal: AbortSignal): Promise<void> {
    this.go('EXECUTE', { question: '' });
    let r: Reply;
    try { r = await limit(this.brain.run(plan, signal), SLOW); } catch (e) { if (turn === this.turn) await this.fail(e, 'action'); return; }
    if (turn !== this.turn) return;
    this.go('DONE', { reply: r });
    return this.respond(r, turn);
  }
  private async respond(r: Reply, turn: number): Promise<void> {
    if (r.say && this.options().speak) await this.mouth.say(r.say, r.lang).catch((e: unknown) => this.trouble('voice', e));
    if (turn !== this.turn) return;
    if (r.more && this.options().followUpMs > 0) {
      this.go('FOLLOW');
      try { await this.ears.capture(this.options().followUpMs); } catch (e) { if (turn === this.turn) await this.fail(e, 'microphone'); }
      return;
    }
    this.go('SPOKEN', r.say ? {} : { heard: '' });
    await this.ears.drop().catch(() => undefined);
    if (!r.say) void this.ears.chime('end').catch(() => undefined);
    await this.rest();
  }

  private async fail(e: unknown, where: string): Promise<void> {
    this.trouble(`voice, ${where}`, e);
    this.leave();
    const lang = languageOf(this.view.heard), say = phrase(e instanceof NoEngine ? 'noEngine' : FAULT[where] ?? 'failed', lang), was = where === 'microphone' && !this.view.reply?.failed ? this.view.reply : null;
    // The reason stays to be read after the listening has gone on. Without this it was gone before anyone could see it.
    this.go('FAIL', { why: where, armed: false, question: '', // What was just answered or done stays above it, or it would seem as if that had failed.
      reply: { ...was, say, show: was?.show ? `${was.show}\n\n${say}` : say, lang, more: false, failed: true } });
    await this.ears.drop().catch(() => undefined);
    const turn = this.turn;
    // Whether it was a request at all is known only once something was being done.
    if (this.options().speak && where === 'action') await this.mouth.say(say, lang).catch(() => undefined);
    // One failed request does not end the listening. When the microphone itself failed it waits for the phone to give it back.
    if (turn === this.turn && where !== 'microphone' && this.go('RECOVER')) await this.rest();
  }
}

function limit<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('This took too long.')), ms); })]).finally(() => clearTimeout(t));
}
